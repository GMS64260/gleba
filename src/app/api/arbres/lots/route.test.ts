import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(), parcelleFindFirst: vi.fn(), arbreFindMany: vi.fn(),
  lotFindFirst: vi.fn(), lotCreate: vi.fn(), lotUpdate: vi.fn(), lotDelete: vi.fn(),
  recoltes: vi.fn(), recoltesFigees: vi.fn(async () => ({ count: 0 })), operations: vi.fn(), observations: vi.fn(), bois: vi.fn(), mouvements: vi.fn(), fiches: vi.fn(), mouvementCreate: vi.fn(), verrou: vi.fn(), transaction: vi.fn(),
}))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/stocks/verrou-commercial', () => ({ verrouillerStockCommercial: mocks.verrou }))
vi.mock('@/lib/prisma', () => ({ default: { $transaction: mocks.transaction } }))

import { POST, PATCH, DELETE } from './route'
import { NextRequest } from 'next/server'

const tx = {
  parcelleGeo: { findFirst: mocks.parcelleFindFirst }, arbre: { findMany: mocks.arbreFindMany, count: mocks.fiches },
  mouvementLotArbres: { create: mocks.mouvementCreate, count: mocks.mouvements },
  lotArbres: { findFirst: mocks.lotFindFirst, create: mocks.lotCreate, update: mocks.lotUpdate, delete: mocks.lotDelete },
  recolteArbre: { count: mocks.recoltes, updateMany: mocks.recoltesFigees }, operationArbre: { count: mocks.operations },
  observationSante: { count: mocks.observations }, productionBois: { count: mocks.bois },
}
const request = (body: unknown, method = 'POST') => new NextRequest('http://localhost/api/arbres/lots?id=1', {
  method, headers: { 'content-type': 'application/json' }, ...(method === 'DELETE' ? {} : { body: JSON.stringify(body) }),
})
const lot = { id: 1, nom: 'Oliviers', espece: 'Olivier', effectif: 20, parcelleGeoId: 'p1' }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'user-1' } } })
  mocks.transaction.mockImplementation(async (callback) => callback(tx))
  mocks.verrou.mockResolvedValue(undefined)
  mocks.parcelleFindFirst.mockResolvedValue({ id: 'p1', usage: 'verger', couches: [] })
  mocks.arbreFindMany.mockResolvedValue([{ espece: 'Pommier' }])
  mocks.lotFindFirst.mockResolvedValue(lot)
  mocks.lotCreate.mockResolvedValue(lot)
  mocks.lotUpdate.mockResolvedValue(lot)
  mocks.recoltes.mockResolvedValue(0)
  mocks.operations.mockResolvedValue(0)
  mocks.observations.mockResolvedValue(0)
  mocks.bois.mockResolvedValue(0)
  mocks.mouvements.mockResolvedValue(0)
  mocks.fiches.mockResolvedValue(0)
})

