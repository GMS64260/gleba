/**
 * Ticket QA cmv3jatw8 : une intervention réalisée ne se date pas dans le futur.
 * Corps rejoués tels que la page Interventions les envoie.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  create: vi.fn(),
  findFirst: vi.fn(),
  update: vi.fn(),
}))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/kpi', () => ({ invalidateKpi: vi.fn() }))
vi.mock('@/lib/cache-helper', () => ({ getOrFetch: vi.fn() }))
vi.mock('@/lib/meteo', () => ({ fetchOpenMeteoHistory: vi.fn() }))
vi.mock('@/lib/irrigation-cache', () => ({ irrigationCache: { invalidateUser: vi.fn() } }))
vi.mock('@/lib/irrigation-recording', () => ({ supprimerArrosageNote: vi.fn() }))
vi.mock('@/lib/auto-compta', () => ({ createDepenseFromIntervention: vi.fn(), deleteAutoEntry: vi.fn() }))
vi.mock('@/lib/planches/resolution', () => ({ resoudreIdPlanche: vi.fn(async (_p: unknown, ref: string) => ref) }))
vi.mock('@/lib/prisma', async () => {
  const { delegueMemoire } = await import('@/lib/__tests__/fixtures/referentiel-memoire')
  const db = {
    $executeRaw: vi.fn(),
    // Verrou de ligne pris avant de contrôler la version de la fiche.
    $queryRaw: vi.fn(async () => []),
    intervention: { create: mocks.create, findFirst: mocks.findFirst, update: mocks.update },
    culture: delegueMemoire([{ id: 461, userId: 'u1' }]),
  }
  return { default: { ...db, $transaction: async (fn: (tx: typeof db) => unknown) => fn(db) } }
})

import { PATCH, POST } from './route'
import { resoudreIdPlanche } from '@/lib/planches/resolution'

const requete = (method: string, body: object) =>
  new NextRequest('http://localhost/api/interventions', {
    method,
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })

/** Corps de `handleCreate` (page Interventions) pour un arrosage. */
const corpsArrosage = (date: string, fait: boolean) => ({
  date,
  type: 'arrosage',
  cultureId: 461,
  plancheId: 'a3',
  description: '',
  dureeMinutes: 12,
  nbPersonnes: 1,
  coutMainOeuvre: null,
  coutTotal: null,
  fait,
  intrantNom: 'Eau',
  intrantQuantite: '96',
  intrantUnite: 'L',
  notes: '',
})

describe('intervention réalisée datée dans le futur (QA cmv3jatw8)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-11T08:00:00Z'))
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
    mocks.create.mockImplementation(async ({ data }) => ({ id: 1, ...data }))
    mocks.update.mockImplementation(async ({ data }) => ({ id: 112, ...data }))
  })
  afterEach(() => vi.useRealTimers())

  it('POST : refuse une réalisée au-delà de demain, accepte aujourd’hui et une planifiée future', async () => {
    const futur = await POST(requete('POST', corpsArrosage('2026-10-14', true)))
    expect(futur.status).toBe(400)
    expect((await futur.json()).error).toMatch(/au plus tard aujourd'hui/)
    expect(mocks.create).not.toHaveBeenCalled()

    expect((await POST(requete('POST', corpsArrosage('2026-10-11', true)))).status).toBe(201)
    // Demain passe : marge de l'Outre-mer de l'Est (Nouméa est déjà le 12/10). L'écran, lui, le refuse.
    expect((await POST(requete('POST', corpsArrosage('2026-10-12', true)))).status).toBe(201)
    expect((await POST(requete('POST', corpsArrosage('2026-10-13', true)))).status).toBe(400)
    expect((await POST(requete('POST', corpsArrosage('2026-10-14', false)))).status).toBe(201)
  })

  it('PATCH : passer une planifiée future en réalisée est refusé, la dater du jour passe', async () => {
    mocks.findFirst.mockResolvedValue({ id: 112, userId: 'u1', fait: false, dureeMinutes: null, date: new Date('2026-10-14T00:00:00Z') })
    const refus = await PATCH(requete('PATCH', { id: 112, ...corpsArrosage('2026-10-14', true) }))
    expect(refus.status).toBe(400)
    expect(mocks.update).not.toHaveBeenCalled()

    // « Marquer fait » depuis le registre : date du jour.
    mocks.findFirst.mockResolvedValue({ id: 112, userId: 'u1', fait: false, dureeMinutes: 12, date: new Date('2026-10-14T00:00:00Z') })
    const ok = await PATCH(requete('PATCH', { id: 112, fait: true, date: new Date().toISOString() }))
    expect(ok.status).toBe(200)
  })
})

