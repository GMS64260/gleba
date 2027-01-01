/**
 * Espèce et variété d'une récolte de fruits : celles notées à la pesée
 * (`especeSnapshot`, `varieteSnapshot`), à défaut celles de l'arbre ou du lot.
 *
 * L'étiquette de caisse et la ligne de facture lisaient la fiche de l'arbre :
 * une variété corrigée, un arbre surgreffé, et six kilos de Golden devenaient
 * des Gala (revue du 2026-12-31). Un lot d'avant ce suivi n'a rien de noté : il
 * se lit encore sur l'arbre. Module pur.
 */
import { normalizeReferentielKey } from '@/lib/normalize'

export interface IdentiteFruit { espece: string | null; variete: string | null }

export function identiteFruit(
  recolte: { especeSnapshot?: string | null; varieteSnapshot?: string | null },
  cible: { espece?: string | null; variete?: string | null },
): IdentiteFruit {
  // Une variété notée sans espèce (arbre sans espèce à la pesée) est figée aussi.
  if (recolte.especeSnapshot || recolte.varieteSnapshot) return { espece: recolte.especeSnapshot ?? null, variete: recolte.varieteSnapshot ?? null }
  return { espece: cible.espece ?? null, variete: cible.variete ?? null }
}

/** L'arbre dit-il aujourd'hui autre chose que l'étiquette ? `null` si rien n'est noté ou si tout concorde. */
export function ecartIdentiteFruit(
  recolte: { especeSnapshot?: string | null; varieteSnapshot?: string | null },
  cible: { espece?: string | null; variete?: string | null },
): { etiquette: IdentiteFruit; arbre: IdentiteFruit } | null {
  if (!recolte.especeSnapshot && !recolte.varieteSnapshot) return null
  const etiquette = identiteFruit(recolte, cible), arbre = { espece: cible.espece ?? null, variete: cible.variete ?? null }
  // Casse, accents et espaces ne font pas un écart : « Pecher » et « Pêcher » sont le même fruit.
  const pareil = (a: string | null, b: string | null) => normalizeReferentielKey(a ?? '') === normalizeReferentielKey(b ?? '')
  return pareil(etiquette.espece, arbre.espece) && pareil(etiquette.variete, arbre.variete) ? null : { etiquette, arbre }
}
