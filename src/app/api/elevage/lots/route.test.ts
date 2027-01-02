import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  createDepenseFromLotAnimaux: vi.fn(),
  lotFindFirst: vi.fn(),
  lotUpdate: vi.fn(),
  especeFindUnique: vi.fn(),
  especeFindFirst: vi.fn(),
  isOwnedParcelle: vi.fn(),
  animalFindMany: vi.fn(),
  animalUpdateMany: vi.fn(),
  createDepenseFromAchatAnimal: vi.fn(),
  reconstituerEffectifsLots: vi.fn(),
  lotFindMany: vi.fn(),
  lotFindUniqueOrThrow: vi.fn(),
}))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/elevage/animal-lot', () => ({ isOwnedParcelle: mocks.isOwnedParcelle, animauxSortisInclusDansLot: async () => [], animauxSelonPrixDuLot: async () => [] }))
vi.mock('@/lib/elevage/effectif', () => ({ reconstituerEffectifsLots: mocks.reconstituerEffectifsLots }))
// Le journal d'effectif se relit en base : ses refus sont exercés sur PostgreSQL (`avant-entree.postgres.integration`).
vi.mock('@/lib/elevage/effectif-au-jour.server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/elevage/effectif-au-jour.server')>()),
  surveillerSolde: async () => async () => {},
}))
vi.mock('@/lib/elevage/pondeuses', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/elevage/pondeuses')>()),
  calculerTetesNonPondeuses: vi.fn().mockResolvedValue(new Map()),
}))
vi.mock('@/lib/auto-compta', () => ({
  createDepenseFromLotAnimaux: mocks.createDepenseFromLotAnimaux,
  createDepenseFromAchatAnimal: mocks.createDepenseFromAchatAnimal,
  deleteAutoEntry: vi.fn(),
}))
vi.mock('@/lib/prisma', () => ({
  default: {
    $transaction: (callback: (tx: unknown) => unknown) => callback({
      $executeRaw: vi.fn(), $queryRaw: vi.fn(),
      productionOeuf: { findMany: async () => [] }, collecteLait: { findMany: async () => [] }, productionRuche: { findMany: async () => [] }, consommationAliment: { findMany: async () => [] }, abattage: { findMany: async () => [] },
      lotAnimaux: { update: mocks.lotUpdate, findUniqueOrThrow: mocks.lotFindUniqueOrThrow },
      mouvementCheptel: { create: vi.fn() }, mouvementEffectifLot: { findMany: async () => [] },
      animal: { findMany: mocks.animalFindMany, updateMany: mocks.animalUpdateMany },
    }),
    lotAnimaux: { findFirst: mocks.lotFindFirst, update: mocks.lotUpdate, findMany: mocks.lotFindMany },
    especeAnimale: { findUnique: mocks.especeFindUnique, findFirst: mocks.especeFindFirst },
  },
}))

import { GET, PATCH, POST } from './route'

const request = (body: object) => new NextRequest('http://localhost/api/elevage/lots', {
  method: 'PATCH',
  body: JSON.stringify(body),
  headers: { 'content-type': 'application/json' },
})

describe('PATCH /api/elevage/lots (édition complète + resync compta)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'user-1' } } })
    mocks.lotFindFirst.mockResolvedValue({ id: 5, userId: 'user-1', parcelleGeoId: null })
    mocks.lotUpdate.mockResolvedValue({ id: 5, nom: 'Poules', prixAchatTotal: 0, dateArrivee: null })
    mocks.lotFindUniqueOrThrow.mockImplementation(() => mocks.lotFindFirst())
    mocks.animalFindMany.mockResolvedValue([])
  })

  it('applique prixAchatTotal (0 compris) et resynchronise la dépense d’achat', async () => {
    const res = await PATCH(request({ id: 5, prixAchatTotal: 0, nom: 'Poules' }))

    expect(res.status).toBe(200)
    expect(mocks.lotUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ prixAchatTotal: 0, nom: 'Poules' }) })
    )
    expect(mocks.createDepenseFromLotAnimaux).toHaveBeenCalledTimes(1)
  })

  it("rend l'espèce retirée du partage par son auteur sans ses notes ni son prix", async () => {
    const especeAnimale = { id: 'chevre', nom: 'Chèvre', userId: 'autre', partageCommunaute: false, production: 'lait', description: 'Notes', prixAchat: 30 }
    mocks.lotUpdate.mockResolvedValue({ id: 5, nom: 'Chèvres', prixAchatTotal: 0, dateArrivee: null, especeAnimale })

    const { data } = await (await PATCH(request({ id: 5, nom: 'Chèvres' }))).json()

    expect(data.especeAnimale).toEqual({ id: 'chevre', nom: 'Chèvre', userId: 'communaute', production: 'lait' })
  })

  // Audit 2026-10-19 — le PATCH ne vérifiait que l'existence de l'espèce : la
  // fiche privée d'un autre compte passait.
  it('refuse une espèce animale invisible du compte en nommant le champ', async () => {
    mocks.lotFindFirst.mockResolvedValue({ id: 5, userId: 'user-1', parcelleGeoId: null, especeAnimaleId: 'poule' })
    mocks.especeFindFirst.mockResolvedValueOnce(null)

    const res = await PATCH(request({ id: 5, especeAnimaleId: 'espece-privee-autre' }))

    expect(res.status).toBe(400)
    expect((await res.json()).champ).toBe('especeAnimaleId')
    expect(mocks.especeFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'espece-privee-autre' }),
    }))
    expect(mocks.lotUpdate).not.toHaveBeenCalled()
  })

  it("refuse une arrivée datée d'avance, à la création comme à la correction ; un lot déjà daté ainsi reste modifiable", async () => {
    const dateArrivee = new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10)
    const creation = await POST(new NextRequest('http://localhost/api/elevage/lots', { method: 'POST', body: JSON.stringify({ especeAnimaleId: 'poule', dateArrivee, quantiteInitiale: 20 }) }))
    for (const res of [creation, await PATCH(request({ id: 5, dateArrivee }))]) {
      expect(res.status).toBe(422)
      expect(await res.json()).toMatchObject({ champ: 'dateArrivee', error: expect.stringContaining("au plus tard aujourd'hui") })
    }
    expect(mocks.lotUpdate).not.toHaveBeenCalled()
    mocks.lotFindFirst.mockResolvedValue({ id: 5, userId: 'user-1', parcelleGeoId: null, dateArrivee: new Date(`${dateArrivee}T00:00:00.000Z`) })
    expect((await PATCH(request({ id: 5, dateArrivee, nom: 'Poules' }))).status).toBe(200)
  })

  it('rejette une date d’arrivée hors bornes (faute d’année type 0204)', async () => {
    const res = await PATCH(request({ id: 5, dateArrivee: '0204-06-03' }))

    expect(res.status).toBe(400)
    expect(mocks.lotUpdate).not.toHaveBeenCalled()
  })
})

