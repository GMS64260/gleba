/**
 * Stock de semences en grammes pour la planification : mesure prioritaire,
 * sinon estimation à partir du nombre de graines et des graines/g de la variété.
 */

import { describe, it, expect } from 'vitest'
import {
  stockSemencesEffectifG,
  libelleStockEstime,
  MESSAGE_GRAINES_G_MANQUANT,
} from '../stock-effectif'
import { calculerBesoin } from '../calcul'

describe('stockSemencesEffectifG', () => {
  it('la mesure en grammes est prioritaire sur le nombre de graines', () => {
    expect(stockSemencesEffectifG({ stockGraines: 5, stockNbGraines: 1000, nbGrainesG: 300 }))
      .toEqual({ grammes: 5, source: 'mesure', message: null })
  })

  it('estime à partir du nombre de graines quand aucun poids n\'est saisi', () => {
    const r = stockSemencesEffectifG({ stockGraines: null, stockNbGraines: 600, nbGrainesG: 300 })
    expect(r.source).toBe('estime')
    expect(r.grammes).toBe(2)
    expect(r.message).toBeNull()
  })

  it('un poids de 0 g saisi n\'écrase pas l\'estimation', () => {
    const r = stockSemencesEffectifG({ stockGraines: 0, stockNbGraines: 30, nbGrainesG: 325 })
    expect(r.source).toBe('estime')
    expect(r.grammes).toBeCloseTo(30 / 325, 4)
  })

  it('arrondit l\'estimation à 4 décimales (30 graines à 325 graines/g)', () => {
    expect(stockSemencesEffectifG({ stockGraines: null, stockNbGraines: 30, nbGrainesG: 325 }).grammes).toBe(0.0923)
  })

  it('aucune donnée : 0 g, source « aucune », pas de message', () => {
    for (const e of [
      { stockGraines: null, stockNbGraines: null, nbGrainesG: 300 },
      { stockGraines: 0, stockNbGraines: 0, nbGrainesG: 300 },
      {},
    ]) {
      expect(stockSemencesEffectifG(e)).toEqual({ grammes: 0, source: 'aucune', message: null })
    }
  })

  it('des graines sans graines/g : non convertible, avec message', () => {
    for (const nbGrainesG of [null, undefined, 0]) {
      expect(stockSemencesEffectifG({ stockGraines: null, stockNbGraines: 30, nbGrainesG }))
        .toEqual({ grammes: 0, source: 'non_convertible', message: MESSAGE_GRAINES_G_MANQUANT })
    }
    expect(MESSAGE_GRAINES_G_MANQUANT).toBe('graines/g manquant : stock non pris en compte')
  })

  it('une valeur négative ou non numérique est ignorée', () => {
    expect(stockSemencesEffectifG({ stockGraines: -3, stockNbGraines: NaN, nbGrainesG: 300 }).source).toBe('aucune')
  })
})

describe('libelleStockEstime', () => {
  it('formate « ≈ 0,092 g (estimé à partir de 30 graines) »', () => {
    expect(libelleStockEstime(30 / 325, 30)).toBe('≈ 0,092 g (estimé à partir de 30 graines)')
  })
  it('accorde « graine » au singulier', () => {
    expect(libelleStockEstime(0.5, 1)).toBe('≈ 0,5 g (estimé à partir de 1 graine)')
  })
  it('sépare les milliers en français', () => {
    expect(libelleStockEstime(3.3333, 1000)).toBe('≈ 3,33 g (estimé à partir de 1\u202f000 graines)')
  })
})

describe('statut calculé avec le stock effectif', () => {
  const base = { mode: 'graine_directe' as const, surfaceM2: 10, nbPlants: 0, doseGParM2: 1, margeSecuritePct: 0 }

  it('stock saisi seulement en graines : plus MISSING quand l\'estimation couvre le besoin', () => {
    const { grammes } = stockSemencesEffectifG({ stockGraines: null, stockNbGraines: 4000, nbGrainesG: 300 })
    expect(calculerBesoin({ ...base, stockGrammes: 0 }).statut).toBe('MISSING')
    expect(calculerBesoin({ ...base, stockGrammes: grammes }).statut).toBe('OK')
  })

  it('estimation insuffisante : LOW', () => {
    const { grammes } = stockSemencesEffectifG({ stockGraines: 0, stockNbGraines: 1500, nbGrainesG: 300 })
    expect(calculerBesoin({ ...base, stockGrammes: grammes }).statut).toBe('LOW')
  })
})
