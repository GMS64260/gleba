/**
 * Stock de semences en grammes tel que la planification le lit.
 *
 * Le besoin est calculé en grammes ; or un stock peut n'être saisi qu'en nombre
 * de graines (`UserStockVariete.stockNbGraines`). Les deux quantités restent
 * indépendantes en base : cette conversion est faite à la volée, jamais écrite.
 *
 *   - `stockGraines` renseigné et > 0 : valeur mesurée (`mesure`) ;
 *   - sinon `stockNbGraines` > 0 et graines/g > 0 (variété, à défaut espèce,
 *     cf. `grainesParGrammeRetenues`) : estimation
 *     `stockNbGraines / nbGrainesG` (`estime`). Un poids de 0 g n'écrase donc
 *     pas une estimation ;
 *   - sinon 0 g (`aucune`), ou `non_convertible` quand des graines sont
 *     comptées mais que les graines/g manquent.
 */

export type SourceStockSemences = 'mesure' | 'estime' | 'aucune' | 'non_convertible'

export interface StockSemencesEffectif {
  grammes: number
  source: SourceStockSemences
  /** Message à afficher quand le stock ne peut pas être pris en compte. */
  message: string | null
}

export interface StockSemencesEntree {
  stockGraines?: number | null
  stockNbGraines?: number | null
  nbGrainesG?: number | null
}

export const MESSAGE_GRAINES_G_MANQUANT = 'graines/g manquant : stock non pris en compte'

function positif(n: number | null | undefined): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0
}

export function stockSemencesEffectifG(entree: StockSemencesEntree): StockSemencesEffectif {
  if (positif(entree.stockGraines)) {
    return { grammes: entree.stockGraines, source: 'mesure', message: null }
  }
  if (positif(entree.stockNbGraines)) {
    if (positif(entree.nbGrainesG)) {
      const grammes = Math.round((entree.stockNbGraines / entree.nbGrainesG) * 10000) / 10000
      return { grammes, source: 'estime', message: null }
    }
    return { grammes: 0, source: 'non_convertible', message: MESSAGE_GRAINES_G_MANQUANT }
  }
  return { grammes: 0, source: 'aucune', message: null }
}

/** « ≈ 0,09 g (estimé à partir de 30 graines) » */
export function libelleStockEstime(grammes: number, nbGraines: number): string {
  const g = grammes.toLocaleString('fr-FR', { maximumFractionDigits: 2 })
  const n = nbGraines.toLocaleString('fr-FR')
  return `≈ ${g} g (estimé à partir de ${n} graine${nbGraines > 1 ? 's' : ''})`
}
