/**
 * Mode d'obtention d'un arbre et situation de son porte-greffe : deux
 * questions distinctes. Un figuier bouturé est sur ses propres racines, son
 * porte-greffe n'est pas à compléter ; un sujet ancien peut rester inconnu.
 *
 * Une fiche d'avant le 2026-12-28 n'a ni l'un ni l'autre : elle est « à
 * renseigner », jamais supposée franche de pied.
 */
import { ErreurVerger } from './erreur'

export const MODES_OBTENTION = [
  { value: 'greffe', label: 'Greffe' },
  { value: 'bouture', label: 'Bouture' },
  { value: 'semis', label: 'Semis' },
  { value: 'marcotte', label: 'Marcotte ou rejet' },
  { value: 'inconnu', label: 'Inconnu' },
] as const
export type ModeObtention = (typeof MODES_OBTENTION)[number]['value']

/** Ce que la base garde quand aucun porte-greffe n'est nommé. */
export const SITUATIONS_SANS_PORTE_GREFFE = [
  { value: 'propres_racines', label: 'Sur ses propres racines' },
  { value: 'inconnu', label: 'Porte-greffe inconnu' },
] as const
export type SituationSansPorteGreffe = (typeof SITUATIONS_SANS_PORTE_GREFFE)[number]['value']
export type SituationPorteGreffe = SituationSansPorteGreffe | 'identifie' | 'a_renseigner'

export const LIBELLES_SITUATION: Record<SituationPorteGreffe, string> = {
  identifie: 'Identifié',
  propres_racines: 'Sur ses propres racines',
  inconnu: 'Inconnu',
  a_renseigner: 'À renseigner',
}

interface ArbreObtenu {
  porteGreffeId?: string | null
  portGreffe?: string | null
  porteGreffeRef?: { nom: string } | null
  modeObtention?: string | null
  situationPorteGreffe?: string | null
}

/** Une bouture, un semis ou une marcotte vit sur ses racines, sauf porte-greffe nommé. */
const SUR_SES_RACINES: readonly (string | null | undefined)[] = ['bouture', 'semis', 'marcotte']

export function situationPorteGreffe(arbre: ArbreObtenu): SituationPorteGreffe {
  if (arbre.porteGreffeId || arbre.portGreffe?.trim()) return 'identifie'
  if (arbre.situationPorteGreffe === 'propres_racines' || arbre.situationPorteGreffe === 'inconnu') return arbre.situationPorteGreffe
  return SUR_SES_RACINES.includes(arbre.modeObtention) ? 'propres_racines' : 'a_renseigner'
}

/** Texte de la colonne et de la fiche : le nom quand il est connu, la situation sinon. */
export function libellePorteGreffe(arbre: ArbreObtenu): string {
  return arbre.porteGreffeRef?.nom ?? arbre.portGreffe?.trim() ?? LIBELLES_SITUATION[situationPorteGreffe(arbre)]
}

export const libelleModeObtention = (mode: string | null | undefined): string | null =>
  MODES_OBTENTION.find((m) => m.value === mode)?.label ?? null

/** Champs d'un corps de requête : `undefined` = absent, `null` = vidé. */
export function lireObtention(corps: Record<string, unknown>): { modeObtention: string | null | undefined; situationPorteGreffe: string | null | undefined } {
  const lire = (champ: string, valeurs: readonly string[], message: string) => {
    const v = corps[champ]
    if (v === undefined) return undefined
    if (v === null || v === '') return null
    if (typeof v !== 'string' || !valeurs.includes(v)) throw new ErreurVerger(message, 400, champ)
    return v
  }
  const modeObtention = lire('modeObtention', MODES_OBTENTION.map((m) => m.value), 'Mode d’obtention inconnu.')
  const situation = lire('situationPorteGreffe', SITUATIONS_SANS_PORTE_GREFFE.map((s) => s.value), 'Situation du porte-greffe inconnue.')
  // Un porte-greffe nommé dans la même saisie dit déjà la situation.
  const nomme = Boolean(corps.porteGreffeId) || (typeof corps.portGreffe === 'string' && corps.portGreffe.trim() !== '')
  return { modeObtention, situationPorteGreffe: nomme ? null : situation }
}
