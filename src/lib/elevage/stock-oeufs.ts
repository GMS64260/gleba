export type StatutLotOeufs = "commercialisable" | "a_consumer" | "perime"

const ajouterJours = (date: Date, jours: number) => {
  const result = new Date(date)
  result.setUTCDate(result.getUTCDate() + jours)
  return result
}

export function datesLotOeufs(datePonte: Date): {
  limiteVente: Date
  dcr: Date
} {
  return {
    limiteVente: ajouterJours(datePonte, 21),
    dcr: ajouterJours(datePonte, 28),
  }
}

export function statutLotOeufs(
  datePonte: Date,
  maintenant = new Date(),
): StatutLotOeufs {
  const { limiteVente, dcr } = datesLotOeufs(datePonte)
  if (maintenant.getTime() > dcr.getTime()) return "perime"
  if (maintenant.getTime() > limiteVente.getTime()) return "a_consumer"
  return "commercialisable"
}

export function stockRestantLotOeufs(input: {
  quantite: number
  casses?: number | null
  sales?: number | null
  sorties?: readonly { quantite: number }[]
}): number {
  const sorties = input.sorties?.reduce((sum, item) => sum + item.quantite, 0) ?? 0
  return Math.max(0, input.quantite - (input.casses ?? 0) - (input.sales ?? 0) - sorties)
}

/** Bilan de tous les lots à date, y compris ceux déjà épuisés. Les retours
 * sont des mouvements négatifs ; un ancien surdébit reste signalé au lieu
 * d'être masqué par le plancher à zéro du stock physique. */
export function bilanPontesOeufs(pontes: readonly {
  quantite: number
  casses?: number | null
  sales?: number | null
  mouvementsStock: readonly { type: string; quantite: number }[]
}[]) {
  const bilan = { pondus: 0, casses: 0, sales: 0, sorties: 0, ventes: 0, autresSorties: 0, retours: 0, ecartPlancher: 0, stockPhysique: 0 }
  for (const ponte of pontes) {
    bilan.pondus += ponte.quantite
    bilan.casses += ponte.casses ?? 0
    bilan.sales += ponte.sales ?? 0
    for (const mouvement of ponte.mouvementsStock) {
      bilan.sorties += mouvement.quantite
      if (mouvement.quantite < 0) bilan.retours -= mouvement.quantite
      else if (mouvement.type === 'vente') bilan.ventes += mouvement.quantite
      else bilan.autresSorties += mouvement.quantite
    }
    bilan.stockPhysique += stockRestantLotOeufs({ ...ponte, sorties: ponte.mouvementsStock })
  }
  bilan.ecartPlancher = bilan.stockPhysique - (bilan.pondus - bilan.casses - bilan.sales - bilan.sorties)
  return bilan
}

export type BilanPontesOeufs = ReturnType<typeof bilanPontesOeufs>

/** Champs d'une collecte qui pèsent sur son stock ou sa traçabilité. */
export interface EtatCollecteOeufs {
  quantite: number
  casses?: number | null
  sales?: number | null
  date: Date
  lotId: number | null
  animalId: number | null
}

/**
 * Peut-on corriger une collecte dont des œufs sont déjà sortis (vente, don,
 * autoconsommation…) ? Oui tant que la correction ne contredit pas ces sorties :
 * les notes et le calibre se changent librement, la quantité nette ne descend
 * pas sous le total sorti, le jour ne passe pas après la première sortie, et le
 * lot (traçabilité des œufs déjà partis) ne change pas.
 *
 * Avant, toute modification était refusée dès la première sortie, avec un
 * message qui demandait de « supprimer les mouvements » alors que ceux d'une
 * vente ne se suppriment pas : une faute de frappe (300 pour 30) ne se
 * corrigeait plus qu'en annulant chaque vente.
 *
 * Rend le motif du refus, ou `null` si la correction est admise.
 */
