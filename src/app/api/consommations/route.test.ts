/**
 * QA cmvgef6ou (2026-10-20) — Stocks > Consommations > Nouvelle sortie : un
 * stock de 19 tiges de dahlia était proposé « 19.0 kg ». La sortie se compte
 * dans l'unité du stock de l'espèce ; corps rejoués tels que
 * `ConsommationsTab` les envoie. Seuls les accès Prisma sont simulés : le
 * stock net (`calculerStocksNet`) et la règle (`preparerSortieStock`) sont
 * les vrais.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  especeFindFirst: vi.fn(),
  especeFindMany: vi.fn(),
  userStockEspeceFindMany: vi.fn(),
  produitBoutiqueFindMany: vi.fn(),
  recolteFindMany: vi.fn(),
  consommationCreate: vi.fn(),
  consommationFindMany: vi.fn(),
  mouvementStockCommercialFindMany: vi.fn(),
  mouvementSourceStockRecolteFindMany: vi.fn(),
  recolteUpdate: vi.fn(),
  recolteCreate: vi.fn(),
  consommationUpdate: vi.fn(),
  consommationFindUniqueOrThrow: vi.fn(),
  destinationFindUnique: vi.fn(),
}))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/prisma', () => {
  const db: Record<string, unknown> = {
    blocageLot: { findMany: vi.fn().mockResolvedValue([]) },
    espece: { findFirst: mocks.especeFindFirst, findMany: mocks.especeFindMany },
    userStockEspece: { findMany: mocks.userStockEspeceFindMany },
    produitBoutique: { findMany: mocks.produitBoutiqueFindMany },
    recolte: { findMany: mocks.recolteFindMany, update: mocks.recolteUpdate, create: mocks.recolteCreate },
    commandeClient: { count: async () => 0 },
    consommation: {
      create: mocks.consommationCreate, findMany: mocks.consommationFindMany,
      update: mocks.consommationUpdate, findUniqueOrThrow: mocks.consommationFindUniqueOrThrow,
    },
    destination: { findUnique: mocks.destinationFindUnique },
    // Sorties commerciales (livraisons, factures directes) que le stock net retranche.
    mouvementStockCommercial: { findMany: mocks.mouvementStockCommercialFindMany },
    mouvementSourceStockRecolte: { findMany: mocks.mouvementSourceStockRecolteFindMany },
    // Réservations de la caisse de marché (version privée de `quantitesCaisse`) : aucune.
    caisseAffectation: { findMany: vi.fn(async () => []) },
    $executeRaw: vi.fn(async () => 1),
    $queryRaw: vi.fn(async () => []),
  }
  db.$transaction = async (fn: (tx: unknown) => unknown) => fn(db)
  return { default: db }
})

import { GET, POST } from './route'
import { appliquerSurcharges } from '@/lib/recolte/rendement-effectif'
import { uniteSortieAffichee } from '@/lib/stocks/unite-sortie'

const VISIBLE_U1 = { OR: [{ userId: null }, { partageCommunaute: true }, { userId: 'u1' }] }

/** Catalogue : Dahlia compté en tiges, Tomate pesée. */
const CATALOGUE: Record<string, { rendement: number; uniteRendement: string }> = {
  Dahlia: { rendement: 20, uniteRendement: 'tiges_m2' },
  Tomate: { rendement: 4, uniteRendement: 'kg_m2' },
}

/** Surcharges de la ferme (`UserStockEspece` avec rendement ou unité). */
let surcharges: Array<{ especeId: string; rendement: number | null; uniteRendement: string | null }> = []

const post = (body: object) =>
  new NextRequest('http://localhost/api/consommations', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })

