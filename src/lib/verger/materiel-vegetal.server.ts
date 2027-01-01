/**
 * Écriture de la réserve végétale : lots de greffons, de porte-greffes et de
 * boutures. Chaque geste relit le lot sous verrou, et aucun solde ne passe sous
 * zéro, même à une date passée.
 */
import type { MaterielVegetal, Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { productifParDefaut } from '@/lib/tree-care-calendar'
import { formatJourPiece } from '@/lib/facture-regles'
import { jourCivilStocke } from '@/lib/jour-civil'
import { verrouillerStockCommercial } from '@/lib/stocks/verrou-commercial'
import { genererCalendrierEntretien } from './creation-arbre'
import { lireEntierPositif, lireJour, lireJourFait, lireTexte } from './dates-verger'
import { ErreurVerger } from './erreur'
import { especeEtTypeNaissants } from './espece-arbre'
import { MAX_INDIVIDUALISATION } from './individualiser-lot'
import { parcelleCompatibleVerger } from './lot-arbres'
import { horsDeCesLots, plantsDeDepart } from './lignes-campagne'
import { bilanMateriel, estNatureMateriel, jourDeSoldeNegatif, LIBELLES_MOUVEMENT_MATERIEL, MOTIF_GREFFE_SUR_ARBRE, MOTIF_PORTE_GREFFES, MOUVEMENTS_PAR_NATURE, phraseSolde, sortieDuPlant, sortieJumelle, type MouvementMateriel, type NatureMateriel, type TypeMouvementMateriel } from './materiel-vegetal'
import { nomsIndividuels } from './mouvements-lot'
import { porteGreffeAccessible } from './porte-greffe-accessible'
import { suiviIndividuelExiste, verifierSuiviIndividuel } from './suivi-individuel'

type Tx = Prisma.TransactionClient
type Corps = Record<string, unknown>

/** Lignes du lot, sans écraser ce que la requête n'a pas nommé. */
async function lireFiche(tx: Tx, userId: string, corps: Corps, existant: MaterielVegetal | null) {
  const texte = (champ: string, max?: number) => lireTexte(corps[champ], champ, max)
  const nom = texte('nom', 80), espece = texte('espece', 80)
  if (nom === null || (!existant && !nom)) throw new ErreurVerger('Donnez un nom à ce lot : c’est son repère sur l’étiquette.', 400, 'nom')
  if (espece === null || (!existant && !espece)) throw new ErreurVerger('Indiquez l’espèce.', 400, 'espece')
  const datePrelevement = corps.datePrelevement === undefined && existant ? undefined : lireJourFait(corps.datePrelevement, 'datePrelevement')
  const prelevement = datePrelevement ?? existant!.datePrelevement
  // En modification, `modifierMateriel` juge les dates ensemble, et seulement si
  // l'une change : l'écran renvoie toujours tous les champs, et un ancien lot
  // incohérent doit rester annotable.
  const dateMiseEnCulture = corps.dateMiseEnCulture
    ? lireJourFait(corps.dateMiseEnCulture, 'dateMiseEnCulture', existant ? undefined : { date: prelevement, refus: (j) => `Le prélèvement est du ${j} : la mise en culture ne peut pas le précéder.` })
    : lireJour(corps.dateMiseEnCulture, 'dateMiseEnCulture')
  let arbreSourceId: number | null | undefined
  if (corps.arbreSourceId !== undefined) {
    arbreSourceId = corps.arbreSourceId === null || corps.arbreSourceId === '' ? null : Number(corps.arbreSourceId)
    if (arbreSourceId !== null && !(Number.isInteger(arbreSourceId) && await tx.arbre.findFirst({ where: { id: arbreSourceId, userId }, select: { id: true } }))) {
      throw new ErreurVerger('Pied donneur introuvable.', 404, 'arbreSourceId')
    }
  }
  const porteGreffeId = texte('porteGreffeId')
  if (porteGreffeId && porteGreffeId !== existant?.porteGreffeId && !(await porteGreffeAccessible(userId, porteGreffeId))) throw new ErreurVerger('Porte-greffe introuvable.', 400, 'porteGreffeId')
  return {
    ...(nom ? { nom } : {}), ...(espece ? { espece } : {}), ...(datePrelevement ? { datePrelevement } : {}),
    variete: texte('variete', 80), provenance: texte('provenance'), emplacement: texte('emplacement'), technique: texte('technique'), substrat: texte('substrat'),
    conditions: texte('conditions', 500), notes: texte('notes', 2000), unite: texte('unite', 30) ?? undefined,
    porteGreffeId, arbreSourceId, dateMiseEnCulture, prochainControle: lireJour(corps.prochainControle, 'prochainControle'),
  }
}

export async function materielSousVerrou(tx: Tx, userId: string, id: number) {
  if (!Number.isInteger(id) || id <= 0) throw new ErreurVerger('Lot invalide.', 400)
  await tx.$queryRaw`SELECT id FROM materiels_vegetaux WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`
  const materiel = await tx.materielVegetal.findFirst({ where: { id, userId }, include: { mouvements: { orderBy: [{ date: 'asc' }, { id: 'asc' }] } } })
  if (!materiel) throw new ErreurVerger('Ce lot n’existe plus. Relisez la liste.', 404)
  return materiel
}
type MaterielLu = Awaited<ReturnType<typeof materielSousVerrou>>

/**
 * Un geste se date entre le prélèvement du lot et sa clôture. Contrôle commun à
 * tous les chemins qui débitent un lot (geste, greffe sur un arbre, greffe
 * redatée, porte-greffes d'une greffe sur table) : la greffe créée depuis la
 * fiche d'un arbre et le lot de porte-greffes y échappaient (revue du 2026-12-31).
 */
export function exigerJourDuLot(lot: Pick<MaterielVegetal, 'nom' | 'nature' | 'datePrelevement' | 'closLe'>, date: Date, champ = 'date') {
  const jour = jourCivilStocke(date)!
  if (jour < jourCivilStocke(lot.datePrelevement)!) {
    throw new ErreurVerger(lot.nature === 'greffon'
      ? `Les greffons de « ${lot.nom} » ont été prélevés le ${formatJourPiece(lot.datePrelevement)} : ils ne peuvent pas servir avant.`
      : `« ${lot.nom} » date du ${formatJourPiece(lot.datePrelevement)} : ce geste ne peut pas le précéder.`, 400, champ)
  }
  if (lot.closLe && jour > jourCivilStocke(lot.closLe)!) {
    throw new ErreurVerger(`Le lot « ${lot.nom} » est terminé depuis le ${formatJourPiece(lot.closLe)} : rouvrez-le pour y noter un geste après cette date.`, 409, champ)
  }
}

function exigerSolde(lot: Pick<MaterielVegetal, 'nature' | 'nom'>, initiale: number, mouvements: readonly MouvementMateriel[], refus: (jour: string) => string, champ = 'quantite') {
  const jour = jourDeSoldeNegatif(lot.nature, initiale, mouvements)
  if (jour) throw new ErreurVerger(refus(formatJourPiece(jour)), 409, champ)
}

export async function creerMateriel(userId: string, corps: Corps) {
  if (!estNatureMateriel(corps.nature)) throw new ErreurVerger('Choisissez des greffons, des porte-greffes ou des boutures.', 400, 'nature')
  const nature: NatureMateriel = corps.nature
  const quantiteInitiale = lireEntierPositif(corps.quantiteInitiale, 'quantiteInitiale', 'Quantité')
  return prisma.$transaction(async (tx) => {
    const fiche = await lireFiche(tx, userId, corps, null)
    return tx.materielVegetal.create({ data: { ...fiche, userId, nature, quantiteInitiale, nom: fiche.nom!, espece: fiche.espece!, datePrelevement: fiche.datePrelevement! } })
  })
}

export async function modifierMateriel(tx: Tx, userId: string, id: number, corps: Corps) {
  const lot = await materielSousVerrou(tx, userId, id)
  const fiche = await lireFiche(tx, userId, corps, lot)
  const quantiteInitiale = corps.quantiteInitiale === undefined ? lot.quantiteInitiale : lireEntierPositif(corps.quantiteInitiale, 'quantiteInitiale', 'Quantité')
  if (quantiteInitiale !== lot.quantiteInitiale) {
    exigerSolde(lot, quantiteInitiale, lot.mouvements, (jour) => `Avec ${quantiteInitiale} au départ, ce lot serait en négatif le ${jour}. Corrigez d’abord ses mouvements.`, 'quantiteInitiale')
  }
  const closLe = corps.closLe === undefined ? undefined : corps.closLe === null || corps.closLe === '' ? null : lireJourFait(corps.closLe, 'closLe')
  // Prélèvement, mise en culture, mouvements et clôture se jugent ENSEMBLE, sur
  // les dates qui resteront : chacune ne se comparait qu'à l'ancienne valeur
  // d'une autre (revue du 2026-12-31). Seulement si l'une change de jour : un
  // ancien lot incohérent reste annotable et rouvrable.
  const J = (d: Date | null | undefined) => jourCivilStocke(d) ?? null
  const prelevement = fiche.datePrelevement ?? lot.datePrelevement
  const culture = fiche.dateMiseEnCulture === undefined ? lot.dateMiseEnCulture : fiche.dateMiseEnCulture
  const cloture = closLe === undefined ? lot.closLe : closLe
  const bouge = { prelevement: J(prelevement) !== J(lot.datePrelevement), culture: J(culture) !== J(lot.dateMiseEnCulture), cloture: J(cloture) !== J(lot.closLe) }
  if (bouge.prelevement || bouge.culture || bouge.cloture) {
    const premier = lot.mouvements[0], dernier = lot.mouvements[lot.mouvements.length - 1]
    if (culture && J(culture)! < J(prelevement)!) {
      throw new ErreurVerger(`Le prélèvement est du ${formatJourPiece(prelevement)} : la mise en culture ne peut pas le précéder.`, 400, bouge.culture ? 'dateMiseEnCulture' : 'datePrelevement')
    }
    if (premier && J(premier.date)! < J(prelevement)!) {
      throw new ErreurVerger(`Ce lot a déjà un mouvement du ${formatJourPiece(premier.date)} : il ne peut pas avoir été prélevé après.`, 409, 'datePrelevement')
    }
    if (cloture) {
      if (J(cloture)! < J(prelevement)!) throw new ErreurVerger(`Ce lot date du ${formatJourPiece(prelevement)} : il ne se termine pas avant.`, 400, bouge.cloture ? 'closLe' : 'datePrelevement')
      if (culture && J(cloture)! < J(culture)!) throw new ErreurVerger(`Ce lot a été mis en culture le ${formatJourPiece(culture)} : il ne se termine pas avant.`, 400, bouge.cloture ? 'closLe' : 'dateMiseEnCulture')
      if (dernier && J(dernier.date)! > J(cloture)!) throw new ErreurVerger(`Ce lot a un mouvement du ${formatJourPiece(dernier.date)} : terminez-le ce jour-là ou après.`, 409, 'closLe')
    }
  }
  return tx.materielVegetal.update({ where: { id, userId }, data: { ...fiche, quantiteInitiale, closLe } })
}

export async function supprimerMateriel(tx: Tx, userId: string, id: number) {
  const lot = await materielSousVerrou(tx, userId, id)
  const [greffes, arbres, lots] = await Promise.all([
    tx.greffe.count({ where: { userId, materielId: id } }), tx.arbre.count({ where: { userId, materielOrigineId: id } }), tx.lotArbres.count({ where: { userId, materielOrigineId: id } }),
  ])
  if (lot.mouvements.length || greffes || arbres || lots) throw new ErreurVerger('Ce lot a des mouvements ou des arbres qui en sont issus : il reste dans l’historique. Terminez-le s’il n’est plus en culture.', 409)
  await tx.materielVegetal.delete({ where: { id, userId } })
}

interface Geste { type: TypeMouvementMateriel; quantite: number; date: Date; etat?: string | null; motif?: string | null; notes?: string | null; greffeId?: number | null; createdAt?: Date }

/** Ajoute un mouvement à un lot déjà verrouillé. */
export async function ajouterMouvement(tx: Tx, userId: string, lot: MaterielLu, geste: Geste, champ = 'date') {
  exigerJourDuLot(lot, geste.date, champ)
  const etat = lot.nature === 'bouture' && (geste.type === 'perte' || geste.type === 'correction') ? (geste.etat === 'enracinee' ? 'enracinee' : 'attente') : null
  const mouvement = { ...geste, etat }
  const avant = bilanMateriel(lot.nature, lot.quantiteInitiale, lot.mouvements)
  exigerSolde(lot, lot.quantiteInitiale, [...lot.mouvements, mouvement], (jour) =>
    `« ${lot.nom} » n’en a pas assez : ${phraseSolde(lot.nature, avant)} aujourd’hui, et ce geste le rendrait négatif le ${jour}.`)
  return tx.mouvementMateriel.create({ data: { userId, materielId: lot.id, type: geste.type, quantite: geste.quantite, date: geste.date, etat, motif: geste.motif ?? null, notes: geste.notes ?? null, greffeId: geste.greffeId ?? null, createdAt: geste.createdAt } })
}

function lireGeste(lot: MaterielLu, corps: Corps): Geste {
  const type = corps.type as TypeMouvementMateriel
  if (!MOUVEMENTS_PAR_NATURE[lot.nature as NatureMateriel]?.includes(type)) throw new ErreurVerger('Ce geste ne s’applique pas à ce lot.', 400, 'type')
  const date = lireJourFait(corps.date, 'date', { date: lot.datePrelevement, refus: (j) => `Ce lot date du ${j} : ce geste ne peut pas le précéder.` })
  let quantite: number
  if (type === 'correction') {
    quantite = Number(corps.quantite)
    if (!Number.isInteger(quantite) || quantite === 0 || Math.abs(quantite) > 100_000) throw new ErreurVerger('Correction : indiquez un nombre entier, négatif pour retirer.', 400, 'quantite')
  } else quantite = lireEntierPositif(corps.quantite, 'quantite', 'Quantité')
  if (lot.nature === 'bouture' && (type === 'perte' || type === 'correction') && corps.etat !== 'attente' && corps.etat !== 'enracinee') {
    throw new ErreurVerger('Précisez s’il s’agit de boutures enracinées ou encore en attente.', 400, 'etat')
  }
  return { type, quantite, date, etat: typeof corps.etat === 'string' ? corps.etat : null, motif: lireTexte(corps.motif, 'motif') ?? null, notes: lireTexte(corps.notes, 'notes', 2000) ?? null }
}

/**
 * Note un geste daté. Un repiquage ou une greffe sur table peut créer les
 * arbres ou le lot qui en sortent, et consommer un lot de porte-greffes.
 */
export async function noterGesteMateriel(userId: string, id: number, corps: Corps) {
  return prisma.$transaction(async (tx) => {
    await verrouillerStockCommercial(tx, userId)
    const lot = await materielSousVerrou(tx, userId, id)
    if (lot.closLe) throw new ErreurVerger('Ce lot est terminé : rouvrez-le pour y noter un geste.', 409)
    const geste = lireGeste(lot, corps)
    const sortie = geste.type === 'repiquage' || geste.type === 'utilisation'
    let porteGreffe: MaterielLu | null = null
    if (geste.type === 'utilisation' && corps.porteGreffeLotId) {
      porteGreffe = await materielSousVerrou(tx, userId, Number(corps.porteGreffeLotId))
      if (porteGreffe.nature !== 'porte_greffe' || porteGreffe.id === lot.id) throw new ErreurVerger('Choisissez un lot de porte-greffes.', 400, 'porteGreffeLotId')
      if (porteGreffe.closLe) throw new ErreurVerger(`« ${porteGreffe.nom} » est terminé.`, 409, 'porteGreffeLotId')
    }
    // Le même instant sur les deux lignes : c'est à lui que l'annulation les réunit.
    const createdAt = new Date()
    await ajouterMouvement(tx, userId, lot, { ...geste, createdAt })
    if (porteGreffe) await ajouterMouvement(tx, userId, porteGreffe, { type: 'utilisation', quantite: geste.quantite, date: geste.date, motif: `${MOTIF_PORTE_GREFFES}${lot.nom} »`, createdAt }, 'porteGreffeLotId')
    // Les plants créés portent l'instant du geste : c'est lui qui les relie à cette sortie.
    const creation = sortie && corps.creation && typeof corps.creation === 'object' ? await creerDepuisMateriel(tx, userId, lot, porteGreffe, { ...geste, createdAt }, corps.creation as Corps) : null
    if (corps.prochainControle !== undefined) await tx.materielVegetal.update({ where: { id, userId }, data: { prochainControle: lireJour(corps.prochainControle, 'prochainControle') } })
    return { materiel: await materielSousVerrou(tx, userId, id), creation }
  }, { timeout: 60_000 })
}

async function creerDepuisMateriel(tx: Tx, userId: string, lot: MaterielLu, porteGreffe: MaterielLu | null, geste: Geste, corps: Corps) {
  const parcelleGeoId = lireTexte(corps.parcelleGeoId, 'parcelleGeoId') ?? null
  const parcelle = parcelleGeoId ? await tx.parcelleGeo.findFirst({ where: { id: parcelleGeoId, userId }, select: { id: true, usage: true, couches: true } }) : null
  if (parcelleGeoId && !parcelle) throw new ErreurVerger('Parcelle introuvable.', 404, 'parcelleGeoId')
  const base = lireTexte(corps.base, 'base', 80) ?? lot.nom
  const espece = await especeEtTypeNaissants(tx, userId, lot.espece, { demande: corps.type })
  const greffe = geste.type === 'utilisation'
  if (corps.genre === 'lot') {
    if (!parcelle || !parcelleCompatibleVerger({ ...parcelle, couches: parcelle.couches.map(String) })) throw new ErreurVerger('Un lot d’arbres se rattache à une parcelle verger.', 400, 'parcelleGeoId')
    const suivi = await suiviIndividuelExiste(tx, userId, parcelle.id, espece.espece)
    if (suivi) throw new ErreurVerger(`Des arbres de cette espèce ont déjà leur propre fiche sur cette parcelle (« ${suivi.nom} ») : créez plutôt des arbres.`, 409, 'parcelleGeoId')
    const cree = await tx.lotArbres.create({ data: { userId, nom: base, espece: espece.espece, variete: lot.variete, effectif: geste.quantite, parcelleGeoId: parcelle.id, datePlantation: geste.date, materielOrigineId: lot.id, createdAt: geste.createdAt } })
    return { genre: 'lot' as const, id: cree.id, nom: cree.nom, nombre: geste.quantite }
  }
  if (corps.genre !== 'arbres') throw new ErreurVerger('Choisissez de créer des arbres ou un lot.', 400, 'creation')
  if (geste.quantite > MAX_INDIVIDUALISATION) throw new ErreurVerger(`Créez au plus ${MAX_INDIVIDUALISATION} arbres à la fois, ou un seul lot.`, 400, 'quantite')
  await verifierSuiviIndividuel(tx, userId, parcelleGeoId, [espece.espece])
  const [existants, voisins] = await Promise.all([
    tx.arbre.findMany({ where: { userId }, select: { nom: true } }),
    tx.arbre.aggregate({ where: { userId, parcelleGeoId }, _min: { posX: true }, _max: { posY: true } }),
  ])
  const x0 = voisins._min.posX ?? 0, y0 = voisins._max.posY === null ? 0 : voisins._max.posY + 3
  const arbres = []
  for (const [i, nom] of nomsIndividuels(base, geste.quantite, existants.map((a) => a.nom ?? '')).entries()) {
    const arbre = await tx.arbre.create({
      data: {
        userId, nom, type: espece.type, espece: espece.espece, especeId: espece.especeId, variete: lot.variete, parcelleGeoId, datePlantation: geste.date,
        productif: productifParDefaut(espece.espece, geste.date), posX: Math.round((x0 + i * 2.5) * 10) / 10, posY: y0, envergure: 2, materielOrigineId: lot.id, createdAt: geste.createdAt,
        modeObtention: greffe ? 'greffe' : lot.nature === 'bouture' ? 'bouture' : null,
        ...(greffe ? { dateGreffe: geste.date, porteGreffeId: porteGreffe?.porteGreffeId ?? null, portGreffe: porteGreffe && !porteGreffe.porteGreffeId ? porteGreffe.nom : null } : {}),
        ...(lot.nature === 'porte_greffe' ? { porteGreffeId: lot.porteGreffeId, portGreffe: lot.porteGreffeId ? null : lot.nom } : {}),
      },
    })
    await genererCalendrierEntretien(arbre, userId, tx)
    arbres.push({ id: arbre.id, nom: arbre.nom })
  }
  return { genre: 'arbres' as const, arbres, nombre: arbres.length }
}

/** Plants issus de ce lot et déjà au verger. Un arbre passé en fiche depuis un lot compte avec ce lot ; arraché, il a quand même quitté la réserve ; sa fiche supprimée, il ne compte plus. */
async function plantsAuVerger(tx: Tx, userId: string, materielOrigineId: number): Promise<{ nombre: number; noms: string[]; plants: { nom: string | null; createdAt: Date }[] }> {
  const [arbres, lots] = await Promise.all([
    tx.arbre.findMany({ where: { userId, materielOrigineId }, select: { nom: true, lotOrigineId: true, createdAt: true }, orderBy: { id: 'asc' } }),
    tx.lotArbres.findMany({ where: { userId, materielOrigineId }, select: { id: true, nom: true, effectif: true, createdAt: true, mouvements: { select: { type: true, quantite: true } } }, orderBy: { id: 'asc' } }),
  ])
  const seuls = horsDeCesLots(arbres, lots)
  const plants = [...lots, ...seuls]
  return { nombre: plantsDeDepart({ arbres: seuls.length, lots }), noms: plants.map((x) => `« ${x.nom} »`), plants }
}

/**
 * Un geste noté par erreur se retire, si le compte reste juste sans lui : les
 * porte-greffes d'une greffe sur table reviennent avec les greffons, et un
 * repiquage ne se retire pas tant que ses arbres sont au verger.
 */
export async function annulerMouvementMateriel(tx: Tx, userId: string, id: number, mouvementId: number) {
  await verrouillerStockCommercial(tx, userId)
  const lot = await materielSousVerrou(tx, userId, id)
  const mouvement = lot.mouvements.find((m) => m.id === mouvementId)
  if (!mouvement) throw new ErreurVerger('Ce geste n’existe plus. Relisez le lot.', 404)
  if (mouvement.greffeId) throw new ErreurVerger('Ces greffons sont liés à une greffe : supprimez-la dans la fiche de l’arbre, ils reviendront ici.', 409)
  const nom = LIBELLES_MOUVEMENT_MATERIEL[mouvement.type as TypeMouvementMateriel] ?? mouvement.type
  exigerSolde(lot, lot.quantiteInitiale, lot.mouvements.filter((m) => m.id !== mouvementId), (jour) => `Sans ce geste (« ${nom} »), le lot serait en négatif le ${jour} : annulez d’abord les suivants.`)
  const jumelle = sortieJumelle(mouvement, mouvement.type === 'utilisation'
    ? await tx.mouvementMateriel.findMany({ where: { userId, materielId: { not: id }, type: 'utilisation', greffeId: null, quantite: mouvement.quantite } })
    : [])
  if (mouvement.type === 'repiquage' || mouvement.type === 'utilisation') {
    // Les arbres sont issus des greffons ou des boutures, jamais du lot de porte-greffes sorti avec eux.
    const origine = jumelle && mouvement.motif?.startsWith(MOTIF_PORTE_GREFFES) ? await materielSousVerrou(tx, userId, jumelle.materielId) : lot
    const sorties = origine.mouvements.reduce((s, m) => s + ((m.type === 'repiquage' || m.type === 'utilisation') && m.greffeId === null ? m.quantite : 0), 0)
    const { nombre, noms: tous, plants } = await plantsAuVerger(tx, userId, origine.id)
    // Les plants de CE geste : chacun se rattache à la sortie qui l'a créé. Une
    // sortie de greffons posés sur un arbre, restée après sa greffe, ne crée rien.
    const gesteOrigine = origine.id === lot.id ? mouvement : jumelle!
    const creatrices = origine.mouvements.filter((m) => (m.type === 'repiquage' || m.type === 'utilisation') && m.greffeId === null && !m.motif?.startsWith(MOTIF_GREFFE_SUR_ARBRE))
    const siens = plants.filter((p) => sortieDuPlant(p, creatrices)?.id === gesteOrigine.id)
    const noms = siens.length ? siens.map((p) => `« ${p.nom} »`) : tous
    if (siens.length || nombre > sorties - mouvement.quantite) {
      throw new ErreurVerger(`Des plants de ce geste sont au verger : ${noms.slice(0, 3).join(', ')}${noms.length > 3 ? ` et ${noms.length - 3} autre${noms.length > 4 ? 's' : ''}` : ''}. Supprimez-les d’abord : ils compteraient à la fois en réserve et au verger.`, 409)
    }
  }
  await tx.mouvementMateriel.deleteMany({ where: { userId, id: { in: [mouvementId, ...(jumelle ? [jumelle.id] : [])] } } })
  return materielSousVerrou(tx, userId, id)
}

const INCLUDE_LISTE = {
  mouvements: { orderBy: [{ date: 'desc' }, { id: 'desc' }] },
  arbreSource: { select: { id: true, nom: true } },
  porteGreffeRef: { select: { id: true, nom: true } },
  arbresIssus: { select: { id: true, nom: true }, orderBy: { id: 'asc' } },
  lotsIssus: { select: { id: true, nom: true, effectif: true }, orderBy: { id: 'asc' } },
  _count: { select: { greffes: true } },
} satisfies Prisma.MaterielVegetalInclude

export async function listerMateriel(userId: string) {
  const lots = await prisma.materielVegetal.findMany({ where: { userId }, include: INCLUDE_LISTE, orderBy: [{ closLe: { sort: 'desc', nulls: 'first' } }, { datePrelevement: 'desc' }, { id: 'desc' }] })
  return lots.map((lot) => ({ ...lot, bilan: bilanMateriel(lot.nature, lot.quantiteInitiale, lot.mouvements) }))
}
