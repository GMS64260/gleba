/**
 * Revue du 2026-11-01 — une fabrication déclarée à 1 L recevait une collecte
 * entière de 10 L : le volume n'était pas recoupé côté serveur.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  collecteFindMany: vi.fn(),
  collecteUpdateMany: vi.fn(),
  lotCreate: vi.fn(),
  lotFindFirst: vi.fn(),
  lotDelete: vi.fn(),
  mouvementDeleteMany: vi.fn(),
  verifier: vi.fn(),
}))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/lait', () => ({ prochainNumeroLot: vi.fn(async () => 'L-2026-W44-01') }))
vi.mock('@/lib/comptabilite/verrou-reglements', () => ({ verrouillerReglements: vi.fn() }))
vi.mock('@/lib/elevage/bilan-lait', async (original) => ({
  ...(await original<typeof import('@/lib/elevage/bilan-lait')>()),
  verifierDisponibiliteLait: mocks.verifier,
}))
vi.mock('@/lib/prisma', () => {
  const tx = {
    blocageLot: { findMany: vi.fn().mockResolvedValue([]) },
    collecteLait: { findMany: mocks.collecteFindMany, updateMany: mocks.collecteUpdateMany },
    lotFromage: { create: mocks.lotCreate, findFirst: mocks.lotFindFirst, delete: mocks.lotDelete },
    mouvementFromage: { deleteMany: mocks.mouvementDeleteMany },
  }
  return { default: { $transaction: (fn: (t: unknown) => unknown) => fn(tx) } }
})

import { DELETE, POST } from './route'

const fabrication = (body: object) => POST(new NextRequest('http://localhost/api/elevage/lots-fromage', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ dateFabrication: '2026-11-01', typeFromage: 'Tomme', nbPieces: 1, poidsTotalKg: 1, ...body }),
}))
const collecte = (id: string, quantiteLitres: number, date = '2026-10-31T00:00:00Z') => ({ id, userId: 'u1', date: new Date(date), quantiteLitres, lotFromageId: null, ecarteAttente: false })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
  mocks.lotCreate.mockImplementation(async ({ data }: { data: object }) => ({ id: 'lot-1', ...data }))
  mocks.verifier.mockResolvedValue(null)
})

describe('POST /api/elevage/lots-fromage — volume des collectes', () => {
  it('refuse un volume déclaré inférieur aux collectes affectées', async () => {
    mocks.collecteFindMany.mockResolvedValue([collecte('c1', 10)])

    const res = await fabrication({ volumeLaitUtiliseL: 1, collecteIds: ['c1'] })

    expect(res.status).toBe(422)
    expect((await res.json()).error).toContain('(10 L)')
    expect(mocks.lotCreate).not.toHaveBeenCalled()
    expect(mocks.collecteUpdateMany).not.toHaveBeenCalled()
  })

  it('accepte la somme exacte des collectes, décimales comprises', async () => {
    mocks.collecteFindMany.mockResolvedValue([collecte('c1', 0.1), collecte('c2', 0.2), collecte('c3', 12.4)])

    const res = await fabrication({ volumeLaitUtiliseL: 12.7, collecteIds: ['c1', 'c2', 'c3'] })

    expect(res.status).toBe(201)
    expect(mocks.collecteUpdateMany).toHaveBeenCalledWith({ where: { id: { in: ['c1', 'c2', 'c3'] } }, data: { lotFromageId: 'lot-1' } })
  })

  it('garde le volume déclaré d’une fabrication saisie sans collecte (historique)', async () => {
    const res = await fabrication({ volumeLaitUtiliseL: 40 })

    expect(res.status).toBe(201)
    expect(mocks.collecteFindMany).not.toHaveBeenCalled()
    expect(mocks.lotCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ volumeLaitUtiliseL: 40 }) })
  })
})

describe('POST /api/elevage/lots-fromage — lait déjà vendu ou livré (bilan sur 7 jours)', () => {
  const alerte = {
    debut: '2026-10-26', fin: '2026-11-01', collecte: 20, ecarte: 0, livre: 0, venduCru: 20, transforme: 20,
    disponible: 20, sorties: 40, nonAffecte: -20, nbCollectes: 1, ventesHorsLitres: 0, depassement: 20, tolerance: 1,
  }

  it('compte chaque collecte à sa date et rend un 422 confirmable sans créer le lot', async () => {
    mocks.collecteFindMany.mockResolvedValue([collecte('c1', 20, '2026-11-01T00:00:00Z'), collecte('c2', 5, '2026-10-30T23:30:00Z')])
    mocks.verifier.mockResolvedValue(alerte)

    const res = await fabrication({ volumeLaitUtiliseL: 25, collecteIds: ['c1', 'c2'] })
    const json = await res.json()

    expect(res.status).toBe(422)
    expect(json.code).toBe('LAIT_INDISPONIBLE')
    expect(json.error).toContain('vendu cru 20 L, transformé 20 L')
    expect(mocks.verifier).toHaveBeenCalledWith(expect.anything(), 'u1', { ajout: [
      { jour: '2026-11-01', poste: 'transforme', litres: 20, consommeCollecte: true },
      { jour: '2026-10-31', poste: 'transforme', litres: 5, consommeCollecte: true },
    ] })
    expect(mocks.lotCreate).not.toHaveBeenCalled()
    expect(mocks.collecteUpdateMany).not.toHaveBeenCalled()
  })

  it('compte une fabrication sans collecte au jour de fabrication', async () => {
    await fabrication({ volumeLaitUtiliseL: 40 })
    expect(mocks.verifier).toHaveBeenCalledWith(expect.anything(), 'u1', { ajout: [{ jour: '2026-11-01', poste: 'transforme', litres: 40 }] })
  })

  it('crée le lot confirmé sans recontrôler', async () => {
    mocks.collecteFindMany.mockResolvedValue([collecte('c1', 20)])

    const res = await fabrication({ volumeLaitUtiliseL: 20, collecteIds: ['c1'], confirmerLaitIndisponible: true })

    expect(res.status).toBe(201)
    expect(mocks.verifier).not.toHaveBeenCalled()
    expect(mocks.lotCreate).toHaveBeenCalledWith({ data: expect.not.objectContaining({ confirmerLaitIndisponible: true }) })
  })
})

describe('POST /api/elevage/lots-fromage — date limite et fabrication (D247)', () => {
  it('refuse en 422 une DLUO antérieure à la fabrication, sans créer le lot', async () => {
    const res = await fabrication({ volumeLaitUtiliseL: 40, dluo: '2026-10-31' })

    expect(res.status).toBe(422)
    expect(await res.json()).toMatchObject({ champ: 'dluo', error: expect.stringContaining('précède la fabrication du 01/11/2026') })
    expect(mocks.lotCreate).not.toHaveBeenCalled()
  })

  it('accepte une DLUO le jour de la fabrication ou après', async () => {
    expect((await fabrication({ volumeLaitUtiliseL: 40, dluo: '2026-11-01' })).status).toBe(201)
    expect((await fabrication({ volumeLaitUtiliseL: 40, dluo: '2026-12-15' })).status).toBe(201)
  })

  // Revue du 2026-12-19 : la DLC d'un fromage frais était retirée sans erreur à
  // la création ; l'étiquette l'imprimait « à consommer de préférence ».
  it('écrit la DLC d’un fromage frais', async () => {
    const res = await fabrication({ volumeLaitUtiliseL: 40, dlc: '2026-11-15' })
    expect(res.status).toBe(201)
    expect(mocks.lotCreate.mock.calls.at(-1)?.[0].data).toMatchObject({ dlc: new Date('2026-11-15T00:00:00.000Z'), dluo: null })
  })

  it('refuse en 422 une DLC antérieure à la fabrication, sans lire les collectes ni créer le lot', async () => {
    const res = await fabrication({ volumeLaitUtiliseL: 10, collecteIds: ['c1'], dlc: '2026-10-31' })
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ champ: 'dlc', error: "DLC du 31/10/2026 : cette date précède la fabrication du 01/11/2026. Corrigez l'une des deux dates." })
    expect(mocks.collecteFindMany).not.toHaveBeenCalled()
    expect(mocks.lotCreate).not.toHaveBeenCalled()
  })

  it('accepte une DLC le jour même, sans date limite les deux colonnes restent vides, une date illisible est refusée', async () => {
    expect((await fabrication({ volumeLaitUtiliseL: 40, dlc: '2026-11-01' })).status).toBe(201)
    expect((await fabrication({ volumeLaitUtiliseL: 40 })).status).toBe(201)
    expect(mocks.lotCreate.mock.calls.at(-1)?.[0].data).toMatchObject({ dlc: null, dluo: null })
    const illisible = await fabrication({ volumeLaitUtiliseL: 40, dlc: 'pas-une-date' })
    expect(illisible.status).toBe(400)
    expect((await illisible.json()).error).toBe('Données invalides')
  })

  it('garde les ingrédients saisis, la mention par défaut de la base si le champ est absent, rien si vidé', async () => {
    expect((await fabrication({ volumeLaitUtiliseL: 4 })).status).toBe(201)
    expect(mocks.lotCreate.mock.calls.at(-1)![0].data).not.toHaveProperty('ingredients')
    await fabrication({ volumeLaitUtiliseL: 4, ingredients: 'jus de citron' })
    expect(mocks.lotCreate.mock.calls.at(-1)![0].data.ingredients).toBe('jus de citron')
    await fabrication({ volumeLaitUtiliseL: 4, ingredients: '' })
    expect(mocks.lotCreate.mock.calls.at(-1)![0].data.ingredients).toBeNull()
    expect((await fabrication({ volumeLaitUtiliseL: 4, ingredients: 'x'.repeat(301) })).status).toBe(400)
  })
})

// Revue du 2026-12-19 : le serveur créait une fabrication du 3 avec le lait du 5.
describe('POST /api/elevage/lots-fromage — chronologie traite / fabrication', () => {
  it('refuse une traite postérieure à la fabrication, sans créer de lot ni consommer la collecte', async () => {
    mocks.collecteFindMany.mockResolvedValue([collecte('c1', 10, '2026-11-03T00:00:00Z')])

    const res = await fabrication({ volumeLaitUtiliseL: 10, collecteIds: ['c1'] })

    expect(res.status).toBe(422)
    expect((await res.json()).error).toContain('Traite du 03/11/2026 postérieure à la fabrication du 01/11/2026')
    expect(mocks.lotCreate).not.toHaveBeenCalled()
    expect(mocks.collecteUpdateMany).not.toHaveBeenCalled()
  })

  it('accepte la traite du jour même et celle de la veille', async () => {
    mocks.collecteFindMany.mockResolvedValue([collecte('c1', 4, '2026-11-01T00:00:00Z'), collecte('c2', 6)])

    const res = await fabrication({ volumeLaitUtiliseL: 10, collecteIds: ['c1', 'c2'] })

    expect(res.status).toBe(201)
  })
})

// Revue du 2026-12-19 : une sortie de cave vide, acceptée jusque-là, empêchait
// ensuite de supprimer un lot saisi par erreur.
describe('DELETE /api/elevage/lots-fromage', () => {
  const supprimer = () => DELETE(new NextRequest('http://localhost/api/elevage/lots-fromage?id=lot-1', { method: 'DELETE' }))

  it('supprime un lot dont les seules sorties sont vides, et libère ses traites', async () => {
    mocks.lotFindFirst.mockResolvedValue({ id: 'lot-1', _count: { ventesProduit: 0, mouvements: 0 } })
    expect((await supprimer()).status).toBe(200)
    expect(mocks.lotFindFirst.mock.calls[0][0].include._count.select.mouvements).toEqual({ where: { NOT: { nbPieces: 0, poidsKg: 0 } } })
    expect(mocks.collecteUpdateMany).toHaveBeenCalledWith({ where: { lotFromageId: 'lot-1', userId: 'u1' }, data: { lotFromageId: null } })
    expect(mocks.mouvementDeleteMany).toHaveBeenCalledWith({ where: { lotFromageId: 'lot-1', userId: 'u1', nbPieces: 0, poidsKg: 0 } })
    expect(mocks.lotDelete).toHaveBeenCalledWith({ where: { id: 'lot-1' } })
  })

  it.each([
    ['vendu', { ventesProduit: 1, mouvements: 0 }],
    ['sorti de la cave', { ventesProduit: 0, mouvements: 2 }],
  ])('refuse un lot %s, sans rien effacer', async (_cas, _count) => {
    mocks.lotFindFirst.mockResolvedValue({ id: 'lot-1', _count })
    const reponse = await supprimer()
    expect(reponse.status).toBe(409)
    expect((await reponse.json()).error).toContain('traçabilité')
    expect(mocks.lotDelete).not.toHaveBeenCalled()
    expect(mocks.mouvementDeleteMany).not.toHaveBeenCalled()
  })

  it('ne trouve pas le lot d’un autre compte', async () => {
    mocks.lotFindFirst.mockResolvedValue(null)
    expect((await supprimer()).status).toBe(404)
  })
})

describe('POST /api/elevage/lots-fromage : fabrication future (FB-52QCNC)', () => {
  it('refuse une fabrication datée de la semaine suivante, sans créer le lot', async () => {
    const res = await fabrication({ volumeLaitUtiliseL: 10, dateFabrication: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10) })
    expect(res.status).toBe(422)
    expect(await res.json()).toMatchObject({ champ: 'dateFabrication' })
    expect(mocks.lotCreate).not.toHaveBeenCalled()
  })
})
