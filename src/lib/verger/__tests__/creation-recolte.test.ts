import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ transaction: vi.fn() }))
vi.mock('@/lib/prisma', () => ({ default: { $transaction: mocks.transaction } }))

vi.mock('@/lib/stocks/verrou-commercial', () => ({ verrouillerStockCommercial: vi.fn() }))
import { creerRecolteFruit } from '../creation-recolte'

const SUITE = new Error('garde franchie')
const saisie = { arbreId: 1, quantite: 5, date: '2026-10-10' }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.transaction.mockRejectedValue(SUITE)
})

describe('création d’une récolte de fruits : péremption', () => {
  it('refuse une péremption antérieure à la récolte, avant toute écriture', async () => {
    await expect(creerRecolteFruit('u1', { ...saisie, datePeremption: '2026-10-09' })).rejects.toMatchObject({
      status: 400, champ: 'datePeremption', message: expect.stringContaining('La péremption (09/10/2026) précède la récolte (10/10/2026)'),
    })
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it('accepte une péremption le jour même ou absente', async () => {
    await expect(creerRecolteFruit('u1', { ...saisie, datePeremption: '2026-10-10' })).rejects.toBe(SUITE)
    await expect(creerRecolteFruit('u1', saisie)).rejects.toBe(SUITE)
  })
})

describe('création d’une récolte de fruits : chronologie (FB-EFZIYD, FB-LSBHGO)', () => {
  const avecPlantation = (datePlantation: Date | null) => mocks.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn({
    arbre: { findFirst: vi.fn(async () => ({ id: 1, datePlantation, zoneId: null, parcelleGeo: null })) },
    recolteArbre: { findFirst: vi.fn(async () => { throw SUITE }) },
  }))
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-24T10:00:00Z')) })
  afterEach(() => { vi.useRealTimers() })

  it('refuse une date future, accepte aujourd’hui et le jour déjà commencé outre-mer', async () => {
    avecPlantation(new Date('2020-01-15'))
    await expect(creerRecolteFruit('u1', { ...saisie, date: '2027-10-11' })).rejects.toMatchObject({ status: 400, champ: 'date', message: expect.stringContaining('au plus tard aujourd’hui') })
    await expect(creerRecolteFruit('u1', { ...saisie, date: '2026-12-26' })).rejects.toMatchObject({ status: 400, champ: 'date' })
    for (const date of ['2026-12-24', '2026-12-25']) await expect(creerRecolteFruit('u1', { ...saisie, date })).rejects.toBe(SUITE)
  })

  it('refuse une récolte antérieure à la plantation, accepte le jour même et un arbre sans date', async () => {
    avecPlantation(new Date('2026-11-02'))
    await expect(creerRecolteFruit('u1', saisie)).rejects.toMatchObject({ status: 400, champ: 'date', message: expect.stringContaining('02/11/2026') })
    await expect(creerRecolteFruit('u1', { ...saisie, date: '2026-11-02' })).rejects.toBe(SUITE)
    avecPlantation(null)
    await expect(creerRecolteFruit('u1', saisie)).rejects.toBe(SUITE)
  })
})
