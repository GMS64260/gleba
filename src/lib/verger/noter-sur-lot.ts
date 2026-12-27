/**
 * « Noter un travail » ou « Noter une récolte » depuis la carte d'un lot
 * d'arbres : l'onglet s'ouvre sur son formulaire, le lot déjà choisi.
 *
 * Paramètre d'ouverture `?noter=lot-3`, lu une fois puis retiré de l'URL : il
 * porte l'identifiant du lot, jamais son nom, et ne rouvre pas le formulaire au
 * rechargement (même usage que `lien-operations-arbre.ts`).
 */
import { lireValeurCible, valeurCible } from './cible'
import type { SaisieOperation } from './saisie-operation'

const PARAM_NOTER = 'noter'
const PARAM_PREVU = 'prevu'

/** Traitement à planifier sur un lot, repris de Santé & Phyto (`planifier-traitement.ts`). */
const CHAMPS_PREVUS = ['datePrevue', 'type', 'description', 'produit', 'natureProduit', 'dar', 'quantite', 'unite', 'notes', 'effectifConcerne'] as const
export type OperationPrevue = Partial<Record<(typeof CHAMPS_PREVUS)[number], string>>

/** Traitement à porter au registre, repris d'Opérations. `operationPrevueId` : la tâche que l'enregistrement remplace. */
const CHAMPS_REGISTRE = [
  'date', 'type', 'effectifConcerne', 'diagnostic', 'traitement', 'methodeTraitement', 'produit', 'numAMM', 'doseAppliquee', 'uniteDose', 'dar',
  'surfaceTraiteeHa', 'volumeBouillieLHa', 'volumeBouillieLTotal', 'zntDistanceM', 'certiphytoNum', 'operateurNom', 'notes', 'operationPrevueId',
] as const
export type TraitementRegistre = Partial<Record<(typeof CHAMPS_REGISTRE)[number], string>>

/** Requête de l'onglet demandé ; le reste (année) est gardé, le sous-onglet quitté ne l'est pas. */
export function requeteNoterSurLot(search: string, onglet: 'operations' | 'productions' | 'sante', lotId: number, rempli?: OperationPrevue | TraitementRegistre): URLSearchParams {
  const params = new URLSearchParams(search)
  // Sous-onglet nommé : sans lui, Productions rouvre le dernier consulté (Bois),
  // et le formulaire demandé ne s'affichait pas.
  if (onglet === 'productions') params.set('sub', 'recoltes')
  else params.delete('sub')
  params.set('tab', onglet)
  params.set(PARAM_NOTER, valeurCible({ arbreId: null, lotArbresId: lotId }))
  if (rempli) params.set(PARAM_PREVU, new URLSearchParams(Object.entries(rempli).filter(([, v]) => v)).toString())
  return params
}

export interface OuvertureNoter {
  /** Cible à présélectionner. */
  valeur: string | null
  /** Requête sans ces paramètres, `null` si rien n'est à nettoyer. */
  requete: URLSearchParams | null
  /** Opération à planifier, déjà remplie. */
  prevu?: Partial<SaisieOperation>
  /** Traitement à porter au registre, déjà rempli. */
  traitement?: TraitementRegistre
}

export function lireNoterOuverture(search: string): OuvertureNoter {
  const params = new URLSearchParams(search)
  const brut = params.get(PARAM_NOTER)
  if (brut === null) return { valeur: null, requete: null }
  const lus = new URLSearchParams(params.get(PARAM_PREVU) ?? '')
  const connus = (champs: readonly string[]) => Object.fromEntries(champs.flatMap((c) => (lus.get(c) ? [[c, lus.get(c)!]] : [])))
  const prevu: OperationPrevue = connus(CHAMPS_PREVUS), traitement: TraitementRegistre = connus(CHAMPS_REGISTRE)
  params.delete(PARAM_NOTER)
  params.delete(PARAM_PREVU)
  return {
    valeur: lireValeurCible(brut)?.lotArbresId != null ? brut : null, requete: params,
    ...(prevu.datePrevue ? { prevu: { mode: 'prevue' as const, ...prevu } } : {}),
    ...(traitement.date ? { traitement } : {}),
  }
}