// Revue du 2026-10-29 — le PATCH revalidait toutes les références reçues :
// le formulaire renvoie la culture et la planche stockées, et une culture
// supprimée (aucune clé étrangère) ou une planche renommée depuis rendaient
// l'intervention impossible à corriger (400).
describe('POST : compléter un arrosage noté depuis deux onglets (D265)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-12T10:00:00.000Z'))
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
    mocks.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: 1, ...data }))
  })
  afterEach(() => vi.useRealTimers())

  it('retire la trace dans la transaction, puis refuse le second envoi en 409', async () => {
    const { supprimerArrosageNote } = await import('@/lib/irrigation-recording')
    const retirer = vi.mocked(supprimerArrosageNote)
    retirer.mockResolvedValueOnce({ supprime: true, cultureIds: [461] }).mockResolvedValueOnce({ supprime: false, cultureIds: [] })
    const corps = { ...corpsArrosage('2026-10-12', true), remplaceArrosageNoteId: 7 }

    expect((await POST(requete('POST', corps))).status).toBe(201)
    expect(retirer.mock.calls[0][0]).toMatchObject({ userId: 'u1', traceId: 7, db: expect.anything() })

    const second = await POST(requete('POST', corps))
    expect(second.status).toBe(409)
    expect((await second.json()).error).toContain('déjà été complété')
  })

  it('ne touche à aucune trace pour un arrosage seulement planifié', async () => {
    const { supprimerArrosageNote } = await import('@/lib/irrigation-recording')
    expect((await POST(requete('POST', { ...corpsArrosage('2026-10-14', false), remplaceArrosageNoteId: 7 }))).status).toBe(201)
    expect(vi.mocked(supprimerArrosageNote)).not.toHaveBeenCalled()
  })
})

describe('PATCH : références inchangées non revalidées', () => {
  const stockee = { id: 113, userId: 'u1', fait: true, dureeMinutes: 30, date: new Date('2026-10-05T00:00:00Z'), cultureId: 999, plancheId: 'Ancienne B2', arbreId: null }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
    mocks.findFirst.mockResolvedValue(stockee)
    mocks.update.mockImplementation(async ({ data }) => ({ ...stockee, ...data }))
    // La planche « Ancienne B2 » a été renommée : son ancien nom ne se résout plus.
    vi.mocked(resoudreIdPlanche).mockImplementation(async (_db, ref) => (ref === 'Ancienne B2' ? null : ref))
  })
  afterEach(() => {
    vi.mocked(resoudreIdPlanche).mockImplementation(async (_db, ref) => ref)
  })

  it('corrige la note d’une intervention dont la culture est supprimée et la planche renommée', async () => {
    const res = await PATCH(requete('PATCH', {
      id: 113, ...corpsArrosage('2026-10-05', true), cultureId: 999, plancheId: 'Ancienne B2', arbreId: null, notes: 'Arrosage au tuyau',
    }))

    expect(res.status).toBe(200)
    const { data } = mocks.update.mock.calls[0][0]
    expect(data).toMatchObject({ notes: 'Arrosage au tuyau', cultureId: 999 })
    // La planche stockée n'est ni effacée ni réécrite.
    expect(data).not.toHaveProperty('plancheId')
  })

  it('valide toujours une référence qui change', async () => {
    const culture = await PATCH(requete('PATCH', { id: 113, cultureId: 998 }))
    expect(culture.status).toBe(400)
    expect((await culture.json()).champ).toBe('cultureId')
    const planche = await PATCH(requete('PATCH', { id: 113, plancheId: 'B3' }))
    expect(planche.status).toBe(200)
    expect(mocks.update.mock.calls[0][0].data.plancheId).toBe('B3')
    vi.mocked(resoudreIdPlanche).mockResolvedValueOnce(null)
    expect((await PATCH(requete('PATCH', { id: 113, plancheId: 'Autre planche' }))).status).toBe(400)
  })
})