beforeEach(() => {
  vi.clearAllMocks()
  surcharges = []
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
  mocks.especeFindFirst.mockImplementation(async ({ where }: { where: { AND: [{ id: string }] } }) => ({
    id: where.AND[0].id,
    nom: where.AND[0].id,
  }))
  mocks.especeFindMany.mockImplementation(
    async (args: { where: { id?: { in?: string[] } }; select?: Record<string, boolean> }) =>
      args.select?.uniteRendement
        ? (args.where.id?.in ?? []).map((id) => ({ id, ...(CATALOGUE[id] ?? CATALOGUE.Tomate) }))
        : [], // espèces ayant récoltes ou sorties : aucune par défaut
  )
  // 1er usage : stocks de la ferme ; 2e : surcharges de rendement (where.OR).
  mocks.userStockEspeceFindMany.mockImplementation(async (args: { where: { OR?: unknown } }) =>
    args.where.OR ? surcharges : [],
  )
  mocks.produitBoutiqueFindMany.mockResolvedValue([])
  mocks.recolteFindMany.mockResolvedValue([])
  mocks.consommationFindMany.mockResolvedValue([])
  mocks.mouvementStockCommercialFindMany.mockResolvedValue([])
  mocks.mouvementSourceStockRecolteFindMany.mockResolvedValue([])
  let creee: Record<string, unknown> = {}
  mocks.consommationCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
    creee = { id: 9, ...data }
    return { id: 9 }
  })
  mocks.consommationUpdate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
    creee = { ...creee, ...data }
    return creee
  })
  mocks.consommationFindUniqueOrThrow.mockImplementation(async () => ({
    ...creee,
    espece: { id: creee.especeId, nom: creee.especeId, couleur: null, prixKg: null },
    destination: null,
  }))
  mocks.destinationFindUnique.mockImplementation(async ({ where }: { where: { id: string } }) => ({ id: where.id }))
  mocks.recolteCreate.mockImplementation(async () => ({ id: 500 }))
  mocks.recolteUpdate.mockImplementation(async () => ({}))
})

/**
 * L4.1 : une sortie doit être couverte par les lots. Ces scénarios portent sur
 * l'unité : chaque espèce a un lot libre assez grand, dans l'unité demandée.
 */
function lotsSuffisants() {
  // La requête des lots à sortir (`sortirParLots`) lit `createdAt` ; le calcul du stock, non.
  mocks.recolteFindMany.mockImplementation(async ({ where, select }: { where: Record<string, unknown>; select?: Record<string, boolean> }) =>
    select?.createdAt
      ? [{ id: 77, quantite: 100, unite: typeof where.unite === 'string' ? where.unite : 'kg', date: new Date('2026-01-10T00:00:00.000Z'),
          cultureId: 3, especeId: where.especeId, datePeremption: null, statutBioSnapshot: null, notes: null,
          createdAt: new Date('2026-01-10T08:00:00.000Z'), stockDisponibleCommercial: null }]
      : [])
}

describe('POST /api/consommations — sortie non couverte par les lots (L4.1)', () => {
  it('refuse en 409 en disant ce qui peut sortir, sans rien garder', async () => {
    const res = await POST(post({ especeId: 'Tomate', quantite: 2, unite: 'kg' }))
    expect(res.status).toBe(409)
    const corps = await res.json()
    expect(corps.error).toMatch(/^Stock insuffisant dans les lots de récolte : 0 kg peut sortir/)
    expect(corps.champ).toBe('quantite')
    expect(mocks.consommationUpdate).not.toHaveBeenCalled()
  })
})

describe('POST /api/consommations — unité du stock', () => {
  beforeEach(lotsSuffisants)

  it("enregistre 1 tige de dahlia avec son unité figée, sans conversion", async () => {
    // Corps exact de l'écran : JSON.stringify retire les champs undefined.
    const res = await POST(post({ especeId: 'Dahlia', quantite: 1, unite: 'tige' }))

    expect(res.status).toBe(201)
    const corps = await res.json()
    expect(corps.unite).toBe('tige')
    expect(corps.quantite).toBe(1)
    const data = mocks.consommationCreate.mock.calls[0][0].data
    expect(data).toMatchObject({ especeId: 'Dahlia', quantite: 1, userId: 'u1' })
    expect(data).toHaveProperty('unite', 'tige')
    // Espèce lue dans le référentiel visible du compte.
    expect(mocks.especeFindFirst).toHaveBeenCalledWith({
      where: { AND: [{ id: 'Dahlia' }, VISIBLE_U1] },
      select: { id: true, nom: true },
    })
  })

  it('refuse une sortie affichée en kg sur un stock de tiges, en nommant le champ', async () => {
    const res = await POST(post({ especeId: 'Dahlia', quantite: 1, unite: 'kg' }))

    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe(
      'Données invalides — unite : le stock de Dahlia se compte en tiges, pas en kg. Saisissez la sortie en tiges.',
    )
    expect(mocks.consommationCreate).not.toHaveBeenCalled()
  })

  it('refuse une fraction de tige', async () => {
    const res = await POST(post({ especeId: 'Dahlia', quantite: 1.5, unite: 'tige' }))

    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Données invalides — quantite : un nombre entier de tiges est attendu.')
    expect(mocks.consommationCreate).not.toHaveBeenCalled()
  })

  it('accepte des kilos décimaux sur une espèce pesée', async () => {
    const res = await POST(post({ especeId: 'Tomate', quantite: 0.5, unite: 'kg', prix: 2 }))

    expect(res.status).toBe(201)
    expect((await res.json()).unite).toBe('kg')
  })

  it("la surcharge de la ferme fixe l'unité d'une espèce du catalogue pesée", async () => {
    surcharges = [{ especeId: 'Tomate', rendement: null, uniteRendement: 'pieces_m2' }]

    const res = await POST(post({ especeId: 'Tomate', quantite: 3, unite: 'piece' }))

    expect(res.status).toBe(201)
    expect((await res.json()).unite).toBe('piece')
  })

  it("répond 404 sur une espèce que le compte ne voit pas", async () => {
    mocks.especeFindFirst.mockResolvedValue(null)

    const res = await POST(post({ especeId: 'cmespeceautrecompte000000', quantite: 1 }))

    expect(res.status).toBe(404)
    expect(mocks.consommationCreate).not.toHaveBeenCalled()
  })

  it('un refus de schéma nomme son champ', async () => {
    const res = await POST(post({ especeId: 'Dahlia', quantite: 1, unite: 'litre' }))

    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/^Données invalides — unite : /)
  })

  // Fiche du 2026-12-31 : un don daté du « 29 février 2026 » était lu au 1er mars et prélevait un lot récolté en mars.
  it('refuse un jour qui n’existe pas, avant de choisir un lot', async () => {
    for (const date of ['2026-02-29', '2026-04-31', '2026-02-30T10:00:00.000Z']) {
      const res = await POST(post({ especeId: 'Dahlia', quantite: 1, unite: 'tige', date }))
      expect(res.status, date).toBe(400)
      expect((await res.json()).error, date).toBe('Données invalides — date : Ce jour n’existe pas au calendrier : vérifiez la date.')
    }
    expect(mocks.recolteFindMany).not.toHaveBeenCalled()
    expect(mocks.consommationCreate).not.toHaveBeenCalled()
  })
})

