/**
 * Rangs d'une campagne de plantation : variété, provenance et porte-greffe de
 * chacun. Le nombre de plants de la campagne est leur somme. Module pur.
 */
import { lireEntierPositif, lireTexte } from './dates-verger'
import { ErreurVerger } from './erreur'

export const MAX_LIGNES_CAMPAGNE = 60

export interface LigneCampagneSaisie {
  rang: string | null
  espece: string | null
  variete: string | null
  provenance: string | null
  porteGreffe: string | null
  porteGreffeId: string | null
  nombrePlants: number
}

/** `null` : la requête ne détaille pas ses rangs. */
export function lireLignesCampagne(valeur: unknown): LigneCampagneSaisie[] | null {
  if (valeur === undefined || valeur === null) return null
  if (!Array.isArray(valeur)) throw new ErreurVerger('Rangs invalides.', 400, 'lignes')
  if (!valeur.length) return null
  if (valeur.length > MAX_LIGNES_CAMPAGNE) throw new ErreurVerger(`Une campagne détaille au plus ${MAX_LIGNES_CAMPAGNE} rangs.`, 400, 'lignes')
  return valeur.map((brute, i) => {
    const l = (brute ?? {}) as Record<string, unknown>
    const texte = (champ: string, max?: number) => lireTexte(l[champ], `lignes.${i}.${champ}`, max) ?? null
    return {
      rang: texte('rang', 20), espece: texte('espece', 80), variete: texte('variete', 80), provenance: texte('provenance'),
      porteGreffe: texte('porteGreffe', 80), porteGreffeId: texte('porteGreffeId'),
      nombrePlants: lireEntierPositif(l.nombrePlants, `lignes.${i}.nombrePlants`, `Plants du rang ${i + 1}`),
    }
  })
}

export const totalLignes = (lignes: readonly { nombrePlants: number }[]) => lignes.reduce((s, l) => s + l.nombrePlants, 0)

interface LigneInventoriee {
  nombrePlants: number
  arbres: number
  lots: readonly { effectif: number; mouvements: readonly { type: string; quantite: number }[] }[]
}

/**
 * Plants du rang déjà passés à l'inventaire. Un arbre perdu ou passé en fiche
 * reste un plant planté : il ne se recrée pas en rouvrant la campagne.
 */
export function plantsEnInventaire({ arbres, lots }: Omit<LigneInventoriee, 'nombrePlants'>): number {
  return arbres + lots.reduce((s, lot) => s + lot.effectif + lot.mouvements.reduce((t, m) => t + (m.type === 'perte' || m.type === 'individualisation' ? m.quantite : 0), 0), 0)
}

export const resteAInventorier = (l: LigneInventoriee) => Math.max(0, l.nombrePlants - plantsEnInventaire(l))
