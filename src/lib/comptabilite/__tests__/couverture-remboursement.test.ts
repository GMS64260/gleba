import { describe, expect, it } from 'vitest'
import { jourDecouvert } from '../couverture-remboursement'

const m = (jour: string, montantCentimes: number) => ({ date: new Date(`${jour}T00:00:00.000Z`), montantCentimes })

describe('un remboursement suit l’argent reçu (C35, revue du 2026-12-27)', () => {
  it('nomme le jour où il est rendu plus que reçu', () => {
    expect(jourDecouvert([m('2026-01-05', 10550), m('2025-12-22', -5000)])).toBe('2025-12-22')
    expect(jourDecouvert([m('2026-01-05', 10550), m('2026-01-06', -5000)])).toBeNull()
    // Deux versements, l'un repris, l'autre remboursé trop tôt.
    expect(jourDecouvert([m('2026-01-05', 3000), m('2026-01-10', -5000), m('2026-01-15', 5000)])).toBe('2026-01-10')
  })
  it('accepte paiement et remboursement le même jour, quel que soit l’ordre', () => {
    expect(jourDecouvert([m('2026-01-05', -2000), m('2026-01-05', 2000)])).toBeNull()
  })
  it('ne juge pas les jours d’avant la nouvelle saisie', () => {
    const ancien = [m('2025-12-22', -5000), m('2026-01-05', 10550), m('2026-02-01', -1000)]
    expect(jourDecouvert(ancien, new Date('2026-02-01T00:00:00.000Z'))).toBeNull()
  })
})
