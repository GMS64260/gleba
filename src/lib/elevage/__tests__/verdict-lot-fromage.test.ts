import { describe, expect, it, vi } from 'vitest'
import { dlcDepassee, resumerLaitEcarte, verdictsLotsFromage } from '@/lib/elevage/stock-fromage'

// Revue du 2026-12-19 : un lot de fromage se relit au moment où il part, par
// tous les canaux de vente (DLC dépassée, lait écarté par un soin).
describe('verdict d’un lot de fromage', () => {
  it('la DLC se juge au jour de Paris, hiver comme été', () => {
    const dlc = new Date('2026-12-19T00:00:00Z')
    expect(dlcDepassee(dlc, new Date('2026-12-19T22:30:00Z'))).toBeNull() // 23:30 à Paris le 19
    expect(dlcDepassee(dlc, new Date('2026-12-19T23:30:00Z'))).toBe('2026-12-19') // 00:30 le 20
    expect(dlcDepassee(new Date('2026-07-01T00:00:00Z'), new Date('2026-07-01T21:30:00Z'))).toBeNull()
    expect(dlcDepassee(new Date('2026-07-01T00:00:00Z'), new Date('2026-07-01T22:30:00Z'))).toBe('2026-07-01')
    // DLC stockée à minuit de Paris (22:00 ou 23:00 UTC la veille).
    expect(dlcDepassee(new Date('2026-12-18T23:00:00Z'), new Date('2026-12-19T12:00:00Z'))).toBeNull()
    expect(dlcDepassee(null, new Date())).toBeNull()
  })

  it('résume les traites écartées', () => {
    expect(resumerLaitEcarte([{ quantiteLitres: '10' }, { quantiteLitres: '2.5' }])).toEqual({ collectes: 2, litres: 12.5 })
    expect(resumerLaitEcarte([])).toBeNull()
  })

  it('lit les lots du seul compte, une fois, et rien sans lot', async () => {
    const db = {
      lotFromage: { findMany: vi.fn().mockResolvedValue([
        { id: 'lot-a', numeroLot: 'L-2026-W50-01', typeFromage: 'Tomme', dlc: new Date('2026-12-19T00:00:00Z') },
        { id: 'lot-b', numeroLot: 'L-2026-W50-02', typeFromage: 'Crottin', dlc: null },
      ]) },
      collecteLait: { findMany: vi.fn(async ({ where }: { where: object }) => ('blocages' in where ? [] : [
        { lotFromageId: 'lot-b', quantiteLitres: '10' }, { lotFromageId: 'lot-b', quantiteLitres: '2.5' },
      ])) },
      blocageLot: { findMany: vi.fn(async () => [{ date: new Date('2026-12-18T00:00:00Z'), motif: 'Doute', fromageId: 'lot-b' }]) },
    }
    const verdicts = await verdictsLotsFromage(db as never, 'ferme-a', ['lot-a', 'lot-b', 'lot-a', 'lot-c'], new Date('2026-12-19T23:30:00Z'))
    expect(verdicts.get('lot-a')).toEqual({ lotFromageId: 'lot-a', nom: 'Tomme · L-2026-W50-01', dlcDepassee: '2026-12-19', laitEcarte: null, retrait: null })
    expect(verdicts.get('lot-b')).toEqual({ lotFromageId: 'lot-b', nom: 'Crottin · L-2026-W50-02', dlcDepassee: null, laitEcarte: { collectes: 2, litres: 12.5 }, retrait: expect.stringContaining('Lot bloqué depuis le 18/12/2026 : Doute.') })
    expect(verdicts.has('lot-c')).toBe(false)
    expect(db.lotFromage.findMany).toHaveBeenCalledWith({ where: { userId: 'ferme-a', id: { in: ['lot-a', 'lot-b', 'lot-c'] } }, select: { id: true, numeroLot: true, typeFromage: true, dlc: true } })
    expect(db.collecteLait.findMany).toHaveBeenCalledWith({ where: { userId: 'ferme-a', ecarteAttente: true, lotFromageId: { in: ['lot-a', 'lot-b', 'lot-c'] } }, select: { lotFromageId: true, quantiteLitres: true } })

    db.lotFromage.findMany.mockClear()
    expect((await verdictsLotsFromage(db as never, 'ferme-a', [], new Date())).size).toBe(0)
    expect(db.lotFromage.findMany).not.toHaveBeenCalled()
  })
})
