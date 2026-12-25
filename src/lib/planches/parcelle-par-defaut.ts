/**
 * Parcelle proposée d'office à une nouvelle planche, sans ambiguïté seulement :
 * la seule parcelle du compte, sinon la seule parcelle de maraîchage. Même
 * règle que les arbres (`parcelleParDefautArbre`) ; plusieurs candidates : on
 * ne devine pas. Une planche sans parcelle disparaît du plan filtré et des
 * conseils d'arrosage de la parcelle.
 */
import { resoudreCouches } from "@/components/parcelles/parcelle-constants"

export function parcelleParDefautPlanche(
  parcelles: { id: string; usage: string | null; couches?: string[] | null }[],
): string | null {
  if (parcelles.length === 1) return parcelles[0].id
  const potagers = parcelles.filter((p) => resoudreCouches({ usage: p.usage, couches: p.couches ?? [] }).includes("MARAICHAGE"))
  return potagers.length === 1 ? potagers[0].id : null
}
