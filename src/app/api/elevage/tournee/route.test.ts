import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(), operationFindFirst: vi.fn(), taskFindFirst: vi.fn(),
  realisationCreate: vi.fn(), taskUpdate: vi.fn(),
}))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/prisma', () => ({ default: {
  realisationTacheElevage: { findFirst: mocks.operationFindFirst },
  tacheTerrainElevage: { findFirst: mocks.taskFindFirst },
  $transaction: (callback: (tx: unknown) => unknown) => callback({
    realisationTacheElevage: { create: mocks.realisationCreate },
    tacheTerrainElevage: { update: mocks.taskUpdate },
    exploitation: { findUnique: async () => ({ territoire: 'METROPOLE' }) },
  }),
} }))
import { POST } from './route'
import { vueConsigne } from '@/lib/elevage/consigne-tournee'

const due = new Date('2026-07-20T08:00:00Z')
const request = () => new NextRequest('http://localhost/api/elevage/tournee', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tacheId: 't1', dateEcheance: due, clientOperationId: '5d8b72e1-45eb-4f3b-a4b9-bb710ea83f3e' }) })

describe('acquittement tournée', () => {
  afterEach(() => { vi.useRealTimers() })
  beforeEach(() => {
    vi.resetAllMocks()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-07-20T08:03:00Z'))
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
    mocks.operationFindFirst.mockResolvedValue(null)
    mocks.taskFindFirst.mockResolvedValue({ id: 't1', userId: 'u1', actif: true, prochaineEcheance: due, recurrenceJours: 7 })
    mocks.realisationCreate.mockResolvedValue({ id: 'r1' })
  })

  it('est idempotent sur clientOperationId', async () => {
    mocks.operationFindFirst.mockResolvedValue({ id: 'r-existing' })
    const res = await POST(request())
    expect(res.status).toBe(200)
    expect((await res.json()).duplicate).toBe(true)
    expect(mocks.realisationCreate).not.toHaveBeenCalled()
  })

  it('ne présente pas un report comme une réalisation déjà enregistrée', async () => {
    mocks.taskFindFirst.mockResolvedValue({ id: 't1', actif: true, prochaineEcheance: new Date('2026-07-21T08:00:00Z'), recurrenceJours: 7 })
    const res = await POST(request())
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'ECHEANCE_DEPLACEE', error: expect.stringContaining('échéance a été déplacée') })
    expect(mocks.operationFindFirst).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { userId: 'u1', tacheId: 't1', dateEcheance: due },
    }))
    expect(mocks.realisationCreate).not.toHaveBeenCalled()
  })

  it('reconnaît une occurrence déjà réalisée avant le passage à la suivante', async () => {
    mocks.operationFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'premiere' })
    mocks.taskFindFirst.mockResolvedValue({ id: 't1', actif: true, prochaineEcheance: new Date('2026-07-21T08:00:00Z'), recurrenceJours: 7 })
    const res = await POST(request())
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('STALE_OCCURRENCE')
    expect(mocks.realisationCreate).not.toHaveBeenCalled()
  })

  it('enregistre et avance une tâche récurrente', async () => {
    const res = await POST(request())
    expect(res.status).toBe(200)
    expect(mocks.realisationCreate).toHaveBeenCalledOnce()
    expect(mocks.taskUpdate).toHaveBeenCalledWith({
      where: { id: 't1', userId: 'u1', actif: true, prochaineEcheance: due, recurrenceJours: 7 },
      data: { prochaineEcheance: new Date('2026-07-27T08:00:00Z') },
    })
  })

  it('ne désactive que l’échéance ponctuelle lue et encore active', async () => {
    mocks.taskFindFirst.mockResolvedValue({ id: 't1', actif: true, prochaineEcheance: due, recurrenceJours: null })
    const res = await POST(request())
    expect(res.status).toBe(200)
    expect(mocks.taskUpdate).toHaveBeenCalledWith({
      where: { id: 't1', userId: 'u1', actif: true, prochaineEcheance: due, recurrenceJours: null },
      data: { actif: false },
    })
  })

  it('relit la tâche quand le bureau la reporte pendant l’écriture', async () => {
    const { Prisma } = await import('@prisma/client')
    mocks.taskFindFirst.mockResolvedValueOnce({ id: 't1', actif: true, prochaineEcheance: due, recurrenceJours: null })
      .mockResolvedValueOnce({ id: 't1', actif: true, prochaineEcheance: new Date('2026-07-22T08:00:00Z'), recurrenceJours: null })
    mocks.taskUpdate.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Record not found', { code: 'P2025', clientVersion: 'test' }),
    )
    const res = await POST(request())
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('ECHEANCE_DEPLACEE')
    expect(mocks.taskFindFirst).toHaveBeenCalledTimes(2)
  })

  // Équipe debug, D92 — une tâche ponctuelle déjà réalisée est inactive : la
  // même opération rejouée hors ligne recevait 404 et restait en file.
  it('répond « déjà traitée » (409) pour une tâche ponctuelle déjà réalisée', async () => {
    mocks.taskFindFirst.mockResolvedValue({ id: 't1', userId: 'u1', actif: false, prochaineEcheance: due, recurrenceJours: null })
    // 1er appel : recherche de l'opération (absente) ; 2e : la réalisation de cette occurrence existe.
    mocks.operationFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'r-autre-appui' })
    const res = await POST(request())
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('STALE_OCCURRENCE')
    expect(mocks.taskFindFirst.mock.calls[0][0].where).toEqual({ id: 't1', userId: 'u1' })
    expect(mocks.realisationCreate).not.toHaveBeenCalled()
  })

  it('répond 410 pour une tâche supprimée sans avoir été réalisée : le navigateur l’annonce', async () => {
    mocks.taskFindFirst.mockResolvedValue({ id: 't1', userId: 'u1', actif: false, prochaineEcheance: due, recurrenceJours: null })
    const res = await POST(request())
    expect(res.status).toBe(410)
    expect(mocks.realisationCreate).not.toHaveBeenCalled()
  })

  it('garde 404 pour une tâche inexistante', async () => {
    mocks.taskFindFirst.mockResolvedValue(null)
    expect((await POST(request())).status).toBe(404)
  })

  it('répond 409, pas 500, quand deux envois simultanés se croisent', async () => {
    const { Prisma } = await import('@prisma/client')
    mocks.realisationCreate.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test' }),
    )
    expect((await POST(request())).status).toBe(409)
  })

  // Fiche du 2026-12-31 : « cuve nord » cochée hors connexion validait « cuve sud », qui l'avait remplacée au
  // bureau à la même échéance.
  describe('la case cochée vaut pour la consigne lue', () => {
    const nord = { titre: 'Cuve nord', description: 'Vérifier le flotteur', categorie: 'controle', animalId: null, lotId: null }
    const sud = { ...nord, titre: 'Cuve sud', description: 'Vérifier la vanne' }
    const modifiee = new Date('2026-07-20T07:55:00Z')
    const avec = (vu: string) => POST(new NextRequest('http://localhost/api/elevage/tournee', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tacheId: 't1', dateEcheance: due, clientOperationId: '11111111-1111-4111-8111-111111111111', vu }) }))

    it('consigne remplacée à échéance inchangée : rien n’est validé, elle reste à faire et le refus la nomme', async () => {
      mocks.taskFindFirst.mockResolvedValue({ id: 't1', userId: 'u1', actif: true, prochaineEcheance: due, recurrenceJours: null, updatedAt: modifiee, ...sud })
      const res = await avec(vueConsigne(nord))
      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ code: 'ECHEANCE_DEPLACEE', error: 'Cette consigne a été modifiée depuis que vous l’avez cochée : elle demande maintenant « Cuve sud ». Rien n’est validé, elle reste à faire. Vérifiez la tournée avant de la cocher à nouveau.' })
      expect(mocks.taskUpdate).not.toHaveBeenCalled()
      expect(mocks.realisationCreate).not.toHaveBeenCalled()
    })

    it('consigne inchangée : validée, et l’écriture ne vaut que pour la consigne comparée', async () => {
      mocks.taskFindFirst.mockResolvedValue({ id: 't1', userId: 'u1', actif: true, prochaineEcheance: due, recurrenceJours: null, updatedAt: modifiee, ...nord })
      const res = await avec(vueConsigne(nord))
      expect(res.status).toBe(200)
      expect(mocks.taskUpdate).toHaveBeenCalledWith({
        where: { id: 't1', userId: 'u1', actif: true, prochaineEcheance: due, recurrenceJours: null, updatedAt: modifiee },
        data: { actif: false },
      })
      expect(mocks.realisationCreate).toHaveBeenCalledOnce()
    })
  })
})
