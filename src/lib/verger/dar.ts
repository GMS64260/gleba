import type { Prisma } from '@prisma/client'
import { addDays, format, startOfDay, subDays } from 'date-fns'
import { avecBlocages, type OptionsBlocage } from '@/lib/blocage/blocage.server'
import { cibleDe, SELECT_LOT_CIBLE, type RefCible } from './cible'
import { fichesPresentes, selectFichesIssues } from './issus-du-lot'
import { arbreSupprimeDansNotes, PREFIXE_ARBRE_SUPPRIME } from './preserver-traces-phyto'
import {
  agregerVerdictsDar, darIntervention, HORIZON_DAR_INCONNU_JOURS, natureInterventionDar, natureObservationDar, natureOperationDar, resoudreDar, verdictDar, VERDICT_DAR_LOT_RIEN,
  type CalendrierDar, type DarResolu, type VerdictDar, type VerdictDarLot,
} from '@/lib/phyto/delai-avant-recolte'

type Db = Pick<Prisma.TransactionClient, 'observationSante' | 'intervention' | 'operationArbre' | 'blocageLot'>
/** Récolte jugée : prise sur un arbre ou sur un lot d'arbres. */
type Lot = { id: number; arbreId: number | null; lotArbresId: number | null; parcelleId: string | null; date: Date }

/** Un traitement réalisé et ce qu'il oppose à la récolte jugée. */
export interface TraitementJuge {
  source: 'operation' | 'intervention' | 'observation'
  date: Date
  produit: string | null
  dar: DarResolu
  nature: 'amm' | 'sans_amm' | 'sans_produit'
  /** Arbres du lot traités ce jour-là ; `null` : tout le lot, un arbre ou la parcelle. */
  effectifConcerne: number | null
  verdict: VerdictDar
  /** Reçu dans son lot, avant de passer en fiche. */
  dansSonLot?: boolean
  /** Noté sur un autre arbre ou un autre lot, mais appliqué sur cette parcelle : rien ne dit si celui-ci l'a reçu. */
  voisin?: { nom: string | null; surfaceHa: number | null }
  /** Geste écrit en toutes lettres, sans méthode ni produit : « Pulvérisation de soufre » passait pour une taille. */
  gesteAPreciser?: string
}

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
export async function chargerVerdictsDarFruits(db: Db, userId: string, lots: Lot[], options: OptionsBlocage = {}) {
  const juges = await jugerTraitementsFruits(db, userId, lots)
  const verdicts = new Map<number, VerdictDarLot>([...juges].map(([id, traitements]) => [id, agregerVerdictsDar(traitements.map((t) => t.verdict))]))
  return avecBlocages(db, userId, 'fruit', verdicts, options)
}

const SELECT_INTERVENTION_JUGEE = { date: true, dar: true, darIndicatif: true, produitPhyto: true, geste: true, natureProduit: true, numAMM: true, produitPhytoRef: { select: { id: true, darJours: true, nomCommercial: true, classification: true } } } as const satisfies Prisma.InterventionSelect
type InterventionJugee = Prisma.InterventionGetPayload<{ select: typeof SELECT_INTERVENTION_JUGEE }>
const lireIntervention = (i: InterventionJugee) => ({
  source: 'intervention' as const, effectifConcerne: null, date: i.date, dar: darIntervention(i),
  produit: i.produitPhytoRef?.nomCommercial ?? i.produitPhyto, nature: natureInterventionDar(i),
})
const juger = (t: Pick<TraitementJuge, 'date' | 'dar' | 'produit' | 'nature'>, le: Date) =>
  verdictDar({ jourTraitement: startOfDay(t.date).getTime(), jourRecolte: startOfDay(le).getTime(), dar: t.dar, produit: t.produit, nature: t.nature }, calendrier)

/**
 * Traitements faits dont personne n'a noté le lieu : ni arbre, ni lot, ni
 * planche, ni parcelle. Aucune récolte ne peut leur être opposée ; avant de
 * cueillir, ils se montrent. Ceux d'une fiche supprimée visaient un arbre qui
 * n'est plus là.
 */
export async function jugerTraitementsSansLieu(db: Pick<Db, 'intervention'>, userId: string, le: Date) {
  const lus = await db.intervention.findMany({
    where: {
      userId, fait: true, type: 'traitement_phyto', arbreId: null, cultureId: null, plancheId: null, parcelleId: null,
      date: { lt: addDays(startOfDay(le), 1) },
      OR: [{ dar: { gt: 0 } }, { dar: null, produitPhytoRef: { darJours: { gt: 0 } } }, { date: { gte: subDays(startOfDay(le), HORIZON_DAR_INCONNU_JOURS + 1) } }],
      // Une note vide n'est ni « commence par » ni « ne commence pas par » en SQL : la nommer.
      AND: [{ OR: [{ notes: null }, { NOT: { notes: { startsWith: PREFIXE_ARBRE_SUPPRIME } } }] }],
    },
    select: { ...SELECT_INTERVENTION_JUGEE, localisationRegistre: true },
    orderBy: [{ date: 'desc' }, { id: 'desc' }],
  })
  return lus.map((i) => { const t = lireIntervention(i); return { ...t, verdict: juger(t, le), localisation: i.localisationRegistre } })
}

