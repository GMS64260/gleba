/**
 * Assemblage PUR du résumé quotidien « Quoi faire ce matin ? ».
 * La partie base de données vit dans `queries.ts` ; ici tout est testable
 * sans Prisma ni réseau.
 */

import { dateLocaleIso } from "./detect"
import type {
  AlerteMeteoNotification,
  AlerteUrgente,
  ResumeQuotidien,
  StockBas,
  TacheItpSemaine,
  TacheJour,
  TypeTache,
} from "./types"

/** Trie les tâches par date puis par type, et les alertes par date. */
export function construireResume(
  taches: TacheJour[],
  alertes: AlerteMeteoNotification[],
  options: { date?: string; tachesItpSemaine?: TacheItpSemaine[]; stocksBas?: StockBas[] } = {}
): ResumeQuotidien {
  const stocksBas = options.stocksBas?.length
    ? [...options.stocksBas].sort((a, b) => a.ratio - b.ratio)
    : undefined
  return {
    date: options.date ?? dateLocaleIso(),
    taches: [...taches].sort(
      (a, b) =>
        new Date(a.date).getTime() - new Date(b.date).getTime() ||
        ordreTypeTache(a.type) - ordreTypeTache(b.type)
    ),
    alertesMeteo: [...alertes].sort((a, b) => a.date.localeCompare(b.date)),
    tachesItpSemaine: options.tachesItpSemaine,
    stocksBas,
  }
}

const ORDRE_TYPES: Record<TypeTache, number> = {
  semis: 0,
  plantation: 1,
  recolte: 2,
  irrigation: 3,
}

function ordreTypeTache(type: TypeTache): number {
  return ORDRE_TYPES[type] ?? 99
}

export function labelTypeTache(type: TypeTache): string {
  switch (type) {
    case "semis":
      return "Semis"
    case "plantation":
      return "Plantations"
    case "recolte":
      return "Récoltes"
    case "irrigation":
      return "Irrigations"
  }
}

/** Libellé court d'une alerte pour l'objet de l'email (« gel attendu »). */
export function labelAlerteMeteoCourt(type: AlerteMeteoNotification["type"]): string {
  switch (type) {
    case "gel":
      return "gel attendu"
    case "orage":
      return "orage"
    case "canicule":
      return "canicule"
    case "vent":
      return "vent fort"
    case "pluie":
      return "pluie abondante"
  }
}

/** Regroupe les tâches par type pour le rendu en sections. */
export function grouperTachesParType(taches: TacheJour[]): Map<TypeTache, TacheJour[]> {
  const groupes = new Map<TypeTache, TacheJour[]>()
  for (const tache of taches) {
    const liste = groupes.get(tache.type) ?? []
    liste.push(tache)
    groupes.set(tache.type, liste)
  }
  return groupes
}

/** Nombre de tâches restant à faire (pour le pied du résumé). */
export function nombreTachesAFaire(taches: TacheJour[]): number {
  return taches.filter((t) => !t.fait).length
}

/**
 * Plusieurs alertes du même passage, annoncées en une seule : le texte de la
 * notification push et le titre du courriel groupé.
 */
export function regrouperAlertesUrgentes(alertes: AlerteUrgente[]): AlerteUrgente {
  const [premiere, deuxieme] = alertes
  const autres = alertes.length - 2
  const stocks = alertes.every((a) => a.type === "stock-bas")
  return {
    // Le type choisit l'écran ouvert : les stocks s'il n'y a que des stocks.
    type: stocks ? "stock-bas" : alertes.find((a) => a.type !== "stock-bas")!.type,
    titre: `${alertes.length} ${stocks ? "stocks critiques" : "actions à faire"}`,
    message: `${premiere.message} ${deuxieme.message}${autres > 0 ? ` Et ${autres} autre${autres > 1 ? "s" : ""}.` : ""}`,
    key: `groupe:${premiere.key}`,
  }
}
