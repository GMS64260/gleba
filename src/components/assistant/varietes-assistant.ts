/**
 * Liste des variétés de l'assistant « Semer » : lecture complète, ordre et
 * recherche. Une espèce peut compter des centaines de variétés : une seule page
 * coupait la liste en pleine lettre B et cachait des variétés en stock.
 */

import { varieteCorrespondRecherche } from "@/lib/especes/recherche-varietes"
import type { VarieteData } from "./AssistantDialog"
import { trierVarietesParStock } from "./stock-assistant"

/** Toutes les variétés visibles de l'espèce, page par page. */
export async function chargerVarietesEspece(
  especeId: string,
  lire: (url: string) => Promise<Response> = (url) => fetch(url),
): Promise<VarieteData[]> {
  const toutes: VarieteData[] = []
  for (let page = 1, totalPages = 1; page <= totalPages; page++) {
    const res = await lire(`/api/varietes?especeId=${encodeURIComponent(especeId)}&pageSize=500&page=${page}`)
    if (!res.ok) throw new Error("Erreur lors du chargement des variétés")
    const json = await res.json()
    toutes.push(...(json.data ?? []))
    totalPages = json.totalPages ?? 1
  }
  return toutes
}

/** Stock en tête ; la variété déjà choisie passe devant pour rester en vue. */
export function ordonnerVarietesAssistant(varietes: VarieteData[], choisieId: string | null): VarieteData[] {
  return trierVarietesParStock(varietes).sort((a, b) => Number(b.id === choisieId) - Number(a.id === choisieId))
}

export function filtrerVarietesAssistant(
  varietes: VarieteData[],
  saisie: string,
  choisieId: string | null,
): VarieteData[] {
  return varietes.filter((v) => v.id === choisieId || varieteCorrespondRecherche(v.nom ?? v.id, saisie))
}
