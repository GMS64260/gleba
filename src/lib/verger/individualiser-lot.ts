/**
 * Passage d'un lot d'arbres en fiches individuelles : les survivants d'un rang
 * deviennent autant d'arbres liés au lot, en une fois. Le lot garde ses
 * récoltes, travaux et traitements ; rien n'est copié dans les fiches, et
 * l'effectif baisse d'autant : aucun arbre ne compte deux fois.
 */
import type { LotArbres, Prisma } from '@prisma/client'
import { productifParDefaut } from '@/lib/tree-care-calendar'
import { jourCivilStocke } from '@/lib/jour-civil'
import { genererCalendrierEntretien } from './creation-arbre'
import { especeEtTypeNaissants } from './espece-arbre'
import { ErreurVerger } from './erreur'
import { travauxDuLotJusquau } from './issus-du-lot'
import { nomsIndividuels } from './mouvements-lot'
import { enregistrerMouvementLot, jourMouvement } from './mouvements-lot.server'
import { lireRepere, placesEnSerie, refusSerie, repereCourt } from './repere'
import type { TypeArbre } from './types-arbre'

export const MAX_INDIVIDUALISATION = 200

export interface PlanIndividualisation {
  noms: string[]
  reperes: (string | null)[]
  date: Date
  /** Ce que chaque fiche reprend du lot. */
  reprises: { type: TypeArbre; espece: string; variete: string | null; parcelle: string | null; datePlantation: string | null }
  resteDansLeLot: number
  /** Travaux prévus sur le lot, qui n'iront pas sur les fiches. */
  travauxPrevus: number
  /** Traitements déjà faits : leur délai avant récolte suit les arbres (`dar.ts`). */
  traitementsFaits: number
}

type LotAvecParcelle = LotArbres & { parcelleGeo?: { nom: string } | null }

export async function planIndividualisation(tx: Prisma.TransactionClient, userId: string, lot: LotAvecParcelle, corps: Record<string, unknown>) {
  if (lot.closLe) throw new ErreurVerger('Ce lot est clos : rouvrez-le avant de passer ses arbres en fiches.', 409)
  const vu = Number(corps.effectifVu)
  if (!Number.isInteger(vu)) throw new ErreurVerger('Effectif lu manquant : relisez le lot.', 400, 'effectifVu')
  if (vu !== lot.effectif) throw new ErreurVerger(`Ce lot compte maintenant ${lot.effectif} arbre${lot.effectif > 1 ? 's' : ''}, et non ${vu} : rien n’a été créé. Vérifiez ses mouvements, puis recommencez.`, 409, 'effectifVu')
  const nombre = corps.nombre === undefined || corps.nombre === null || corps.nombre === '' ? lot.effectif : Number(corps.nombre)
  if (!Number.isInteger(nombre) || nombre < 1 || nombre > lot.effectif) throw new ErreurVerger(`Le nombre de fiches va de 1 à ${lot.effectif}, l’effectif du lot.`, 400, 'nombre')
  if (nombre > MAX_INDIVIDUALISATION) throw new ErreurVerger(`Créez au plus ${MAX_INDIVIDUALISATION} fiches à la fois : le reste du lot se passe ensuite de la même façon.`, 400, 'nombre')
  const base = typeof corps.base === 'string' && corps.base.trim() ? corps.base.trim().slice(0, 80) : lot.nom
  const premier = corps.premier === undefined || corps.premier === null || corps.premier === '' ? 1 : Number(corps.premier)
  if (!Number.isInteger(premier) || premier < 1 || premier > 9999) throw new ErreurVerger('Le premier numéro est un nombre entier, de 1 à 9999.', 400, 'premier')
  const date = jourMouvement(corps.date, lot)
  const { rang, place } = lireRepere({ rang: corps.rang ?? null, place: corps.placeDepart ?? null })
  if (place) {
    const refus = refusSerie(nombre, place, 1)
    if (refus) throw new ErreurVerger(refus, 400, 'placeDepart')
  }
  const places = place ? placesEnSerie(nombre, place, 1) : Array<null>(nombre).fill(null)
  const campagne = lot.ligneCampagneId ? await tx.campagnePlantation.findFirst({ where: { userId, lignes: { some: { id: lot.ligneCampagneId } } }, select: { typeFormation: true } }) : null
  const [existants, travauxPrevus, traitementsFaits, espece] = await Promise.all([
    tx.arbre.findMany({ where: { userId }, select: { nom: true } }),
    tx.operationArbre.count({ where: { userId, lotArbresId: lot.id, fait: false, abandonneeLe: null } }),
    tx.operationArbre.count({ where: { userId, lotArbresId: lot.id, fait: true, type: 'traitement' } }),
    especeEtTypeNaissants(tx, userId, lot.espece, { typeFormation: campagne?.typeFormation, demande: corps.type }),
  ])
  const plan: PlanIndividualisation = {
    noms: nomsIndividuels(base, nombre, existants.map((a) => a.nom ?? ''), premier),
    reperes: places.map((p) => repereCourt({ rang, place: p })),
    date,
    reprises: { type: espece.type, espece: lot.espece, variete: lot.variete, parcelle: lot.parcelleGeo?.nom ?? null, datePlantation: jourCivilStocke(lot.datePlantation) },
    resteDansLeLot: lot.effectif - nombre,
    travauxPrevus,
    traitementsFaits,
  }
  return { plan, rang: rang ?? null, places, espece }
}

/** À appeler sous `verrouillerStockCommercial` et le verrou du lot. */
export async function individualiserLot(tx: Prisma.TransactionClient, userId: string, lot: LotAvecParcelle, corps: Record<string, unknown>) {
  const { plan, rang, places, espece } = await planIndividualisation(tx, userId, lot, corps)
  const travauxFaits = await travauxDuLotJusquau(tx, userId, lot, plan.date)
  // Alignés sous les arbres déjà posés dans la parcelle : jamais empilés au même point.
  const voisins = await tx.arbre.aggregate({ where: { userId, parcelleGeoId: lot.parcelleGeoId }, _min: { posX: true }, _max: { posY: true } })
  const x0 = voisins._min.posX ?? 0, y0 = voisins._max.posY === null ? 0 : voisins._max.posY + 3
  const arbres = []
  for (const [i, nom] of plan.noms.entries()) {
    const arbre = await tx.arbre.create({
      data: {
        userId, nom, type: espece.type, espece: espece.espece, especeId: espece.especeId, variete: lot.variete,
        parcelleGeoId: lot.parcelleGeoId, datePlantation: lot.datePlantation,
        productif: productifParDefaut(espece.espece, lot.datePlantation),
        posX: Math.round((x0 + i * 2.5) * 10) / 10, posY: y0, envergure: 2,
        rang, place: places[i], lotOrigineId: lot.id, ligneCampagneId: lot.ligneCampagneId, materielOrigineId: lot.materielOrigineId,
      },
    })
    await genererCalendrierEntretien(arbre, userId, tx, travauxFaits)
    arbres.push({ id: arbre.id, nom: arbre.nom })
  }
  const { lot: apres } = await enregistrerMouvementLot(tx, userId, lot, { date: plan.date, type: 'individualisation', quantite: plan.noms.length })
  return { arbres, lot: apres, plan }
}
