/**
 * De la campagne plantée à l'inventaire du verger : rattacher des fiches déjà
 * saisies, créer un lot ou des arbres étiquetés. Chaque plant ne passe qu'une
 * fois : rouvrir la campagne ne propose que ce qui manque.
 */
import type { CampagnePlantation, Prisma } from '@prisma/client'
import { productifParDefaut } from '@/lib/tree-care-calendar'
import { genererCalendrierEntretien } from './creation-arbre'
import { lireEntierPositif, lireTexte } from './dates-verger'
import { ErreurVerger } from './erreur'
import { nomEssenceCampagne } from './essence-campagne'
import { resoudreEspeceArbre } from './espece-arbre'
import { filtreArbresVivants } from './arbres-vivants'
import { MAX_INDIVIDUALISATION } from './individualiser-lot'
import { parcelleCompatibleVerger } from './lot-arbres'
import { plantsEnInventaire, resteAInventorier } from './lignes-campagne'
import { nomsIndividuels } from './mouvements-lot'
import { suiviIndividuelExiste, verifierSuiviIndividuel } from './suivi-individuel'
import type { TypeArbre } from './types-arbre'

type Tx = Prisma.TransactionClient
type Campagne = CampagnePlantation & { espece: { nom: string | null; nomLatin: string | null } | null }

const SELECT_LIGNE = {
  id: true, ordre: true, rang: true, espece: true, variete: true, provenance: true, porteGreffe: true, porteGreffeId: true, nombrePlants: true,
  porteGreffeRef: { select: { nom: true } },
  // Un arbre issu d'un lot de la campagne est déjà compté avec ce lot.
  arbres: { select: { id: true, nom: true, lotOrigineId: true }, orderBy: { id: 'asc' } },
  lotsArbres: { select: { id: true, nom: true, effectif: true, mouvements: { select: { type: true, quantite: true } } } },
} satisfies Prisma.LigneCampagneSelect

type LigneLue = Prisma.LigneCampagneGetPayload<{ select: typeof SELECT_LIGNE }>

const compter = (l: LigneLue) => ({ nombrePlants: l.nombrePlants, arbres: l.arbres.filter((a) => a.lotOrigineId === null).length, lots: l.lotsArbres })

export interface LigneInventaire {
  /** `null` : campagne d'avant les rangs détaillés ; le rang se crée au premier passage. */
  id: number | null
  rang: string | null
  espece: string | null
  variete: string | null
  provenance: string | null
  porteGreffe: string | null
  nombrePlants: number
  enInventaire: number
  reste: number
  arbres: { id: number; nom: string }[]
  lots: { id: number; nom: string; effectif: number }[]
}

const TYPE_ARBRE: Record<string, TypeArbre> = { verger: 'fruitier', agroforesterie: 'fruitier', haie: 'haie' }

async function campagnePlantee(tx: Tx, userId: string, campagneId: number): Promise<Campagne> {
  const campagne = await tx.campagnePlantation.findFirst({ where: { id: campagneId, userId }, include: { espece: { select: { nom: true, nomLatin: true } } } })
  if (!campagne) throw new ErreurVerger('Campagne introuvable.', 404)
  return campagne
}

