import { describe, expect, it } from 'vitest'
import { calculateSurfaceHa } from '@/lib/geo-utils'
import { surfaceAReprendre } from './reprise-surface'

// Carré fictif d'environ 53 m de côté : sa surface ne tombe pas sur un centième d'hectare.
const contour = JSON.stringify({
  type: 'Polygon',
  coordinates: [[[0.0, 45.0], [0.00068, 45.0], [0.00068, 45.00048], [0.0, 45.00048], [0.0, 45.0]]],
})
const calcul = calculateSurfaceHa(contour) as number
const arrondi = Math.round(calcul * 100) / 100

describe('reprise des surfaces arrondies', () => {
  it('recalcule une surface qui porte l’ancien arrondi au centième d’hectare', () => {
    expect(calcul).not.toBe(arrondi)
    expect(surfaceAReprendre({ geometry: contour, surface: arrondi, contenance: null })).toBe(calcul)
  })

  it('garde une surface cadastrale, saisie ou déjà exacte', () => {
    expect(surfaceAReprendre({ geometry: contour, surface: arrondi, contenance: 2850 })).toBeNull()
    expect(surfaceAReprendre({ geometry: contour, surface: 0.5, contenance: null })).toBeNull()
    expect(surfaceAReprendre({ geometry: contour, surface: calcul, contenance: null })).toBeNull()
    expect(surfaceAReprendre({ geometry: contour, surface: null, contenance: null })).toBeNull()
    expect(surfaceAReprendre({ geometry: 'illisible', surface: arrondi, contenance: null })).toBeNull()
  })
})
