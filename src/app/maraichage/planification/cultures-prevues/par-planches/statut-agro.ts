import { jourAffiche } from "@/lib/jour-civil"

/**
 * Statut agronomique d'une ligne de « Cultures prévues par planche ».
 *
 * Bug cmp8sb0at (Marc 2026-05-16) — Le statut OK vert indiquait "ligne créée"
 * pas "plan agronomique valide". On évalue des conflits réels :
 *  - empty : aucune date semis/plantation/récolte (kiwi sans planning)
 *  - overlap : la planche est prise par une autre culture, de cette saison ou d'une autre
 *    (calculé par le serveur sur les dates réelles, `chargerChevauchementsSaison`)
 *  - todo : culture planifiée, pas encore créée
 *  - ok : sinon
 */
export type StatutAgro = "empty" | "overlap" | "ok" | "todo"

/** Libellé du statut, le même à l'écran et dans l'export CSV (D363). */
export const LIBELLE_STATUT_AGRO: Record<StatutAgro, string> = {
  overlap: "Chevauchement",
  empty: "Dates vides",
  todo: "À créer",
  ok: "OK",
}

/** Culture qui occupe la planche en même temps, telle que l'API la nomme. */
export interface CultureGenante {
  especeId: string | null
  especeNom?: string | null
  saison: number | null
  du: string
  /** Nulle : vivace en place. */
  au: string | null
}

export interface CultureAStatuer {
  semaineSemis: number | null
  semainePlantation: number | null
  semaineRecolte: number | null
  existante: boolean
  chevauche?: readonly CultureGenante[]
}

export function statutAgro(c: CultureAStatuer): StatutAgro {
  if (c.chevauche?.length) return "overlap"
  if (c.existante && c.semaineSemis == null && c.semainePlantation == null && c.semaineRecolte == null) return "empty"
  return c.existante ? "ok" : "todo"
}

/** « Ail (saison 2026) » : la saison se dit quand la ligne n'est pas dans le tableau affiché. */
export function nommerGenantes(genantes: readonly CultureGenante[], annee: number): string {
  return [...new Set(genantes.map((g) => `${g.especeNom ?? g.especeId ?? "culture sans espèce"}${g.saison === annee ? "" : g.saison ? ` (saison ${g.saison})` : " (sans saison)"}`))].join(", ")
}

export function detaillerGenantes(genantes: readonly CultureGenante[], annee: number): string {
  return `Planche prise en même temps par : ${genantes.map((g) => `${nommerGenantes([g], annee)}, ${g.au ? `du ${jourAffiche(g.du)} au ${jourAffiche(g.au)}` : `en place depuis le ${jourAffiche(g.du)}`}`).join(" ; ")}`
}
