/**
 * « Noter un travail » ou « Noter une récolte » depuis la carte d'un lot
 * d'arbres : l'onglet s'ouvre sur son formulaire, le lot déjà choisi.
 *
 * Paramètre d'ouverture `?noter=lot-3`, lu une fois puis retiré de l'URL : il
 * porte l'identifiant du lot, jamais son nom, et ne rouvre pas le formulaire au
 * rechargement (même usage que `lien-operations-arbre.ts`).
 */
import { lireValeurCible, valeurCible } from './cible'

const PARAM_NOTER = 'noter'

/** Requête de l'onglet demandé ; le reste (année) est gardé, le sous-onglet quitté ne l'est pas. */
export function requeteNoterSurLot(search: string, onglet: 'operations' | 'productions', lotId: number): URLSearchParams {
  const params = new URLSearchParams(search)
  // Sous-onglet nommé : sans lui, Productions rouvre le dernier consulté (Bois),
  // et le formulaire demandé ne s'affichait pas.
  if (onglet === 'productions') params.set('sub', 'recoltes')
  else params.delete('sub')
  params.set('tab', onglet)
  params.set(PARAM_NOTER, valeurCible({ arbreId: null, lotArbresId: lotId }))
  return params
}

/** `valeur` : la cible à présélectionner ; `requete` : la requête sans ce paramètre, `null` si rien n'est à nettoyer. */
export function lireNoterOuverture(search: string): { valeur: string | null; requete: URLSearchParams | null } {
  const params = new URLSearchParams(search)
  const brut = params.get(PARAM_NOTER)
  if (brut === null) return { valeur: null, requete: null }
  params.delete(PARAM_NOTER)
  return { valeur: lireValeurCible(brut)?.lotArbresId != null ? brut : null, requete: params }
}
