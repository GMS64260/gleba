/**
 * POST /api/cultures/[id]/annuler-recolte — revue du 2026-11-04.
 *
 * La page Tâches supprimait les lots en stock AVANT de se voir refuser
 * l'annulation : les lots disparaissaient sous un « Annulation refusée ».
 * La route décide tout avant d'écrire.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  commandeQuiAttend: vi.fn(async (): Promise<{ clientNom: string } | null> => null),
  requireAuthApi: vi.fn(),
  cultureFindFirst: vi.fn(),
  cultureLue: vi.fn(),
  cultureUpdate: vi.fn(),
  recolteFindMany: vi.fn(),
  recolteDelete: vi.fn(),
  verrou: vi.fn(),
  verrouCultures: vi.fn(async () => [{ id: 42 }]),
  deleteAutoEntry: vi.fn(),
  invalidateKpi: vi.fn(),
}))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/exploitation/garde-session', () => ({ refusSiLectureSeule: () => null }))
vi.mock('@/lib/commercial/verrou-lot', () => ({ verrouillerRecolteLibre: mocks.verrou }))
vi.mock('@/lib/commandes/lot-reserve', async (original) => ({ ...(await original<typeof import('@/lib/commandes/lot-reserve')>()), commandeQuiAttend: mocks.commandeQuiAttend }))
vi.mock('@/lib/auto-compta', () => ({ deleteAutoEntry: mocks.deleteAutoEntry }))
vi.mock('@/lib/kpi', () => ({ invalidateKpi: mocks.invalidateKpi }))
vi.mock('@/lib/prisma', () => ({
  default: {
    culture: { findFirst: mocks.cultureLue },
    $transaction: (callback: (tx: unknown) => unknown) => callback({
      culture: { findFirst: mocks.cultureFindFirst, update: mocks.cultureUpdate },
      recolte: { findMany: mocks.recolteFindMany, delete: mocks.recolteDelete },
      // Verrou commun des étapes (contre-revue adverse 2), pris avant toute lecture.
      $queryRaw: mocks.verrouCultures,
    }),
  },
}))

import { GET, POST } from './route'
import { vueCulture } from '@/lib/api/etat-vu'
import { ErreurCommerciale } from '@/lib/commercial/regles'

const annuler = () => POST(
  new NextRequest('http://localhost/api/cultures/42/annuler-recolte', { method: 'POST' }),
  { params: Promise.resolve({ id: '42' }) },
)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.verrou.mockReset()
  mocks.verrou.mockImplementation(async (_tx: unknown, _userId: string, id: number) => ({ id, statut: 'en_stock' }))
  mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'user-1' } } })
  mocks.cultureFindFirst.mockResolvedValue({
    id: 42, recolteFaite: true, finRecolte: null,
    dateSemis: null, datePlantation: null, dateRecolte: new Date('2026-08-10T00:00:00Z'),
    dateSemisPlan: null, datePlantationPlan: null, dateRecoltePlan: new Date('2026-08-20T00:00:00Z'),
  })
})

describe('POST /api/cultures/[id]/annuler-recolte', () => {
  it('prend le verrou commun des étapes (FOR NO KEY UPDATE) avant de lire la culture et les lots', async () => {
    mocks.recolteFindMany.mockResolvedValue([{ id: 1, statut: 'en_stock' }])
    const res = await annuler()
    expect(res.status).toBe(200)
    const [sql] = mocks.verrouCultures.mock.calls[0] as unknown as [TemplateStringsArray]
    expect(sql.join('?')).toMatch(/FROM cultures[\s\S]*FOR NO KEY UPDATE/)
    const ordre = (f: { mock: { invocationCallOrder: number[] } }) => f.mock.invocationCallOrder[0]
    expect(ordre(mocks.verrouCultures)).toBeLessThan(ordre(mocks.cultureFindFirst))
    expect(ordre(mocks.verrouCultures)).toBeLessThan(ordre(mocks.verrou))
  })

  it('refuse en 409 sans RIEN supprimer quand une récolte est vendue', async () => {
    mocks.recolteFindMany.mockResolvedValue([
      { id: 1, statut: 'en_stock' }, { id: 2, statut: 'en_stock' }, { id: 3, statut: 'vendu' },
    ])
    const res = await annuler()
    expect(res.status).toBe(409)
    const json = await res.json()
    expect(json.error).toContain('1 récolte vendue')
    expect(json.error).toContain("Rien n'a été supprimé")
    expect(mocks.recolteDelete).not.toHaveBeenCalled()
    expect(mocks.cultureUpdate).not.toHaveBeenCalled()
  })

  it('retire les lots en stock et repasse l’étape à faire, avec la date du plan', async () => {
    mocks.recolteFindMany.mockResolvedValue([{ id: 1, statut: 'en_stock' }, { id: 2, statut: null }])
    const res = await annuler()
    expect(res.status).toBe(200)
    expect((await res.json()).recoltesSupprimees).toBe(2)
    expect(mocks.verrou).toHaveBeenCalledTimes(2)
    expect(mocks.deleteAutoEntry).toHaveBeenCalledWith('recolte', 1, 'vente', 'user-1', expect.anything())
    expect(mocks.recolteDelete).toHaveBeenCalledTimes(2)
    expect(mocks.cultureUpdate).toHaveBeenCalledWith({
      where: { id: 42 },
      data: { recolteFaite: false, dateRecolte: new Date('2026-08-20T00:00:00Z'), dateRecoltePlan: null, version: { increment: 1 } },
    })
  })

  // Modèle de stock unique, L3 : un écart d'inventaire (journal d'un comptage)
  // ne retient pas l'annulation ; il part avec les lots de la culture.
  it('efface avec la culture un écart d’inventaire sans la retenir', async () => {
    mocks.recolteFindMany.mockResolvedValue([{ id: 1, statut: 'en_stock' }, { id: 2, statut: 'ecart' }])
    mocks.verrou.mockImplementation(async (_tx: unknown, _userId: string, id: number) => ({ id, statut: id === 2 ? 'ecart' : 'en_stock' }))
    const res = await annuler()
    expect(res.status).toBe(200)
    expect(mocks.recolteDelete).toHaveBeenCalledTimes(2)
  })

  // Fiche du 2026-12-31 : l'annulation depuis Tâches supprimait le lot réservé et laissait la commande « Prête ».
  it('une pesée mise de côté pour une commande refuse toute l’annulation, et dit où la retirer', async () => {
    mocks.recolteFindMany.mockResolvedValue([{ id: 1, statut: 'en_stock' }, { id: 2, statut: 'en_stock' }])
    mocks.verrou.mockImplementation(async (_tx: unknown, _userId: string, id: number) => ({ id, statut: 'en_stock' }))
    mocks.commandeQuiAttend.mockResolvedValueOnce({ clientNom: 'Client fictif' })
    const res = await annuler()
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('Une pesée de cette récolte est mise de côté pour la commande de Client fictif. Retirez-la d’abord de la feuille « Préparer les livraisons ».')
    expect(mocks.commandeQuiAttend).toHaveBeenCalledWith(expect.anything(), expect.any(String), [1, 2])
    expect(mocks.recolteDelete).not.toHaveBeenCalled()
    expect(mocks.cultureUpdate).not.toHaveBeenCalled()
  })

  it('un lot suivi par un bon de livraison refuse toute l’annulation (409 du verrou commercial)', async () => {
    mocks.recolteFindMany.mockResolvedValue([{ id: 1, statut: 'en_stock' }])
    mocks.verrou.mockRejectedValue(new ErreurCommerciale('Ce lot est lié à un document commercial.'))
    const res = await annuler()
    expect(res.status).toBe(409)
    expect(mocks.cultureUpdate).not.toHaveBeenCalled()
  })

  // Revue Codex MAR-01 (2026-11-12) : le statut lu avant le verrou commercial
  // peut être périmé. Une vente directe qui prend le verrou d'abord passe le lot
  // en « vendu » ; l'annulation effaçait ensuite la récolte vendue et sa recette.
  for (const statut of ['vendu', 'consomme', 'perte'] as const) {
    it(`refuse sans rien supprimer un lot passé « ${statut} » pendant l’attente du verrou`, async () => {
      mocks.recolteFindMany.mockResolvedValue([{ id: 1, statut: 'en_stock' }, { id: 2, statut: 'en_stock' }])
      mocks.verrou.mockImplementation(async (_tx: unknown, _userId: string, id: number) =>
        ({ id, statut: id === 2 ? statut : 'en_stock' }))
      const res = await annuler()
      expect(res.status).toBe(409)
      expect((await res.json()).error).toContain("Rien n'a été supprimé")
      expect(mocks.deleteAutoEntry).not.toHaveBeenCalled()
      expect(mocks.recolteDelete).not.toHaveBeenCalled()
      expect(mocks.cultureUpdate).not.toHaveBeenCalled()
    })
  }

  // Fiche du 2026-12-31 : la question restée ouverte supprimait aussi la pesée qui avait remplacé, entre-temps,
  // celle déjà retirée au bureau.
  describe('la réponse vaut pour les pesées montrées', () => {
    const lot = (id: number, quantite: number) => ({ id, statut: 'en_stock', quantite, unite: 'kg', date: new Date('2026-12-30T00:00:00Z') })
    const avec = (vu: string) => POST(
      new NextRequest(`http://localhost/api/cultures/42/annuler-recolte?vu=${encodeURIComponent(vu)}`, { method: 'POST' }),
      { params: Promise.resolve({ id: '42' }) },
    )

    it('la lecture rend les pesées et ce qu’elles valent pour réponse', async () => {
      mocks.cultureLue.mockResolvedValue({ version: 3, recoltes: [lot(7, 2.5)] })
      const lu = await (await GET(new NextRequest('http://localhost/api/cultures/42/annuler-recolte'), { params: Promise.resolve({ id: '42' }) })).json()
      expect(lu.lots).toHaveLength(1)
      expect(lu.vu).toBe(vueCulture({ version: 3, recoltes: [lot(7, 2.5)] }))
    })

    it('pesée retirée puis remplacée depuis la question : rien n’est annulé, et le refus nomme la pesée du moment', async () => {
      const vu = vueCulture({ version: 3, recoltes: [lot(7, 2.5)] })
      mocks.cultureFindFirst.mockResolvedValue({ ...(await mocks.cultureFindFirst()), version: 3 })
      mocks.recolteFindMany.mockResolvedValue([lot(9, 3.75)])
      const res = await avec(vu)
      const corps = await res.json()
      expect([res.status, corps.code]).toEqual([409, 'FICHE_CHANGEE'])
      expect(corps.error).toBe('Cette récolte a changé depuis que la question s’est affichée : rien n’a été annulé. La culture porte maintenant un lot : 3,75 kg. Ils sont relus dans la fenêtre.')
      expect(mocks.verrou).not.toHaveBeenCalled()
      expect(mocks.recolteDelete).not.toHaveBeenCalled()
      expect(mocks.cultureUpdate).not.toHaveBeenCalled()
    })

    it('pesées inchangées : l’annulation passe', async () => {
      mocks.cultureFindFirst.mockResolvedValue({ ...(await mocks.cultureFindFirst()), version: 3 })
      mocks.recolteFindMany.mockResolvedValue([lot(7, 2.5)])
      const res = await avec(vueCulture({ version: 3, recoltes: [lot(7, 2.5)] }))
      expect(res.status).toBe(200)
      expect(mocks.recolteDelete).toHaveBeenCalledTimes(1)
    })
  })
})
