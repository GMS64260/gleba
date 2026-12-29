/**
 * De la campagne plantée à l'inventaire du verger : rattacher des fiches ou un
 * lot déjà saisis, créer un lot ou des arbres étiquetés. Chaque plant ne passe qu'une
 * fois : rouvrir la campagne ne propose que ce qui manque.
 */
import type { CampagnePlantation, Prisma } from '@prisma/client'
import { productifParDefaut } from '@/lib/tree-care-calendar'
import { genererCalendrierEntretien } from './creation-arbre'
import { lireEntierPositif, lireTexte } from './dates-verger'
import { ErreurVerger } from './erreur'
import { nomEssenceCampagne } from './essence-campagne'
import { especeEtTypeNaissants } from './espece-arbre'
import { filtreArbresVivants } from './arbres-vivants'
import { MAX_INDIVIDUALISATION } from './individualiser-lot'
import { parcelleCompatibleVerger } from './lot-arbres'
import { horsDeCesLots, plantsDeDepart, plantsEnInventaire, resteAInventorier } from './lignes-campagne'
import { nomsIndividuels } from './mouvements-lot'
import { suiviIndividuelExiste, verifierSuiviIndividuel } from './suivi-individuel'

type Tx = Prisma.TransactionClient
type Campagne = CampagnePlantation & { espece: { nom: string | null; nomLatin: string | null } | null }

const SELECT_LOT = { id: true, nom: true, effectif: true, mouvements: { select: { type: true, quantite: true } } } satisfies Prisma.LotArbresSelect

const SELECT_LIGNE = {
  id: true, ordre: true, rang: true, espece: true, variete: true, provenance: true, porteGreffe: true, porteGreffeId: true, nombrePlants: true,
  porteGreffeRef: { select: { nom: true } },
  arbres: { select: { id: true, nom: true, lotOrigineId: true }, orderBy: { id: 'asc' } },
  lotsArbres: { select: SELECT_LOT },
} satisfies Prisma.LigneCampagneSelect

type LigneLue = Prisma.LigneCampagneGetPayload<{ select: typeof SELECT_LIGNE }>

const compter = (l: LigneLue) => ({ nombrePlants: l.nombrePlants, arbres: horsDeCesLots(l.arbres, l.lotsArbres).length, lots: l.lotsArbres })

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

async function campagnePlantee(tx: Tx, userId: string, campagneId: number): Promise<Campagne> {
  const campagne = await tx.campagnePlantation.findFirst({ where: { id: campagneId, userId }, include: { espece: { select: { nom: true, nomLatin: true } } } })
  if (!campagne) throw new ErreurVerger('Campagne introuvable.', 404)
  return campagne
}

/** Fiches proposées au rattachement ; au-delà, l'écran le dit. */
export const MAX_FICHES_PROPOSEES = 500

/** Sans campagne, ni par elle-même ni par le lot dont elle sort. */
const SANS_CAMPAGNE = { ligneCampagneId: null, NOT: { lotOrigine: { ligneCampagneId: { not: null } } } } satisfies Prisma.ArbreWhereInput

export interface InventaireLu {
  plantee: boolean
  lignes: LigneInventaire[]
  /** La campagne a une parcelle : seuls ses arbres et ses lots sont proposés. */
  surLaParcelle: boolean
  disponibles: { id: number; nom: string; variete: string | null; datePlantation: Date | null }[]
  disponiblesTronques: boolean
  /** Noms de fiches finissant par un numéro : l'écran annonce les premiers libres, comme `passerEnInventaire` les donnera. */
  nomsNumerotes: string[]
  /** `plants` : ceux du départ, pertes et passages en fiches compris, sans les ajouts notés ensuite. */
  lotsDisponibles: { id: number; nom: string; variete: string | null; datePlantation: Date | null; plants: number }[]
}

