import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  placerFiches: vi.fn(),
  ecarterTraitesApresChangementLot: vi.fn(async (): Promise<{ ecartees: string[]; reintegrees: string[] }> => ({ ecartees: [], reintegrees: [] })),
  requireAuthApi: vi.fn(),
  lotFindFirst: vi.fn(),
  animalFindMany: vi.fn(),
  animalUpdate: vi.fn(),
  enregistrerChangementLot: vi.fn(),
  createDepenseFromAchatAnimal: vi.fn(),
}))

// Revue du 2026-12-19 : l'écartement du lait après un changement de lot est
// éprouvé à part (attente-lait) ; ici, seul son appel compte.
vi.mock('@/lib/elevage/attente-lait', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/elevage/attente-lait')>()),
  ecarterTraitesApresChangementLot: mocks.ecarterTraitesApresChangementLot,
}))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/auto-compta', () => ({ createDepenseFromAchatAnimal: mocks.createDepenseFromAchatAnimal }))
vi.mock('@/lib/kpi', () => ({ invalidateKpi: vi.fn() }))
vi.mock('@/lib/elevage/animal-lot', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/elevage/animal-lot')>()),
  enregistrerChangementLot: mocks.enregistrerChangementLot,
}))
// Place d'une fiche dans l'effectif du lot : exercée sur PostgreSQL (effectif-au-jour).
vi.mock('@/lib/elevage/effectif-au-jour.server', () => ({
  placerFiches: mocks.placerFiches,
}))
// `composerLot` prend le verrou des règlements puis relit le lot et les
// animaux DANS la transaction : toutes ses lectures passent par `tx`.
vi.mock('@/lib/prisma', () => ({
  default: {
    $transaction: (callback: (tx: unknown) => unknown) => callback({
      $executeRaw: vi.fn(),
      lotAnimaux: { findFirst: mocks.lotFindFirst },
      animal: { findMany: mocks.animalFindMany, update: mocks.animalUpdate },
    }),
  },
}))

import { POST } from './route'

const params = Promise.resolve({ id: '81' })
const post = (body: object) => POST(
  new NextRequest('http://localhost/api/elevage/lots/81/animaux', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }),
  { params },
)

const chevre = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  nom: `Chèvre ${id}`,
  identifiant: null,
  statut: 'actif',
  especeAnimaleId: 'chevre_alpine',
  lotId: null,
  prixAchat: null,
  prixAchatInclusDansLot: false,
  dateArrivee: null,
  ...over,
})

describe('POST /api/elevage/lots/[id]/animaux — composer un lot en une fois', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'user-1' } } })
    mocks.lotFindFirst.mockResolvedValue({
      id: 81, nom: 'adultes traite 2025', statut: 'actif', especeAnimaleId: 'chevre', prixAchatTotal: null,
    })
  })

  it('rattache et retire en une transaction, avec l’historique de chaque animal', async () => {
    mocks.animalFindMany.mockResolvedValue([
      chevre(1, { lotId: 79 }),
      chevre(2),
      chevre(3, { lotId: 81 }),
      chevre(4, { lotId: 81 }),
    ])

    const res = await post({ ajouter: [1, 2, 3], retirer: [4] })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { ajoutes: 2, retires: 1 } })
    expect(mocks.animalUpdate).toHaveBeenCalledTimes(3)
    expect(mocks.animalUpdate).toHaveBeenCalledWith({ where: { id: 1 }, data: { lotId: 81, prixAchatInclusDansLot: false, version: { increment: 1 } } })
    expect(mocks.animalUpdate).toHaveBeenCalledWith({ where: { id: 4 }, data: { lotId: null, prixAchatInclusDansLot: false, version: { increment: 1 } } })
    expect(mocks.enregistrerChangementLot).toHaveBeenCalledWith(
      expect.anything(), 'user-1', 1, 79, 81, expect.any(Date), 'Composition du lot',
    )
    // Sans réponse, le serveur décide lui-même ; la réponse lui parvient telle quelle.
    expect(mocks.placerFiches).toHaveBeenLastCalledWith(expect.anything(), 'user-1', 81, [1, 2], undefined)
    await post({ ajouter: [1], enPlus: false })
    expect(mocks.placerFiches).toHaveBeenLastCalledWith(expect.anything(), 'user-1', 81, [1], false)
    // Revue du 2026-12-19 : les traites déjà saisies sont relues une fois, après l'historique.
    expect(mocks.ecarterTraitesApresChangementLot).toHaveBeenCalledTimes(2)
    expect(mocks.ecarterTraitesApresChangementLot).toHaveBeenNthCalledWith(1, expect.anything(), 'user-1', [
      { animalId: 1, ancienLotId: 79, nouveauLotId: 81 },
      { animalId: 2, ancienLotId: null, nouveauLotId: 81 },
      { animalId: 4, ancienLotId: 81, nouveauLotId: null },
    ], expect.any(Date))
    expect(mocks.animalFindMany.mock.calls[0][0].where.userId).toBe('user-1')
  })

  it('refuse tout, sans rien écrire, si un animal ne peut pas entrer dans le lot', async () => {
    mocks.animalFindMany.mockResolvedValue([
      chevre(1),
      chevre(2, { especeAnimaleId: 'brebis_lacaune' }),
      chevre(3, { statut: 'vendu' }),
    ])

    const res = await post({ ajouter: [1, 2, 3] })

    expect(res.status).toBe(400)
    const payload = await res.json()
    expect(payload.details.map((d: { animalId: number }) => d.animalId)).toEqual([2, 3])
    expect(payload.error).toContain('espèce différente')
    expect(mocks.animalUpdate).not.toHaveBeenCalled()
  })

  it('refuse un lot hétérogène issu de deux profils personnels au même préfixe', async () => {
    mocks.lotFindFirst.mockResolvedValue({
      id: 81, nom: 'Lot témoin', statut: 'actif', especeAnimaleId: 'ferme_canard', prixAchatTotal: null,
    })
    mocks.animalFindMany.mockResolvedValue([
      chevre(1, { especeAnimaleId: 'ferme_canard' }),
      chevre(2, { especeAnimaleId: 'ferme_poule' }),
    ])
    const response = await post({ ajouter: [1, 2] })
    expect(response.status).toBe(400)
    expect((await response.json()).details.map((d: { animalId: number }) => d.animalId)).toEqual([2])
    expect(mocks.animalUpdate).not.toHaveBeenCalled()
  })

  it('refuse d’ajouter à un lot clôturé', async () => {
    mocks.lotFindFirst.mockResolvedValue({ id: 81, nom: 'x', statut: 'termine', especeAnimaleId: 'chevre', prixAchatTotal: null })

    const res = await post({ ajouter: [1] })

    expect(res.status).toBe(409)
    expect(mocks.animalFindMany).not.toHaveBeenCalled()
  })

  it('répond 404 pour un animal d’un autre compte', async () => {
    mocks.animalFindMany.mockResolvedValue([chevre(1)])

    const res = await post({ ajouter: [1, 999] })

    expect(res.status).toBe(404)
    expect(mocks.animalUpdate).not.toHaveBeenCalled()
  })
})
