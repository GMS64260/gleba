import { FAMILLES_PROFIL_RATION, especeBaseConnue } from './espece-base'
import { estLotApicole } from './produits-ruche'

/**
 * Vrai si une ration de ce profil peut nourrir ces animaux : le rucher était
 * proposé pour une ration de chèvres (revue du 2026-12-27). Un profil personnel
 * dont l'espèce n'est pas reconnue n'est pas écarté, sauf s'il est apicole.
 */
export function convientAuProfilRation(sujet: { especeAnimale?: { id?: string | null; nom?: string | null } | null }, profil: string): boolean {
  if (estLotApicole(sujet)) return false
  const base = especeBaseConnue(sujet.especeAnimale?.id)
  if (!base) return true
  return (FAMILLES_PROFIL_RATION[profil] ?? []).includes(base)
}