/**
 * Revue du 2026-10-20 : une espèce du catalogue comptée en tiges, jamais
 * récoltée ni inventoriée, n'a pas d'entrée dans `stocksNet`. L'écran
 * affichait kg, la route refusait « en tiges », le rechargement redonnait kg.
 * L'écran prend désormais, sans stock, l'unité effective servie par
 * `/api/especes` (`appliquerSurcharges`) : on rejoue sa lecture.
 */
describe('POST /api/consommations — sortie peut-être déjà comptée (décision B du 2026-11-25)', () => {
  beforeEach(lotsSuffisants)

  it('signale une sortie datée du jour du dernier comptage ou d’avant, sans la refuser', async () => {
    mocks.userStockEspeceFindMany.mockImplementation(async (args: { where: { OR?: unknown; dateInventaire?: unknown } }) =>
      args.where.dateInventaire ? [{ especeId: 'Tomate', dateInventaire: new Date('2026-11-18T09:00:00.000Z') }] : [])
    const avant = await POST(post({ especeId: 'Tomate', quantite: 1, unite: 'kg', date: '2026-11-17' }))
    expect(avant.status).toBe(201)
    expect((await avant.json()).avertissementComptage).toBe(
      'Le stock de Tomate a été compté le 18/11/2026 : ce comptage a peut-être déjà tenu compte de cette sortie. Si elle avait déjà eu lieu, recomptez le stock de l’espèce.')
    const apres = await POST(post({ especeId: 'Tomate', quantite: 1, unite: 'kg', date: '2026-11-19' }))
    expect(apres.status).toBe(201)
    expect((await apres.json()).avertissementComptage).toBeUndefined()
  })
})

describe('espèce sans stock enregistré : écran et route disent la même unité', () => {
  beforeEach(lotsSuffisants)
  async function uniteAfficheeParLEcran(especeId: string) {
    // 1. Ce que l'écran charge (fetchData) : sorties et stocks nets...
    const lecture = await (await GET(new NextRequest('http://localhost/api/consommations'))).json()
    // ... et les espèces telles que /api/especes les sert.
    const especes = appliquerSurcharges(
      [{ id: especeId, ...CATALOGUE[especeId] }],
      new Map(surcharges.map((s) => [s.especeId, s])),
    )
    return {
      stockConnu: especeId in lecture.stocksNet,
      unite: uniteSortieAffichee(lecture.stocksNet[especeId], especes[0]),
    }
  }

  it('dahlia du catalogue jamais récolté : « tiges » affiché, sortie acceptée', async () => {
    const { stockConnu, unite } = await uniteAfficheeParLEcran('Dahlia')
    expect(stockConnu).toBe(false)

    // 2. Corps exact de ConsommationsTab.handleSubmit (10 tiges données).
    const res = await POST(post({ especeId: 'Dahlia', quantite: 10, unite }))

    expect({ unite, status: res.status }).toEqual({ unite: 'tige', status: 201 })
  })

  it('espèce pesée au catalogue que la ferme compte en bottes : « bottes » des deux côtés', async () => {
    surcharges = [{ especeId: 'Tomate', rendement: null, uniteRendement: 'bottes_m2' }]

    const { unite } = await uniteAfficheeParLEcran('Tomate')
    const res = await POST(post({ especeId: 'Tomate', quantite: 4, unite }))

    expect({ unite, status: res.status }).toEqual({ unite: 'botte', status: 201 })
  })
})