export async function lireInventaire(tx: Tx, userId: string, campagneId: number): Promise<{ plantee: boolean; lignes: LigneInventaire[]; disponibles: { id: number; nom: string; variete: string | null; datePlantation: Date | null }[] }> {
  const campagne = await campagnePlantee(tx, userId, campagneId)
  const lignes = await tx.ligneCampagne.findMany({ where: { userId, campagneId }, select: SELECT_LIGNE, orderBy: [{ ordre: 'asc' }, { id: 'asc' }] })
  const essence = nomEssenceCampagne(campagne)
  const vues: LigneInventaire[] = lignes.map((l) => ({
    id: l.id, rang: l.rang, espece: l.espece ?? essence, variete: l.variete, provenance: l.provenance, porteGreffe: l.porteGreffeRef?.nom ?? l.porteGreffe, nombrePlants: l.nombrePlants,
    enInventaire: plantsEnInventaire(compter(l)), reste: resteAInventorier(compter(l)),
    arbres: l.arbres.map(({ id, nom }) => ({ id, nom })), lots: l.lotsArbres.map(({ id, nom, effectif }) => ({ id, nom, effectif })),
  }))
  if (!vues.length) {
    const nombrePlants = campagne.nombrePlants ?? 0
    vues.push({ id: null, rang: null, espece: essence, variete: campagne.varieteOuProvenance, provenance: campagne.pepiniere, porteGreffe: null, nombrePlants, enInventaire: 0, reste: nombrePlants, arbres: [], lots: [] })
  }
  // Fiches déjà saisies à la main que l'on peut rattacher : même parcelle, sans campagne.
  const disponibles = await tx.arbre.findMany({
    where: { AND: [filtreArbresVivants(userId)], ligneCampagneId: null, ...(campagne.parcelleGeoId ? { parcelleGeoId: campagne.parcelleGeoId } : {}) },
    select: { id: true, nom: true, variete: true, datePlantation: true }, orderBy: { nom: 'asc' }, take: 500,
  })
  return { plantee: campagne.datePlantationReelle !== null, lignes: vues, disponibles }
}

