import { describe, expect, it } from 'vitest'
import { bornesPeriode } from './dates-filtre'

const dedans = (iso: string, debut: string | null, fin: string | null) => {
  const { gte, lte } = bornesPeriode(debut, fin), d = new Date(iso)
  return (!gte || d >= gte) && (!lte || d <= lte)
}

describe('bornes d’une période demandée (C41, revue du 2026-12-27)', () => {
  it('prend le dernier jour en entier, sans la veille ni le lendemain', () => {
    for (const jour of ['2025-12-20', '2025-02-28', '2025-12-31', '2025-03-30', '2025-10-26']) {
      const [a, m, j] = jour.split('-').map(Number)
      expect(dedans(`${jour}T00:00:00.000Z`, jour, jour)).toBe(true)
      expect(dedans(new Date(a, m - 1, j, 0, 5).toISOString(), jour, jour)).toBe(true)
      expect(dedans(new Date(a, m - 1, j, 14).toISOString(), jour, jour)).toBe(true)
      expect(dedans(new Date(a, m - 1, j, 23, 59, 59).toISOString(), jour, jour)).toBe(true)
      expect(dedans(new Date(a, m - 1, j - 1, 23, 59).toISOString(), jour, jour)).toBe(false)
      expect(dedans(new Date(a, m - 1, j + 1, 0, 0).toISOString(), jour, jour)).toBe(false)
    }
  })
  it('garde un instant tel quel et laisse une borne absente ouverte', () => {
    expect(bornesPeriode(null, '2025-12-20T10:00:00.000Z')).toEqual({ lte: new Date('2025-12-20T10:00:00.000Z') })
    expect(bornesPeriode('', undefined)).toEqual({})
  })
})