describe('GET /api/consommations — unité de chaque sortie', () => {
  it("conserve les unités enregistrées et interprète NULL en kg", async () => {
    mocks.consommationFindMany.mockImplementation(async (args: { where: { especeId?: string } }) =>
      args.where.especeId
        ? [{ quantite: args.where.especeId === 'Dahlia' ? 1 : 0.5, unite: args.where.especeId === 'Dahlia' ? 'tige' : null }] // sorties retranchées par le stock net
        : [
            { id: 1, especeId: 'Dahlia', quantite: 1, unite: 'tige' },
            { id: 3, especeId: 'Dahlia', quantite: 2.5, unite: 'kg' },
            { id: 4, especeId: 'Dahlia', quantite: 0.5, unite: null },
            { id: 2, especeId: 'Tomate', quantite: 0.5 },
          ],
    )
    mocks.especeFindMany.mockImplementation(
      async (args: { where: { id?: { in?: string[] } }; select?: Record<string, boolean> }) =>
        args.select?.uniteRendement
          ? (args.where.id?.in ?? []).map((id) => ({ id, ...CATALOGUE[id] }))
          : [{ id: 'Dahlia' }, { id: 'Tomate' }],
    )
    // Lots en stock après les sorties : le stock est la somme de leurs restes.
    mocks.recolteFindMany.mockResolvedValue([
      { especeId: 'Dahlia', quantite: 10, unite: 'tige', stockDisponibleCommercial: null },
      { especeId: 'Dahlia', quantite: 8, unite: 'tige', stockDisponibleCommercial: null },
      { especeId: 'Tomate', quantite: 4.5, unite: null, stockDisponibleCommercial: null },
    ])

    const res = await GET(new NextRequest('http://localhost/api/consommations'))

    const corps = await res.json()
    // Aucun écran ne lit le prix de l'espèce : il ne sort pas d'une fiche retirée du partage.
    const liste = mocks.consommationFindMany.mock.calls.map(([args]) => args).find((args) => args.include)
    expect(liste.include.espece.select).toEqual({ id: true, nom: true, couleur: true })
    expect(corps.consommations.map((c: { unite: string }) => c.unite)).toEqual(['tige', 'kg', 'kg', 'kg'])
    expect(corps.stocksNet.Dahlia).toMatchObject({ unite: 'tige', stockNet: 18 })
    expect(corps.stocksNet.Tomate).toMatchObject({ unite: 'kg', stockNet: 4.5 })
  })

  // Revue du 2026-12-19 : une perte prise sur le reste d'un bon de
  // livraison sort par le journal ; la liste affichait 0 lot.
  it("compte les lots pris par le journal avec ceux que la sortie porte", async () => {
    mocks.consommationFindMany.mockImplementation(async (args: { include?: unknown }) => args.include
      ? [
          { id: 1, especeId: 'Tomate', quantite: 2, unite: 'kg', _count: { lots: 0 } },
          { id: 12, especeId: 'Tomate', quantite: 3, unite: 'kg', _count: { lots: 2 } },
          { id: 3, especeId: 'Tomate', quantite: 1, unite: 'kg', _count: { lots: 1 } },
        ]
      : [])
    mocks.mouvementStockCommercialFindMany.mockImplementation(async (args: { where: { userId: string; cleIdempotence?: { startsWith: string } } }) =>
      args.where.cleIdempotence?.startsWith === 'consommation:' && args.where.userId === 'u1'
        // La sortie 99 n'est pas dans la période lue ; un comptage n'est pas une sortie.
        ? ['consommation:1:lot:40', 'consommation:12:lot:40', 'consommation:12:lot:41', 'consommation:99:lot:40', 'comptage:3:lot:40'].map((cleIdempotence) => ({ cleIdempotence }))
        : [])

    const corps = await (await GET(new NextRequest('http://localhost/api/consommations'))).json()

    expect(corps.consommations.map((c: { id: number; _count: { lots: number } }) => [c.id, c._count.lots])).toEqual([[1, 1], [12, 4], [3, 1]])
  })
})