// Version de fiche (chantier du 2026-11-27) : le formulaire resté ouvert
// ailleurs renvoie tous ses champs et écrasait la correction faite entre-temps.
describe('PATCH : intervention modifiée ailleurs', () => {
  const stockee = { id: 113, userId: 'u1', fait: true, dureeMinutes: 30, date: new Date('2026-10-05T00:00:00Z'), cultureId: null, plancheId: null, arbreId: null, version: 3 }
  const corriger = (versionLue?: unknown) => PATCH(requete('PATCH', {
    id: 113, ...corpsArrosage('2026-10-05', true), notes: 'Arrosage au tuyau', ...(versionLue === undefined ? {} : { versionLue }),
  }))

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
    mocks.findFirst.mockResolvedValue(stockee)
    mocks.update.mockImplementation(async ({ data }) => ({ ...stockee, ...data }))
  })

  it('refuse en 409 une version périmée, sans rien écrire', async () => {
    const res = await corriger(2)

    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'MODIFIE_AILLEURS', versionActuelle: 3 })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('enregistre et fait avancer la version quand elle est celle de la base', async () => {
    const res = await corriger(3)

    expect(res.status).toBe(200)
    const { data } = mocks.update.mock.calls[0][0]
    expect(data).toMatchObject({ notes: 'Arrosage au tuyau', version: { increment: 1 } })
    expect(data).not.toHaveProperty('versionLue')
  })

  it('verrouille la ligne avant de contrôler la version', async () => {
    const { default: prisma } = await import('@/lib/prisma')
    const verrou = vi.mocked(prisma.$queryRaw)
    await corriger(3)
    const requetes = verrou.mock.calls.map(([morceaux]) => (morceaux as unknown as string[]).join('?'))
    expect(requetes.some((sql) => /FROM interventions[\s\S]*FOR UPDATE/.test(sql))).toBe(true)
    expect(verrou.mock.invocationCallOrder[0]).toBeLessThan(mocks.update.mock.invocationCallOrder[0])
  })

  it('garde le comportement d’avant sans version, et refuse une version illisible', async () => {
    expect((await corriger()).status).toBe(200)
    expect((await corriger('trois')).status).toBe(400)
  })

  // Fiche du 2026-12-31 : « Marquer fait » d'un ancien écran redatait à aujourd'hui un binage fait en mars, et sa dépense avec lui.
  it('« Marquer fait » sans version ne redate pas une intervention déjà faite un autre jour', async () => {
    const marquer = (corps: object) => PATCH(requete('PATCH', { id: 113, fait: true, ...corps }))
    const refus = await marquer({ date: '2026-12-31' })
    expect(refus.status).toBe(409)
    expect(await refus.json()).toMatchObject({ code: 'MODIFIE_AILLEURS', versionActuelle: 3 })
    expect(mocks.update).not.toHaveBeenCalled()
    // Le même jour, ou avec la version de la ligne affichée, rien n'est refusé.
    expect((await marquer({ date: '2026-10-05' })).status).toBe(200)
    expect((await marquer({ date: '2026-12-31', versionLue: 3 })).status).toBe(200)
    // Une intervention encore à faire se marque faite aujourd'hui, comme avant.
    mocks.findFirst.mockResolvedValue({ ...stockee, fait: false })
    expect((await marquer({ date: '2026-12-31' })).status).toBe(200)
  })
})