export async function lireInventaire(tx: Tx, userId: string, campagneId: number): Promise<InventaireLu> {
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
  // Fiches et lots déjà saisis à la main que l'on peut rattacher.
  const parcelle = campagne.parcelleGeoId ? { parcelleGeoId: campagne.parcelleGeoId } : {}
  const [disponibles, lots, noms] = await Promise.all([
    tx.arbre.findMany({
      where: { AND: [filtreArbresVivants(userId), SANS_CAMPAGNE], ...parcelle },
      select: { id: true, nom: true, variete: true, datePlantation: true }, orderBy: { nom: 'asc' }, take: MAX_FICHES_PROPOSEES + 1,
    }),
    tx.lotArbres.findMany({ where: { userId, ligneCampagneId: null, ...parcelle }, select: { ...SELECT_LOT, variete: true, datePlantation: true }, orderBy: { nom: 'asc' } }),
    tx.arbre.findMany({ where: { userId }, select: { nom: true } }),
  ])
  return {
    plantee: campagne.datePlantationReelle !== null, lignes: vues, surLaParcelle: campagne.parcelleGeoId !== null,
    disponibles: disponibles.slice(0, MAX_FICHES_PROPOSEES), disponiblesTronques: disponibles.length > MAX_FICHES_PROPOSEES,
    nomsNumerotes: [...new Set(noms.flatMap((a) => (/\d\s*$/.test(a.nom) ? [a.nom] : [])))],
    lotsDisponibles: lots.map((l) => ({ id: l.id, nom: l.nom, variete: l.variete, datePlantation: l.datePlantation, plants: plantsDeDepart({ arbres: 0, lots: [l] }) })),
  }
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
    const { count } = await tx.arbre.updateMany({ where: { AND: [filtreArbresVivants(userId), SANS_CAMPAGNE], id: { in: ids } }, data: { ligneCampagneId: ligne.id } })
    if (count !== ids.length) throw new ErreurVerger('Une des fiches choisies est déjà rattachée à une campagne, ou n’existe plus. Relisez la liste.', 409, 'arbreIds')
    return { mode: 'rattacher' as const, nombre: count }
  }

  if (corps.mode === 'rattacher_lot') {
    const lotId = Number(corps.lotId)
    const lot = Number.isInteger(lotId) ? await tx.lotArbres.findFirst({ where: { id: lotId, userId, ligneCampagneId: null }, select: SELECT_LOT }) : null
    if (!lot) throw new ErreurVerger('Ce lot est déjà rattaché à une campagne, ou n’existe plus. Relisez la liste.', 409, 'lotId')
    // Les arbres qui en sont sortis comptent avec lui : rattachés à un autre rang, ils compteraient deux fois.
    const ailleurs = await tx.arbre.findFirst({ where: { userId, lotOrigineId: lot.id, ligneCampagneId: { not: null }, NOT: { ligneCampagneId: ligne.id } }, select: { nom: true } })
    if (ailleurs) throw new ErreurVerger(`« ${ailleurs.nom} », sorti de ce lot, est déjà rattaché à un autre rang : ce lot ne peut pas l’être ici.`, 409, 'lotId')
    const deDepart = plantsDeDepart({ arbres: 0, lots: [lot] })
    // Ses arbres déjà rattachés à ce rang comptent avec lui, une seule fois.
    const autres = plantsEnInventaire(compter({ ...ligne, arbres: ligne.arbres.filter((a) => a.lotOrigineId !== lot.id) }))
    if (autres + deDepart > ligne.nombrePlants) {
      throw new ErreurVerger(`Ce lot compte ${deDepart} plants, et il n’en reste que ${reste} à passer à l’inventaire sur ce rang.`, 409, 'lotId')
    }
    await tx.lotArbres.update({ where: { id: lot.id, userId }, data: { ligneCampagneId: ligne.id } })
    await tx.arbre.updateMany({ where: { userId, lotOrigineId: lot.id }, data: { ligneCampagneId: ligne.id } })
    return { mode: 'rattacher_lot' as const, nombre: deDepart, lot: { id: lot.id, nom: lot.nom } }
  }

  if (!nomEspece) throw new ErreurVerger('Indiquez d’abord l’essence de cette campagne.', 409, 'espece')
  const nombre = corps.nombre === undefined || corps.nombre === '' ? reste : lireEntierPositif(corps.nombre, 'nombre', 'Nombre de plants')
  if (nombre === 0) trop(1)
  trop(nombre)
  const base = lireTexte(corps.base, 'base', 80) ?? [ligne.variete ?? nomEspece, ligne.rang ? `rang ${ligne.rang}` : null].filter(Boolean).join(' ')
  const espece = await especeEtTypeNaissants(tx, userId, nomEspece, { typeFormation: campagne.typeFormation })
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
        userId, nom, type: espece.type, espece: espece.espece, especeId: espece.especeId, variete: ligne.variete,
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

/**
 * Nombres corrigés rang par rang, à écrire sous le verrou de la campagne.
 * Jamais sous ce qui est déjà au verger : ces plants existent.
 */
export async function corrigerPlantsDesRangs(tx: Tx, userId: string, campagneId: number, voulus: ReadonlyMap<number, number>) {
  if (!voulus.size) return
  const lignes = await tx.ligneCampagne.findMany({ where: { userId, campagneId, id: { in: [...voulus.keys()] } }, select: SELECT_LIGNE })
  if (lignes.length !== voulus.size) throw new ErreurVerger('Un rang de cette campagne n’existe plus. Relisez-la.', 409, 'nombrePlants')
  for (const ligne of lignes) {
    const nombrePlants = voulus.get(ligne.id)!, places = plantsDeDepart(compter(ligne))
    if (nombrePlants === ligne.nombrePlants) continue
    if (nombrePlants < places) {
      throw new ErreurVerger(`${ligne.rang ? `Rang ${ligne.rang} : ` : ''}${places} plant${places > 1 ? 's sont' : ' est'} déjà à l’inventaire. Indiquez au moins ce nombre.`, 409, 'nombrePlants')
    }
    await tx.ligneCampagne.update({ where: { id: ligne.id, userId }, data: { nombrePlants } })
  }
}