/**
 * Les mêmes traitements un par un : la vente n'en garde que le verdict, la
 * cueillette montre lesquels attendent. `voisins` y ajoute, sans verdict propre,
 * ceux notés ailleurs mais appliqués sur la même parcelle.
 */
export async function jugerTraitementsFruits(db: Omit<Db, 'blocageLot'>, userId: string, lots: Lot[], { voisins = false }: { voisins?: boolean } = {}) {
  const resultat = new Map<number, TraitementJuge[]>()
  if (!lots.length) return resultat
  const arbres = [...new Set(lots.flatMap(l => l.arbreId != null ? [l.arbreId] : []))]
  const lotsArbres = [...new Set(lots.flatMap(l => l.lotArbresId != null ? [l.lotArbresId] : []))]
  // Un arbre passé en fiche garde les traitements que son lot avait déjà reçus.
  const surCible = { OR: [{ arbreId: { in: arbres } }, { lotArbresId: { in: lotsArbres } }, { lotArbres: { arbresIssus: { some: { id: { in: arbres } } } } }] }
  const lotArbres = { select: { ...selectFichesIssues(arbres).select, nom: true } }
  const parcelles = [...new Set(lots.flatMap(l => l.parcelleId ? [l.parcelleId] : []))]
  const localisation = { OR: [{ arbreId: { in: arbres } },
    { arbreId: null, cultureId: null, plancheId: null, parcelleId: { in: parcelles } }] }
  const dernierJour = startOfDay(new Date(lots.reduce((max, l) => Math.max(max, l.date.getTime()), 0)))
  const premierJour = startOfDay(new Date(lots.reduce((min, l) => Math.min(min, l.date.getTime()), Infinity)))
  const date = { lt: addDays(dernierJour, 1) }
  // Délai positif connu : sans borne basse, comme avant. Délai nul ou inconnu :
  // seulement sur l'horizon de rappel.
  const recents = { date: { gte: subDays(premierJour, HORIZON_DAR_INCONNU_JOURS + 1) } }
  const [observations, interventions, operations] = await Promise.all([
    db.observationSante.findMany({ where: { userId, date, OR: [{ dar: { gt: 0 } }, recents], AND: [voisins ? { OR: [surCible, { parcelleId: { in: parcelles } }] } : surCible] },
      select: { arbreId: true, arbre: { select: { nom: true } }, lotArbresId: true, lotArbres, effectifConcerne: true, parcelleId: true, surfaceTraiteeHa: true, date: true, dar: true, produit: true, numAMM: true, methodeTraitement: true, traitement: true } }),
    db.intervention.findMany({ where: { userId, fait: true, date, type: 'traitement_phyto',
      OR: [{ dar: { gt: 0 } }, { dar: null, produitPhytoRef: { darJours: { gt: 0 } } }, recents], AND: [localisation] },
      select: { ...SELECT_INTERVENTION_JUGEE, arbreId: true, parcelleId: true, surfaceTraiteeHa: true, notes: true } }),
    // Revues QA et adverse du tour 2 : les traitements réalisés saisis dans
    // Verger > Opérations (et par l'assistant) figuraient au registre phyto
    // mais pas ici ; une récolte du lendemain restait vendable sans un mot.
    // Une opération « à faire » (fait = false) n'est pas une application.
    db.operationArbre.findMany({ where: { userId, type: 'traitement', fait: true, date, OR: [{ dar: { gt: 0 } }, recents], AND: [surCible] },
      select: { arbreId: true, lotArbresId: true, lotArbres, effectifConcerne: true, date: true, dar: true, produit: true, natureProduit: true } }),
  ])
  type Traitement = Omit<TraitementJuge, 'verdict' | 'voisin' | 'dansSonLot'> & {
    arbreId: number | null; lotArbresId: number | null; issus?: Set<number>; parcelleId: string | null
    nom: string | null; surfaceHa: number | null
    /** Trace d'une fiche supprimée : elle n'a jamais visé les autres arbres de la parcelle. */
    ficheSupprimee?: boolean
  }
  const traitements: Traitement[] = [
    ...observations.map(o => ({ source: 'observation' as const, effectifConcerne: o.effectifConcerne, arbreId: o.arbreId, lotArbresId: o.lotArbresId, issus: fichesPresentes(o.lotArbres, o.date), parcelleId: o.parcelleId, date: o.date, dar: resoudreDar(o.dar, null), produit: o.produit, nature: natureObservationDar(o),
      nom: o.arbre?.nom ?? o.lotArbres?.nom ?? null, surfaceHa: o.surfaceTraiteeHa,
      ...(!o.methodeTraitement && !o.produit?.trim() && !o.numAMM?.trim() && o.traitement?.trim() ? { gesteAPreciser: o.traitement.trim() } : {}) })),
    ...interventions.map(i => ({ ...lireIntervention(i), arbreId: i.arbreId, lotArbresId: null, parcelleId: i.parcelleId, nom: arbreSupprimeDansNotes(i.notes), surfaceHa: i.surfaceTraiteeHa,
      ficheSupprimee: !!i.notes?.startsWith(PREFIXE_ARBRE_SUPPRIME) })),
    ...operations.map(o => ({ source: 'operation' as const, effectifConcerne: o.effectifConcerne, arbreId: o.arbreId, lotArbresId: o.lotArbresId, issus: fichesPresentes(o.lotArbres, o.date), parcelleId: null, date: o.date, dar: resoudreDar(o.dar, null), produit: o.produit, nature: natureOperationDar(o), nom: null, surfaceHa: null })),
  ]
  // Un traitement vise l'arbre, le lot, ou toute la parcelle. Sans cible, il ne
  // compte que sur sa parcelle : deux arbres « absents » ne sont pas le même.
  const parLeLot = (t: Traitement, lot: Lot) => lot.arbreId != null && t.lotArbresId != null && !!t.issus?.has(lot.arbreId)
  const memeParcelle = (t: Traitement, lot: Lot) => lot.parcelleId != null && t.parcelleId === lot.parcelleId
  const concerne = (t: Traitement, lot: Lot) =>
    t.arbreId != null ? t.arbreId === lot.arbreId
      : t.lotArbresId != null ? t.lotArbresId === lot.lotArbresId || parLeLot(t, lot)
        // Supprimer une fiche interdisait la vente de tous les fruits de sa parcelle (revue du
        // 2026-12-28) : sa trace ne vise plus que les fruits dont l'arbre a disparu.
        : memeParcelle(t, lot) && (!t.ficheSupprimee || (lot.arbreId == null && lot.lotArbresId == null))
  for (const lot of lots) {
    resultat.set(lot.id, traitements.flatMap((t): TraitementJuge[] => {
      const direct = concerne(t, lot)
      if (!direct && !(voisins && memeParcelle(t, lot))) return []
      const { source, date, produit, dar, nature, effectifConcerne, gesteAPreciser } = t
      const recent = startOfDay(lot.date) < addDays(startOfDay(date), HORIZON_DAR_INCONNU_JOURS)
      return [{
        source, date, produit, dar, nature, effectifConcerne, verdict: juger(t, lot.date),
        ...(direct && parLeLot(t, lot) ? { dansSonLot: true } : {}),
        ...(direct ? {} : { voisin: { nom: t.nom, surfaceHa: t.surfaceHa } }),
        ...(gesteAPreciser && recent && date <= lot.date ? { gesteAPreciser } : {}),
      }]
    }))
  }
  return resultat
}