export async function passerEnInventaire(tx: Tx, userId: string, campagneId: number, corps: Record<string, unknown>) {
  await tx.$queryRaw`SELECT id FROM campagnes_plantation WHERE id = ${campagneId} AND user_id = ${userId} FOR UPDATE`
  const campagne = await campagnePlantee(tx, userId, campagneId)
  if (!campagne.datePlantationReelle) throw new ErreurVerger('Cette campagne n’est pas encore plantée : notez d’abord sa date de plantation, dans l’onglet « Suivi reprise ».', 409)
  const existantes = await tx.ligneCampagne.findMany({ where: { userId, campagneId }, select: { id: true }, orderBy: { id: 'asc' } })
  let ligneId = corps.ligneId == null ? null : Number(corps.ligneId)
  if (ligneId === null) {
    if (existantes.length) throw new ErreurVerger('Choisissez le rang concerné.', 400, 'ligneId')
    if (!campagne.nombrePlants) throw new ErreurVerger('Indiquez d’abord le nombre de plants de cette campagne.', 409, 'nombre')
    ligneId = (await tx.ligneCampagne.create({ data: { userId, campagneId, variete: campagne.varieteOuProvenance, provenance: campagne.pepiniere, porteGreffeId: campagne.porteGreffeId, nombrePlants: campagne.nombrePlants }, select: { id: true } })).id
  } else if (!existantes.some((l) => l.id === ligneId)) throw new ErreurVerger('Rang introuvable dans cette campagne.', 404, 'ligneId')

  const ligne = (await tx.ligneCampagne.findFirst({ where: { id: ligneId, userId }, select: SELECT_LIGNE }))!
  const reste = resteAInventorier(compter(ligne))
  const trop = (nombre: number) => {
    if (nombre > reste) throw new ErreurVerger(reste === 0
      ? 'Tous les plants de ce rang sont déjà à l’inventaire : rien n’a été ajouté.'
      : `Il ne reste que ${reste} plant${reste > 1 ? 's' : ''} de ce rang à passer à l’inventaire.`, 409, 'nombre')
  }
  const nomEspece = ligne.espece ?? nomEssenceCampagne(campagne)

  if (corps.mode === 'rattacher') {
    const ids: number[] = Array.isArray(corps.arbreIds) ? [...new Set(corps.arbreIds.map(Number))] : []
    if (!ids.length) throw new ErreurVerger('Choisissez les fiches à rattacher.', 400, 'arbreIds')
    trop(ids.length)
    const { count } = await tx.arbre.updateMany({ where: { AND: [filtreArbresVivants(userId)], id: { in: ids }, ligneCampagneId: null }, data: { ligneCampagneId: ligne.id } })
    if (count !== ids.length) throw new ErreurVerger('Une des fiches choisies est déjà rattachée à une campagne, ou n’existe plus. Relisez la liste.', 409, 'arbreIds')
    return { mode: 'rattacher' as const, nombre: count }
  }

  if (!nomEspece) throw new ErreurVerger('Indiquez d’abord l’essence de cette campagne.', 409, 'espece')
  const nombre = corps.nombre === undefined || corps.nombre === '' ? reste : lireEntierPositif(corps.nombre, 'nombre', 'Nombre de plants')
  if (nombre === 0) trop(1)
  trop(nombre)
  const base = lireTexte(corps.base, 'base', 80) ?? [ligne.variete ?? nomEspece, ligne.rang ? `rang ${ligne.rang}` : null].filter(Boolean).join(' ')
  const espece = await resoudreEspeceArbre(tx, userId, nomEspece)
  const parcelleGeoId = campagne.parcelleGeoId

  if (corps.mode === 'lot') {
    const parcelle = parcelleGeoId ? await tx.parcelleGeo.findFirst({ where: { id: parcelleGeoId, userId }, select: { id: true, usage: true, couches: true } }) : null
    if (!parcelle || !parcelleCompatibleVerger({ ...parcelle, couches: parcelle.couches.map(String) })) throw new ErreurVerger('Un lot d’arbres se rattache à une parcelle verger : choisissez celle de la campagne, ou créez des arbres.', 409, 'parcelleGeoId')
    const suivi = await suiviIndividuelExiste(tx, userId, parcelle.id, espece.espece)
    if (suivi) throw new ErreurVerger(`Des arbres de cette espèce ont déjà leur propre fiche sur cette parcelle (« ${suivi.nom} ») : créez plutôt des arbres.`, 409)
    const lot = await tx.lotArbres.create({ data: { userId, nom: base, espece: espece.espece, variete: ligne.variete, effectif: nombre, parcelleGeoId: parcelle.id, datePlantation: campagne.datePlantationReelle, ligneCampagneId: ligne.id }, select: { id: true, nom: true } })
    return { mode: 'lot' as const, nombre, lot }
  }

  if (corps.mode !== 'arbres') throw new ErreurVerger('Choisissez de rattacher des fiches, de créer un lot ou des arbres.', 400, 'mode')
  if (nombre > MAX_INDIVIDUALISATION) throw new ErreurVerger(`Créez au plus ${MAX_INDIVIDUALISATION} arbres à la fois, ou un seul lot.`, 400, 'nombre')
  await verifierSuiviIndividuel(tx, userId, parcelleGeoId, [espece.espece])
  const [existants, voisins, dejaPlaces] = await Promise.all([
    tx.arbre.findMany({ where: { userId }, select: { nom: true } }),
    tx.arbre.aggregate({ where: { userId, parcelleGeoId }, _min: { posX: true }, _max: { posY: true } }),
    ligne.rang ? tx.arbre.aggregate({ where: { userId, parcelleGeoId, rang: ligne.rang }, _max: { place: true } }) : null,
  ])
  const pas = campagne.ecartementPlant && campagne.ecartementPlant > 0 ? campagne.ecartementPlant : 2.5
  const x0 = voisins._min.posX ?? 0, y0 = voisins._max.posY === null ? 0 : voisins._max.posY + 3
  const arbres = []
  for (const [i, nom] of nomsIndividuels(base, nombre, existants.map((a) => a.nom ?? '')).entries()) {
    const arbre = await tx.arbre.create({
      data: {
        userId, nom, type: TYPE_ARBRE[campagne.typeFormation] ?? 'forestier', espece: espece.espece, especeId: espece.especeId, variete: ligne.variete,
        porteGreffeId: ligne.porteGreffeId, portGreffe: ligne.porteGreffeId ? null : ligne.porteGreffe, fournisseur: ligne.provenance ?? campagne.pepiniere,
        datePlantation: campagne.datePlantationReelle, productif: productifParDefaut(espece.espece, campagne.datePlantationReelle), parcelleGeoId, zoneId: campagne.zoneVergerId,
        distancePlantation: campagne.ecartementPlant, distanceRang: campagne.ecartementRang,
        posX: Math.round((x0 + i * pas) * 10) / 10, posY: y0, envergure: 2,
        rang: ligne.rang, place: ligne.rang ? (dejaPlaces?._max.place ?? 0) + i + 1 : null, ligneCampagneId: ligne.id,
      },
    })
    await genererCalendrierEntretien(arbre, userId, tx)
    arbres.push({ id: arbre.id, nom: arbre.nom })
  }
  return { mode: 'arbres' as const, nombre: arbres.length, arbres }
}