describe('mutations /api/arbres/lots sous le verrou partagé du suivi', () => {
  it('refuse une parcelle étrangère ou non verger avant écriture', async () => {
    mocks.parcelleFindFirst.mockResolvedValue(null)
    const response = await POST(request({ ...lot, parcelleGeoId: 'foreign' }))
    expect(response.status).toBe(400)
    expect(mocks.lotCreate).not.toHaveBeenCalled()
  })

  it('crée un seul lot agrégé et aucun arbre individuel', async () => {
    const response = await POST(request(lot))
    expect(response.status).toBe(201)
    expect(mocks.lotCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ effectif: 20, userId: 'user-1' }) }))
    expect(mocks.arbreFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ userId: 'user-1', parcelleGeoId: 'p1' }) }))
    expect(mocks.verrou).toHaveBeenCalledWith(tx, 'user-1')
    expect(mocks.verrou.mock.invocationCallOrder[0]).toBeLessThan(mocks.arbreFindMany.mock.invocationCallOrder[0])
  })

  // Un lot corrigé sur place n'est pas recontrôlé : seul un changement de parcelle ou d'espèce l'est.
  const deplace = (method: string) => method === 'PATCH' ? { ...lot, parcelleGeoId: 'p2' } : lot
  it('PATCH corrige l’effectif malgré un double suivi déjà en place', async () => {
    mocks.arbreFindMany.mockResolvedValue([{ nom: 'Olivier 1', espece: 'OLIVIER' }])
    expect((await PATCH(request({ ...lot, effectif: 18 }, 'PATCH'))).status).toBe(200)
    expect(mocks.lotUpdate).toHaveBeenCalled()
    // La correction laisse sa trace.
    expect(mocks.mouvementCreate.mock.calls[0][0].data).toMatchObject({ type: 'correction', quantite: -2, effectifApres: 18 })
  })

  // CAISSE (revue du 2026-12-31) : les récoltes d'avant le suivi de l'identité gardent ce que la fiche disait.
  it('PATCH qui corrige la variété fige les anciennes récoltes du rang sur l’ancienne fiche', async () => {
    mocks.lotFindFirst.mockResolvedValue({ ...lot, variete: 'Lucques' })
    expect((await PATCH(request({ ...lot, variete: 'Picholine' }, 'PATCH'))).status).toBe(200)
    expect(mocks.recoltesFigees).toHaveBeenCalledWith({
      where: { userId: 'user-1', lotArbresId: 1, especeSnapshot: null, varieteSnapshot: null },
      data: { especeSnapshot: 'Olivier', varieteSnapshot: 'Lucques' },
    })
  })

  it('PATCH qui complète une variété restée vide ne fige rien : les anciennes récoltes en profitent', async () => {
    expect((await PATCH(request({ ...lot, variete: 'Picholine' }, 'PATCH'))).status).toBe(200)
    expect(mocks.recoltesFigees).not.toHaveBeenCalled()
  })

  it('PATCH refuse un effectif lu avant une perte notée ailleurs', async () => {
    mocks.lotFindFirst.mockResolvedValue({ ...lot, effectif: 17 })
    const response = await PATCH(request({ id: 1, effectif: 20, effectifVu: 20, notes: 'Revu' }, 'PATCH'))
    expect(response.status).toBe(409)
    expect(mocks.lotUpdate).not.toHaveBeenCalled()
  })

  it.each(['POST', 'PATCH'])('%s ne cherche le conflit que parmi les arbres vivants', async (method) => {
    await (method === 'POST' ? POST : PATCH)(request(deplace(method), method))
    expect(mocks.arbreFindMany.mock.calls[0][0].where).toMatchObject({
      userId: 'user-1', dateSuppression: null, OR: [{ etat: null }, { etat: { not: 'mort' } }],
    })
  })

  it.each(['POST', 'PATCH'])('%s refuse un conflit individuel relu sous verrou', async (method) => {
    mocks.arbreFindMany.mockResolvedValue([{ espece: 'OLIVIER' }])
    const response = await (method === 'POST' ? POST : PATCH)(request(deplace(method), method))
    expect(response.status).toBe(409)
    expect(mocks.lotCreate).not.toHaveBeenCalled()
    expect(mocks.lotUpdate).not.toHaveBeenCalled()
    expect(mocks.verrou.mock.invocationCallOrder[0]).toBeLessThan(mocks.arbreFindMany.mock.invocationCallOrder[0])
  })

  it('PATCH relit aussi les champs conservés après acquisition du verrou', async () => {
    mocks.lotFindFirst.mockResolvedValue({ ...lot, effectif: 32, espece: 'Cerisier' })
    const response = await PATCH(request({ id: 1, notes: 'Observation corrigée' }, 'PATCH'))
    expect(response.status).toBe(200)
    expect(mocks.verrou.mock.invocationCallOrder[0]).toBeLessThan(mocks.lotFindFirst.mock.invocationCallOrder[0])
    expect(mocks.lotUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 1, userId: 'user-1' }, data: expect.objectContaining({ effectif: 32, espece: 'Cerisier', notes: 'Observation corrigée' }),
    }))
  })

  it.each(['PATCH', 'DELETE'])('%s refuse un lot absent du tenant', async (method) => {
    mocks.lotFindFirst.mockResolvedValue(null)
    const response = await (method === 'PATCH' ? PATCH : DELETE)(request(lot, method))
    expect(response.status).toBe(404)
    expect(mocks.lotFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 1, userId: 'user-1' } }))
    expect(mocks.lotUpdate).not.toHaveBeenCalled()
    expect(mocks.lotDelete).not.toHaveBeenCalled()
  })

  it('DELETE prend le même verrou avant de relire et supprimer le lot du tenant', async () => {
    const response = await DELETE(request(null, 'DELETE'))
    expect(response.status).toBe(200)
    expect(mocks.verrou).toHaveBeenCalledWith(tx, 'user-1')
    expect(mocks.verrou.mock.invocationCallOrder[0]).toBeLessThan(mocks.lotFindFirst.mock.invocationCallOrder[0])
    expect(mocks.lotDelete).toHaveBeenCalledWith({ where: { id: 1, userId: 'user-1' } })
  })

  it.each(['mouvements', 'fiches'] as const)('DELETE garde un lot dont viennent des %s', async (quoi) => {
    mocks[quoi].mockResolvedValue(3)
    expect((await DELETE(request(null, 'DELETE'))).status).toBe(409)
    expect(mocks.lotDelete).not.toHaveBeenCalled()
  })

  it.each(['recoltes', 'operations', 'observations', 'bois'] as const)('DELETE garde un lot qui porte des %s : elles partiraient avec le lot', async (quoi) => {
    mocks[quoi].mockResolvedValue(1)
    const response = await DELETE(request(null, 'DELETE'))
    expect(response.status).toBe(409)
    expect(mocks[quoi]).toHaveBeenCalledWith({ where: { userId: 'user-1', lotArbresId: 1 } })
    expect(mocks.lotDelete).not.toHaveBeenCalled()
  })
})