/**
 * Un produit transformé porte le verdict de ses fruits, relu à chaque appel :
 * un traitement noté après la fabrication compte aussi. Chaque message nomme
 * le lot de fruits en cause (fiche du 2026-12-27 : un lot bloqué redevenait
 * vendable une fois pressé).
 */
export async function chargerVerdictsDarTransformes(db: Db & Pick<Prisma.TransactionClient, 'mouvementStockCommercial'>, userId: string, ids: number[], { le }: Pick<OptionsBlocage, 'le'> = {}) {
  const resultat = new Map<number, VerdictDarLot>()
  if (!ids.length) return resultat
  const sources = await db.mouvementStockCommercial.findMany({
    where: { userId, transformationId: { in: ids }, fruitId: { not: null } },
    select: { transformationId: true, fruit: { select: { id: true, arbreId: true, lotArbresId: true, parcelleId: true, date: true, numLot: true, effectifConcerne: true, arbre: { select: { id: true, nom: true } }, lotArbres: { select: SELECT_LOT_CIBLE } } } },
    orderBy: { id: 'asc' },
  })
  const fruits = new Map(sources.flatMap(s => s.fruit ? [[s.fruit.id, s.fruit] as const] : []))
  // Un fruit bloqué ne retient le produit transformé que si le blocage suit ses dérivés.
  const verdicts = await chargerVerdictsDarFruits(db, userId, [...fruits.values()], { derives: true, le })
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
  return avecBlocages(db, userId, 'transforme', resultat, { le })
}

/** Les messages seuls, pour les surfaces de saisie. */
export async function chargerAvertissementsDarFruits(db: Db, userId: string, lots: Lot[], options: OptionsBlocage = {}) {
  const verdicts = await chargerVerdictsDarFruits(db, userId, lots, options)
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