export function refusModificationCollecteEntamee(
  avant: EtatCollecteOeufs,
  apres: EtatCollecteOeufs,
  sorties: readonly { quantite: number; date: Date; type?: string | null }[],
  finJourSortie: (date: Date) => Date = (date) => date,
): string | null {
  if (sorties.length === 0) return null
  const sortis = sorties.reduce((total, sortie) => total + sortie.quantite, 0)
  const net = apres.quantite - (apres.casses ?? 0) - (apres.sales ?? 0)
  if (net < sortis) {
    return `${sortis} œuf${sortis > 1 ? 's' : ''} de cette collecte ${sortis > 1 ? 'sont déjà sortis' : 'est déjà sorti'} du stock (ventes, dons, autoconsommation) : la quantité nette ne peut pas descendre sous ${sortis}. Annulez d'abord les ventes concernées dans Élevage > Ventes.`
  }
  if (apres.date.getTime() !== avant.date.getTime()) {
    const premiere = sorties.reduce((min, sortie) => (sortie.date < min ? sortie.date : min), sorties[0].date)
    if (apres.date.getTime() > finJourSortie(premiere).getTime()) {
      return 'Des œufs de cette collecte sont sortis du stock avant cette date : la collecte ne peut pas être postérieure à sa première sortie.'
    }
  }
  // Ponte ramenée en arrière : une vente déjà notée peut se retrouver après la limite de vente de ces œufs
  // (21 jours), alors que la saisie directe de cette vente serait refusée (fiche du 2026-12-31). Même
  // contrôle que la vente (`statutLotOeufs`). Les œufs revenus d'un bon rendu (mouvements négatifs) se
  // déduisent, mais un retour n'est pas relié à sa vente : il compte d'abord pour les ventes restées dans
  // la limite, et ne lève le refus que pour ce qui les dépasse (le retour entier d'une vente en règle ne
  // couvrait pas une autre vente hors limite ; contre-relecture du 2027-01-01). Don, autoconsommation et
  // perte ne sont pas concernés.
  if (apres.date.getTime() < avant.date.getTime()) {
    const ventes = sorties.filter((s) => s.type === 'vente' && s.quantite > 0)
    const horsLimite = ventes.filter((s) => statutLotOeufs(apres.date, s.date) !== 'commercialisable')
    const vendus = (liste: typeof ventes) => liste.reduce((total, s) => total + s.quantite, 0)
    const revenus = Math.max(0, -sorties.reduce((total, s) => total + Math.min(0, s.quantite), 0) - (vendus(ventes) - vendus(horsLimite)))
    if (vendus(horsLimite) > revenus) {
      const vente = horsLimite.reduce((max, s) => (s.date > max.date ? s : max), horsLimite[0])
      const jour = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/')
      return `Des œufs de cette collecte ont été vendus le ${jour(vente.date)} : pondus le ${jour(apres.date)}, ils ne se vendraient que jusqu'au ${jour(datesLotOeufs(apres.date).limiteVente)}. Corrigez d'abord cette vente (Élevage > Ventes, ou le bon de livraison qui a sorti ces œufs), ou gardez une date de ponte qui la permet.`
    }
  }
  if (apres.lotId !== avant.lotId || apres.animalId !== avant.animalId) {
    return "Des œufs de cette collecte sont déjà sortis du stock : son lot ne peut plus changer (traçabilité). Annulez d'abord les ventes concernées."
  }
  return null
}

/**
 * Lot proposé d'office à l'ouverture d'une sortie de stock : le premier encore consommable, dans l'ordre reçu
 * (date limite la plus proche d'abord). La fenêtre présélectionnait la ponte la plus ancienne, donc celle
 * dont la date de consommation recommandée était dépassée, avec « Autoconsommation » (fiche du 2026-12-31).
 * Aucun lot consommable : rien n'est présélectionné, le choix reste à faire.
 */
export function lotDeSortieParDefaut<L extends { statut: string }>(lots: readonly L[]): L | null {
  return lots.find((lot) => lot.statut === "commercialisable" || lot.statut === "a_consumer") ?? null
}

/**
 * Une sortie qui fait consommer des œufs (autoconsommation, don) d'une ponte hors date se confirme ; casse,
 * destruction et ajustement restent libres. « Hors date » se juge au jour de la sortie saisie, pas au jour de
 * la saisie : des œufs mangés le 5 et notés le 1er du mois suivant n'étaient pas hors date (contre-relecture
 * du 2027-01-01). Même règle que le statut du lot (`statutLotOeufs`), lue au jour saisi comme pour une vente
 * datée de ce jour : le jour de la date limite lui-même n'est pas « hors date ».
 */
export function sortieHorsDateAConfirmer(
  lot: { statut: string; datePonte?: string | Date } | null | undefined,
  type: string,
  jourSortie?: string | null,
  aujourdhui?: string,
): boolean {
  if (!lot || (type !== "autoconsommation" && type !== "don")) return false
  const ponte = lot.datePonte != null ? new Date(lot.datePonte) : null
  if (ponte && !Number.isNaN(ponte.getTime()) && jourSortie && aujourdhui && /^\d{4}-\d{2}-\d{2}$/.test(jourSortie) && jourSortie < aujourdhui) {
    return statutLotOeufs(ponte, new Date(`${jourSortie}T00:00:00.000Z`)) === "perime"
  }
  return lot.statut === "perime"
}

