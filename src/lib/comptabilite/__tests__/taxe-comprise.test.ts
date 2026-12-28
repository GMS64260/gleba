import { describe, expect, it } from 'vitest'
import { taxeComprise, ventilerTTC } from '../ventilation-ttc'

describe('taxe comprise dans un TTC (revue du 2026-12-27)', () => {
  it('suit la vente directe depuis 2027, et garde le calcul des pièces d’avant', () => {
    expect(ventilerTTC(9.99, 20)).toEqual({ montantHT: 8.33, montantTVA: 1.66 })
    expect(taxeComprise(999, 2000)).toBe(166)
    expect(taxeComprise(999, 2000, '2027-01-01T00:00:00.000Z')).toBe(166)
    expect(taxeComprise(999, 2000, '2026-12-31T23:00:00.000Z')).toBe(167)
  })

  it('donne partout le même partage que la vente directe, remboursement compris', () => {
    for (const tauxBp of [0, 210, 550, 1000, 2000]) for (let ttc = -400; ttc <= 4000; ttc++) {
      expect(taxeComprise(ttc, tauxBp) + 0).toBe(Math.round(ventilerTTC(ttc / 100, tauxBp / 100).montantTVA * 100) + 0)
    }
  })
})
