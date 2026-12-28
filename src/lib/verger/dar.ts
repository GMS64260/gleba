import type { Prisma } from '@prisma/client'
import { addDays, format, startOfDay, subDays } from 'date-fns'
import { cibleDe, SELECT_LOT_CIBLE, type RefCible } from './cible'
import { fichesPresentes, selectFichesIssues } from './issus-du-lot'
import {
  agregerVerdictsDar, darIntervention, HORIZON_DAR_INCONNU_JOURS, natureInterventionDar, natureObservationDar, natureOperationDar, resoudreDar, verdictDar, VERDICT_DAR_LOT_RIEN,
  type CalendrierDar, type DarResolu, type VerdictDarLot,
} from '@/lib/phyto/delai-avant-recolte'

type Db = Pick<Prisma.TransactionClient, 'observationSante' | 'intervention' | 'operationArbre'>
/** Récolte jugée : prise sur un arbre ou sur un lot d'arbres. */
type Lot = { id: number; arbreId: number | null; lotArbresId: number | null; parcelleId: string | null; date: Date }

const calendrier: CalendrierDar = {
  ajouterJours: (jour, n) => addDays(jour, n).getTime(),
  formater: (jour) => format(jour, 'dd/MM/yyyy'),
  iso: (jour) => format(jour, 'yyyy-MM-dd'),
}

/**
 * Trois lectures bornées au tenant pour toute une liste de stocks. Règle et
 * texte légal du délai : `src/lib/phyto/delai-avant-recolte.ts` (revue
 * réglementaire du 2026-11-12, C5 : un traitement sans DAR n'est plus ignoré).
 * Le verdict distingue ce qui bloque la mise en vente de ce qui n'est qu'un
 * rappel ; il ne lit que les traitements de l'exploitation (`userId`).
 */
export async function chargerVerdictsDarFruits(db: Db, userId: string, lots: Lot[]) {
  const resultat = new Map<number, VerdictDarLot>()
  if (!lots.length) return resultat
  const arbres = [...new Set(lots.flatMap(l => l.arbreId != null ? [l.arbreId] : []))]
  const lotsArbres = [...new Set(lots.flatMap(l => l.lotArbresId != null ? [l.lotArbresId] : []))]
  // Un arbre passé en fiche garde les traitements que son lot avait déjà reçus.
  const surCible = { OR: [{ arbreId: { in: arbres } }, { lotArbresId: { in: lotsArbres } }, { lotArbres: { arbresIssus: { some: { id: { in: arbres } } } } }] }
  const lotArbres = selectFichesIssues(arbres)
  const localisation = { OR: [{ arbreId: { in: arbres } },
    { arbreId: null, cultureId: null, plancheId: null, parcelleId: { in: [...new Set(lots.flatMap(l => l.parcelleId ? [l.parcelleId] : []))] } }] }
  const dernierJour = startOfDay(new Date(lots.reduce((max, l) => Math.max(max, l.date.getTime()), 0)))
  const premierJour = startOfDay(new Date(lots.reduce((min, l) => Math.min(min, l.date.getTime()), Infinity)))
  const date = { lt: addDays(dernierJour, 1) }
  // Délai positif connu : sans borne basse, comme avant. Délai nul ou inconnu :
  // seulement sur l'horizon de rappel.
  const recents = { date: { gte: subDays(premierJour, HORIZON_DAR_INCONNU_JOURS + 1) } }
  const [observations, interventions, operations] = await Promise.all([
    db.observationSante.findMany({ where: { userId, date, OR: [{ dar: { gt: 0 } }, recents], AND: [surCible] },
      select: { arbreId: true, lotArbresId: true, lotArbres, parcelleId: true, date: true, dar: true, produit: true, numAMM: true, methodeTraitement: true } }),
    db.intervention.findMany({ where: { userId, fait: true, date, type: 'traitement_phyto',
      OR: [{ dar: { gt: 0 } }, { dar: null, produitPhytoRef: { darJours: { gt: 0 } } }, recents], AND: [localisation] },
      select: { arbreId: true, parcelleId: true, date: true, dar: true, darIndicatif: true, produitPhyto: true, geste: true, natureProduit: true, numAMM: true, produitPhytoRef: { select: { id: true, darJours: true, nomCommercial: true, classification: true } } } }),
    // Revues QA et adverse du tour 2 : les traitements réalisés saisis dans
    // Verger > Opérations (et par l'assistant) figuraient au registre phyto
    // mais pas ici ; une récolte du lendemain restait vendable sans un mot.
    // Une opération « à faire » (fait = false) n'est pas une application.
    db.operationArbre.findMany({ where: { userId, type: 'traitement', fait: true, date, OR: [{ dar: { gt: 0 } }, recents], AND: [surCible] },
      select: { arbreId: true, lotArbresId: true, lotArbres, date: true, dar: true, produit: true, natureProduit: true } }),
  ])
  type Traitement = { arbreId: number | null; lotArbresId: number | null; issus?: Set<number>; parcelleId: string | null; date: Date; dar: DarResolu; produit: string | null; nature: 'amm' | 'sans_amm' | 'sans_produit' }
  const traitements: Traitement[] = [
    ...observations.map(o => ({ arbreId: o.arbreId, lotArbresId: o.lotArbresId, issus: fichesPresentes(o.lotArbres, o.date), parcelleId: o.parcelleId, date: o.date, dar: resoudreDar(o.dar, null), produit: o.produit, nature: natureObservationDar(o) })),
    ...interventions.map(i => ({ arbreId: i.arbreId, lotArbresId: null, parcelleId: i.parcelleId, date: i.date, dar: darIntervention(i),
      produit: i.produitPhytoRef?.nomCommercial ?? i.produitPhyto, nature: natureInterventionDar(i) })),
    ...operations.map(o => ({ arbreId: o.arbreId, lotArbresId: o.lotArbresId, issus: fichesPresentes(o.lotArbres, o.date), parcelleId: null, date: o.date, dar: resoudreDar(o.dar, null), produit: o.produit, nature: natureOperationDar(o) })),
  ]
  // Un traitement vise l'arbre, le lot, ou toute la parcelle. Sans cible, il ne
  // compte que sur sa parcelle : deux arbres « absents » ne sont pas le même.
  const concerne = (t: Traitement, lot: Lot) =>
    t.arbreId != null ? t.arbreId === lot.arbreId
      : t.lotArbresId != null ? t.lotArbresId === lot.lotArbresId || (lot.arbreId != null && !!t.issus?.has(lot.arbreId))
        : lot.parcelleId != null && t.parcelleId === lot.parcelleId
  for (const lot of lots) {
    resultat.set(lot.id, agregerVerdictsDar(traitements.flatMap(t => {
      if (!concerne(t, lot)) return []
      return [verdictDar({
        jourTraitement: startOfDay(t.date).getTime(), jourRecolte: startOfDay(lot.date).getTime(),
        dar: t.dar, produit: t.produit, nature: t.nature,
      }, calendrier)]
    })))
  }
  return resultat
}