// Ticket cms1vdxcj — clôture d'un lot refusée tant que l'effectif reconstitué
// n'est pas soldé (registre cohérent), sauf forcerCloture explicite.
describe('PATCH /api/elevage/lots (correction de la quantité à l’arrivée)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'user-1' } } })
    mocks.lotUpdate.mockResolvedValue({ id: 5, nom: 'Poules', prixAchatTotal: null, dateArrivee: null })
    mocks.animalFindMany.mockResolvedValue([])
  })

  it('déplace le compteur des têtes présentes du même écart, relu sous verrou', async () => {
    // Lot saisi à 30 au lieu de 50 ; entre la lecture et la transaction, un
    // abattage a retiré 2 têtes (compteur 28).
    mocks.lotFindFirst.mockResolvedValue({ id: 5, userId: 'user-1', parcelleGeoId: null, quantiteInitiale: 30, quantiteActuelle: 30 })
    mocks.lotFindUniqueOrThrow.mockResolvedValue({ quantiteInitiale: 30, quantiteActuelle: 28 })

    const response = await PATCH(request({ id: 5, quantiteInitiale: 50 }))

    expect(response.status).toBe(200)
    expect(mocks.lotUpdate.mock.calls[0][0].data).toMatchObject({ quantiteInitiale: 50, quantiteActuelle: 48 })
  })

  it('corrige aussi à la baisse sans passer sous zéro', async () => {
    mocks.lotFindFirst.mockResolvedValue({ id: 5, userId: 'user-1', parcelleGeoId: null, quantiteInitiale: 50, quantiteActuelle: 3 })
    mocks.lotFindUniqueOrThrow.mockResolvedValue({ quantiteInitiale: 50, quantiteActuelle: 3 })

    await PATCH(request({ id: 5, quantiteInitiale: 44 }))

    expect(mocks.lotUpdate.mock.calls[0][0].data).toMatchObject({ quantiteInitiale: 44, quantiteActuelle: 0 })
  })

  it('laisse le compteur quand il est fourni ou que la quantité ne change pas', async () => {
    mocks.lotFindFirst.mockResolvedValue({ id: 5, userId: 'user-1', parcelleGeoId: null, quantiteInitiale: 30, quantiteActuelle: 20 })

    await PATCH(request({ id: 5, quantiteInitiale: 30, notes: 'x' }))
    expect(mocks.lotUpdate.mock.calls[0][0].data.quantiteActuelle).toBeUndefined()

    await PATCH(request({ id: 5, quantiteInitiale: 40, quantiteActuelle: 25 }))
    expect(mocks.lotUpdate.mock.calls[1][0].data).toMatchObject({ quantiteInitiale: 40, quantiteActuelle: 25 })
    expect(mocks.lotFindUniqueOrThrow).not.toHaveBeenCalled()
  })
})

