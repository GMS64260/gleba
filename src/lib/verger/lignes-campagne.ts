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

/** Arbres à compter pour eux-mêmes : passé en fiche depuis un de ces lots, un arbre y compte déjà. */
export const horsDeCesLots = <A extends { lotOrigineId: number | null }>(arbres: readonly A[], lots: readonly { id: number }[]): A[] =>
  arbres.filter((a) => !lots.some((lot) => lot.id === a.lotOrigineId))

/**
 * Plants du rang déjà passés à l'inventaire. Un arbre perdu ou passé en fiche
 * reste un plant planté : il ne se recrée pas en rouvrant la campagne.
 */
export function plantsEnInventaire({ arbres, lots }: Omit<LigneInventoriee, 'nombrePlants'>): number {
  return arbres + lots.reduce((s, lot) => s + lot.effectif + lot.mouvements.reduce((t, m) => t + (m.type === 'perte' || m.type === 'individualisation' ? m.quantite : 0), 0), 0)
}

/**
 * Ceux qui viennent à coup sûr du rang ou de la réserve : un plant ajouté
 * ensuite au lot (« Ajout de plants ») a pu être acheté pour remplacer un mort.
 * C'est ce compte-là qui fonde un refus.
 */
export const plantsDeDepart = (l: Omit<LigneInventoriee, 'nombrePlants'>): number =>
  plantsEnInventaire(l) - ajoutsAuxLots(l.lots)

const ajoutsAuxLots = (lots: LigneInventoriee['lots']) => lots.reduce((s, lot) => s + lot.mouvements.reduce((t, m) => t + (m.type === 'ajout' ? m.quantite : 0), 0), 0)

export const resteAInventorier = (l: LigneInventoriee) => Math.max(0, l.nombrePlants - plantsEnInventaire(l))

/**
 * Nombre de plants corrigé sur une campagne qui a des rangs. Un seul rang suit
 * le nombre de la campagne ; plusieurs se corrigent un par un, et la campagne
 * en porte la somme. Rend les rangs à écrire et le nouveau total.
 */
export function plantsCorriges(
  rangs: readonly { id: number; nombrePlants: number }[],
  corps: { lignes?: unknown; nombrePlants?: unknown },
  total: number | null | undefined,
  avant: number | null,
): { voulus: Map<number, number>; total: number | null | undefined } {
  const voulus = new Map<number, number>()
  if (corps.lignes !== undefined) {
    if (!Array.isArray(corps.lignes)) throw new ErreurVerger('Rangs invalides.', 400, 'nombrePlants')
    for (const brute of corps.lignes as { id?: unknown; nombrePlants?: unknown }[]) {
      const rang = rangs.find((r) => r.id === brute?.id)
      if (!rang) throw new ErreurVerger('Rang introuvable dans cette campagne.', 404, 'nombrePlants')
      voulus.set(rang.id, lireEntierPositif(brute.nombrePlants, 'nombrePlants', 'Plants du rang'))
    }
    return { voulus, total: rangs.reduce((s, r) => s + (voulus.get(r.id) ?? r.nombrePlants), 0) }
  }
  if (total === undefined || !rangs.length) return { voulus, total }
  if (rangs.length > 1) {
    if (total !== avant) throw new ErreurVerger(`Cette campagne détaille ${rangs.length} rangs : corrigez le nombre de chaque rang.`, 409, 'nombrePlants')
  } else {
    if (!total) throw new ErreurVerger('L’inventaire de cette campagne part de ce nombre : indiquez au moins 1 plant.', 400, 'nombrePlants')
    voulus.set(rangs[0].id, total)
  }
  return { voulus, total }
}