/**
 * Un produit transformé porte le verdict de ses fruits, relu à chaque appel :
 * un traitement noté après la fabrication compte aussi. Chaque message nomme
 * le lot de fruits en cause (fiche du 2026-12-27 : un lot bloqué redevenait
 * vendable une fois pressé).
 */
export async function chargerVerdictsDarTransformes(db: Db & Pick<Prisma.TransactionClient, 'mouvementStockCommercial'>, userId: string, ids: number[]) {
  const resultat = new Map<number, VerdictDarLot>()
  if (!ids.length) return resultat
  const sources = await db.mouvementStockCommercial.findMany({
    where: { userId, transformationId: { in: ids }, fruitId: { not: null } },
    select: { transformationId: true, fruit: { select: { id: true, arbreId: true, lotArbresId: true, parcelleId: true, date: true, numLot: true, effectifConcerne: true, arbre: { select: { id: true, nom: true } }, lotArbres: { select: SELECT_LOT_CIBLE } } } },
    orderBy: { id: 'asc' },
  })
  const fruits = new Map(sources.flatMap(s => s.fruit ? [[s.fruit.id, s.fruit] as const] : []))
  const verdicts = await chargerVerdictsDarFruits(db, userId, [...fruits.values()])
  for (const id of ids) {
    const lots = new Set(sources.flatMap(s => s.transformationId === id && s.fruit ? [s.fruit.id] : []))
    const nommes = [...lots].map(fruitId => {
      const fruit = fruits.get(fruitId)!, v = verdicts.get(fruitId) ?? VERDICT_DAR_LOT_RIEN
      const nommer = (m: string) => `Fruits ${fruit.numLot ? `du lot ${fruit.numLot}` : `de ${cibleDe(fruit).nom}`} : ${m}`
      return { blocages: v.blocages.map(nommer), rappels: v.rappels.map(nommer), traitements: v.traitements }
    })
    const blocages = nommes.flatMap(v => v.blocages), rappels = nommes.flatMap(v => v.rappels)
    resultat.set(id, { niveau: blocages.length ? 'bloquant' : rappels.length ? 'informatif' : 'rien', avertissements: [...blocages, ...rappels], blocages, rappels, traitements: nommes.flatMap(v => v.traitements) })
  }
  return resultat
}

/** Les messages seuls, pour les surfaces de saisie. */
export async function chargerAvertissementsDarFruits(db: Db, userId: string, lots: Lot[]) {
  const verdicts = await chargerVerdictsDarFruits(db, userId, lots)
  return new Map([...verdicts].map(([id, v]) => [id, v.avertissements]))
}

/** Verdict d'une seule récolte de fruits (vente par la fiche). */
export async function verdictDarFruit(db: Db, userId: string, cible: RefCible, parcelleId: string | null, date: Date): Promise<VerdictDarLot> {
  return (await chargerVerdictsDarFruits(db, userId, [{ id: 0, ...cible, parcelleId, date }])).get(0) ?? VERDICT_DAR_LOT_RIEN
}

/** Le délai porte sur le jour de récolte, même si la vente est ultérieure. */
export async function avertissementsDarFruit(db: Db, userId: string, cible: RefCible, parcelleId: string | null, date: Date) {
  return (await chargerAvertissementsDarFruits(db, userId, [{ id: 0, ...cible, parcelleId, date }])).get(0) ?? []
}
