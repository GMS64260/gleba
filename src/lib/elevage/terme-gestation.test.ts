import { describe, expect, it } from 'vitest'
import { termePrevu } from './terme-gestation'

describe('termePrevu', () => {
  // D387 — accouplement le 4 juillet, 150 jours : terme le 1er décembre.
  it("annonce « Aujourd'hui » toute la journée du terme", () => {
    for (const heure of [0, 1, 3, 10, 23]) {
      const t = termePrevu('2026-07-04', 150, new Date(2026, 11, 1, heure, 30))
      expect(t?.joursRestants).toBe(0)
      expect(t?.libelle).toBe("Aujourd'hui")
      expect([t?.date.getFullYear(), t?.date.getMonth(), t?.date.getDate()]).toEqual([2026, 11, 1])
    }
  })

  it('compte la veille et le lendemain en jours civils', () => {
    expect(termePrevu('2026-07-04', 150, new Date(2026, 10, 30, 23, 59))?.libelle).toBe('Demain')
    expect(termePrevu('2026-07-04', 150, new Date(2026, 10, 24, 8))?.libelle).toBe('Dans 7 jours')
    const passe = termePrevu('2026-07-04', 150, new Date(2026, 11, 2, 0, 5))
    expect(passe?.joursRestants).toBe(-1)
    expect(passe?.libelle).toBe('Terme dépassé')
  })

  it('ne prévoit rien sans durée positive ni date lisible', () => {
    expect(termePrevu('2026-07-04', 0)).toBeNull()
    expect(termePrevu('2026-07-04', -5)).toBeNull()
    expect(termePrevu('', 150)).toBeNull()
  })
})