describe('PATCH /api/elevage/lots (clôture vs effectif restant)', () => {
  const lotExistant = {
    id: 5, userId: 'user-1', parcelleGeoId: null,
    statut: 'actif', quantiteInitiale: 10, quantiteActuelle: 3,
  }
  const effectifMap = (effectifCalcule: number) => new Map([[5, {
    naissancesVivantes: 0, abattagesTotal: 0, effectifCalcule, nominatifsActifs: 0,
  }]])

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'user-1' } } })
    mocks.lotFindFirst.mockResolvedValue(lotExistant)
    mocks.lotFindUniqueOrThrow.mockResolvedValue(lotExistant)
    mocks.lotUpdate.mockResolvedValue({ ...lotExistant, statut: 'termine' })
    mocks.animalFindMany.mockResolvedValue([])
  })

  it('refuse (409 LOT_NON_SOLDE) la clôture quand il reste des têtes', async () => {
    mocks.reconstituerEffectifsLots.mockResolvedValue(effectifMap(3))

    const res = await PATCH(request({ id: 5, statut: 'termine' }))
    const body = await res.json()

    expect(res.status).toBe(409)
    expect(body.code).toBe('LOT_NON_SOLDE')
    expect(body.effectifRestant).toBe(3)
    expect(body.error).toContain('3 têtes')
    expect(mocks.lotUpdate).not.toHaveBeenCalled()
  })

  // Fiche du 2027-01-02 : un accord donné pour douze pondeuses en sortait dix-sept.
  it('l’accord vaut pour les têtes qu’il a montrées, et n’emporte pas un animal présent sous sa fiche', async () => {
    const forcer = async (effectifConfirme: number) => PATCH(request({ id: 5, statut: 'termine', forcerCloture: true, effectifConfirme }))
    mocks.reconstituerEffectifsLots.mockResolvedValue(effectifMap(17))
    const refus = await forcer(12)
    expect([refus.status, await refus.json()]).toEqual([409, expect.objectContaining({ code: 'LOT_NON_SOLDE', effectifRestant: 17, nominatifsActifs: 0 })])
    mocks.reconstituerEffectifsLots.mockResolvedValue(new Map([[5, { effectifCalcule: 17, nominatifsActifs: 1 }]]))
    expect((await forcer(17)).status).toBe(409)
    expect(mocks.lotUpdate).not.toHaveBeenCalled()
    mocks.reconstituerEffectifsLots.mockResolvedValue(effectifMap(17))
    expect((await forcer(17)).status).toBe(200)
    // Tout est sorti entre-temps : il n'y a plus rien à confirmer.
    mocks.reconstituerEffectifsLots.mockResolvedValue(effectifMap(0))
    expect((await forcer(12)).status).toBe(200)
  })

  it('accepte la clôture quand l’effectif reconstitué est à 0', async () => {
    mocks.reconstituerEffectifsLots.mockResolvedValue(effectifMap(0))

    const res = await PATCH(request({ id: 5, statut: 'termine' }))

    expect(res.status).toBe(200)
    expect(mocks.lotUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ statut: 'termine' }) })
    )
  })

  it('accepte la clôture forcée (forcerCloture: true) malgré un effectif > 0', async () => {
    mocks.reconstituerEffectifsLots.mockResolvedValue(effectifMap(3))

    const res = await PATCH(request({ id: 5, statut: 'reforme', forcerCloture: true }))

    expect(res.status).toBe(200)
    expect(mocks.reconstituerEffectifsLots).not.toHaveBeenCalled()
    expect(mocks.lotUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ statut: 'reforme' }) })
    )
  })
})

// Revue 2026-10-20 — l'écran d'abattage de lot affichait « N restants » et
// bornait la saisie sur le compteur stocké. La route sert désormais la part
// collective reconstituée (plafond de POST /api/elevage/abattages) et le
// nombre de fiches actives rattachées, que l'écran lit sans recalculer.
describe('GET /api/elevage/lots — part collective servie à l’écran', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'user-1' } } })
  })

  it('sert effectifCalcule, nominatifsActifs et effectifCollectif de la reconstitution', async () => {
    const espece = { id: 'pintade', nom: 'Pintade perle', production: 'mixte', dureeElevage: 150 }
    mocks.lotFindMany.mockResolvedValue([
      { id: 71, quantiteInitiale: 2, quantiteActuelle: 5, especeAnimale: espece },
      { id: 73, quantiteInitiale: 4, quantiteActuelle: 3, especeAnimale: espece },
    ])
    mocks.reconstituerEffectifsLots.mockResolvedValue(new Map([
      [71, { effectifCalcule: 4, nominatifsActifs: 0, effectifCollectif: 4, naissancesVivantes: 3, abattagesTotal: 0 }],
      [73, { effectifCalcule: 4, nominatifsActifs: 1, effectifCollectif: 3, naissancesVivantes: 0, abattagesTotal: 0 }],
    ]))

    const res = await GET(new NextRequest('http://localhost/api/elevage/lots'))
    const { data } = await res.json()

    expect(res.status).toBe(200)
    expect(data.map((l: { id: number; quantiteActuelle: number; effectifCalcule: number; nominatifsActifs: number; effectifCollectif: number }) =>
      [l.id, l.quantiteActuelle, l.effectifCalcule, l.nominatifsActifs, l.effectifCollectif])).toEqual([
      [71, 5, 4, 0, 4],
      [73, 3, 4, 1, 3],
    ])
  })
})
