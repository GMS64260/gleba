/**
 * Statut d'une opération d'entretien verger, source unique pour tous les
 * consommateurs (onglet Calendrier, onglet Opérations, tâches de la semaine,
 * briefing quotidien de l'assistant).
 *
 * Né du constat de production du 2026-08-03 : chaque écran recalculait « en
 * retard » avec sa propre règle (`datePrevue < today`), ce qui étiquetait « 48
 * jours de retard » une taille en vert dont la fenêtre juin-juillet était
 * simplement refermée. Une fenêtre fermée n'est pas un retard : c'est un
 * rendez-vous manqué pour la saison, qui reviendra l'an prochain.
 *
 * Règle : un retard n'existe que face à une échéance FERME (`dateLimite` null,
 * c'est-à-dire une saisie manuelle où l'utilisateur a choisi une date). Une
 * opération générée porte une fenêtre ; elle est à faire pendant, dépassée
 * après, jamais « en retard ». Repoussée par la personne après sa fenêtre,
 * elle perd sa fin de fenêtre : le jour choisi devient son échéance.
 */

import { jourCivilStocke, jourLocalISO } from "@/lib/jour-civil"

export type StatutOperationArbre =
  | "faite"
  | "soldee"
  /** Proposé par le référentiel, pas encore décidé et encore faisable : ni retard, ni travail prévu. */
  | "a_confirmer"
  | "a_faire"
  | "a_venir"
  | "en_retard"
  | "fenetre_depassee"

export interface OperationArbreStatutInput {
  fait: boolean
  datePrevue: Date | string | null
  fenetreDebut?: Date | string | null
  dateLimite?: Date | string | null
  abandonneeLe?: Date | string | null
  aConfirmer?: boolean | null
}

/** Minuit local : une opération conseillée aujourd'hui n'est ni en retard ni à venir. */
export function debutDeJour(reference: Date = new Date()): Date {
  const jour = new Date(reference)
  jour.setHours(0, 0, 0, 0)
  return jour
}

function versDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function statutOperationArbre(
  operation: OperationArbreStatutInput,
  aujourdhui: Date = debutDeJour()
): StatutOperationArbre {
  if (operation.fait) return "faite"
  if (versDate(operation.abandonneeLe)) return "soldee"

  // Comparaison en JOURS CIVILS, pas en instants. Une date prévue saisie à la
  // main est stockée à minuit UTC, une date générée à minuit local : comparée
  // au minuit local du jour, la première (01:00 à Paris) passait pour « à
  // venir » le jour même (équipe debug, D62). `jourCivilStocke` lit le bon
  // jour pour les deux formes.
  const jour = jourLocalISO(aujourdhui)
  const limite = versDate(operation.dateLimite)
  const jourLimite = limite ? jourCivilStocke(limite) : null
  if (jourLimite && jourLimite < jour) return "fenetre_depassee"
  if (operation.aConfirmer) return "a_confirmer"

  const prevue = versDate(operation.datePrevue)
  const jourPrevu = prevue ? jourCivilStocke(prevue) : null
  if (jourPrevu && jourPrevu > jour) return "a_venir"

  // Fenêtre encore ouverte : faisable, quel que soit l'âge de la date conseillée.
  if (jourLimite) return "a_faire"

  // Échéance ferme dépassée : c'est un vrai retard, à remonter tel quel. Un
  // rappel volontairement antidaté par l'utilisateur est un signal, pas du bruit.
  if (jourPrevu && jourPrevu < jour) return "en_retard"

  return "a_faire"
}

/** Date prévue encore à venir, hors fenêtre de saison déjà ouverte : la noter faite se confirme. */
export function prevuePlusTard(operation: OperationArbreStatutInput, aujourdhui: Date = debutDeJour()): boolean {
  if (statutOperationArbre(operation, aujourdhui) !== "a_venir") return false
  const debut = versDate(operation.fenetreDebut)
  const jourDebut = debut ? jourCivilStocke(debut) : null
  return !(jourDebut && jourDebut <= jourLocalISO(aujourdhui))
}

/** Jour choisi après la fin de la fenêtre : il devient l'échéance, sinon le travail serait « hors saison » le jour même où il est prévu. */
export function reporteApresLaFenetre(datePrevue: Date | string | null | undefined, dateLimite: Date | string | null | undefined): boolean {
  const [prevu, limite] = [versDate(datePrevue), versDate(dateLimite)].map((d) => (d ? jourCivilStocke(d) : null))
  return !!prevu && !!limite && prevu > limite
}

/** Les statuts qui demandent une action aujourd'hui. */
export function estActionnable(statut: StatutOperationArbre): boolean {
  return statut === "a_faire" || statut === "en_retard"
}

/**
 * Libellé court d'une opération : le générateur stocke
 * `"Taille en vert — Pincement des pousses vigoureuses"`. Le libellé seul est
 * la clé de regroupement naturelle (79 arbres, une ligne), le reste est le
 * détail agronomique.
 */
export function libelleCourtOperation(description: string | null): string {
  if (!description) return "Opération"
  const [libelle] = description.split(" — ")
  return libelle.trim() || description.trim()
}

const MOIS_COURTS = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
]

/**
 * « juin-juillet », « septembre » : la fenêtre telle qu'un arboriculteur la
 * nomme, plutôt qu'un couple de dates que personne ne lit.
 */
export function libelleFenetre(
  debut: Date | string | null | undefined,
  fin: Date | string | null | undefined
): string | null {
  const d = versDate(debut)
  const f = versDate(fin)
  if (!d || !f) return null
  const moisDebut = MOIS_COURTS[d.getMonth()]
  const moisFin = MOIS_COURTS[f.getMonth()]
  return moisDebut === moisFin ? moisDebut : `${moisDebut}-${moisFin}`
}
