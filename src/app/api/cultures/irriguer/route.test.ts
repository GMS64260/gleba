/**
 * Ticket QA cmv3japsf : « Noter » du conseiller d'irrigation avec la quantité
 * versée. Corps rejoués tels que `noterArrosage` / `annulerArrosage` les envoient.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  enregistrerArrosageCultures: vi.fn(),
  enregistrerArrosageMesure: vi.fn(),
  annulerArrosageCultures: vi.fn(),
  annulerArrosageMesure: vi.fn(),
  culturesEncoreEnPlace: vi.fn(async (_userId: string, ids: number[]) => ({ connues: ids.length, ids })),
}))

vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/prisma', () => ({ default: {} }))
vi.mock('@/lib/irrigation-conseil', () => ({ computeConseilIrrigation: vi.fn() }))
vi.mock('@/lib/irrigation-recording', () => ({
  enregistrerArrosageCultures: mocks.enregistrerArrosageCultures,
  enregistrerArrosageMesure: mocks.enregistrerArrosageMesure,
  annulerArrosageCultures: mocks.annulerArrosageCultures,
  annulerArrosageMesure: mocks.annulerArrosageMesure,
  supprimerArrosageNote: vi.fn(),
  culturesEncoreEnPlace: mocks.culturesEncoreEnPlace,
  CODE_CULTURE_PLUS_EN_PLACE: 'CULTURE_PLUS_EN_PLACE',
}))

import { AccesServiceRefuse } from '@/lib/abonnement/serveur'
import { computeConseilIrrigation } from '@/lib/irrigation-conseil'
import { porteeArrosage } from '@/lib/irrigation/portee-arrosage'
import { GET, PATCH } from './route'

const patch = (body: object) =>
  new NextRequest('http://localhost/api/cultures/irriguer', {
    method: 'PATCH',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })

describe('PATCH /api/cultures/irriguer : quantité versée', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
  })

  it('avec des litres : intervention mesurée, pas de remise à plein', async () => {
    mocks.enregistrerArrosageMesure.mockResolvedValue({ ok: true, interventionId: 501, cultureIds: [7, 8], plancheId: 'c3' })
    const res = await PATCH(patch({ cultureIds: [7, 8], marquerArrosage: true, notes: null, litres: 193 }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ success: true, interventionId: 501 })
    expect(mocks.enregistrerArrosageMesure).toHaveBeenCalledWith({
      userId: 'u1',
      cultureIds: [7, 8],
      litres: 193,
      notes: null,
    })
    expect(mocks.enregistrerArrosageCultures).not.toHaveBeenCalled()
  })

  // Ticket QA du 2026-10-19 : « Marquer comme arrosé » de la page Irriguer
  // passe par le même dialogue et le même client ; corps d'un apport partiel.
  it('page Irriguer : une culture, apport partiel, observation transmise', async () => {
    mocks.enregistrerArrosageMesure.mockResolvedValue({ ok: true, interventionId: 502, cultureIds: [42], plancheId: 'a3' })
    const res = await PATCH(patch({ cultureIds: [42], marquerArrosage: true, notes: 'Apport partiel', litres: 200 }))
    expect(res.status).toBe(200)
    expect(mocks.enregistrerArrosageMesure).toHaveBeenCalledWith({
      userId: 'u1',
      cultureIds: [42],
      litres: 200,
      notes: 'Apport partiel',
    })
    expect(mocks.enregistrerArrosageCultures).not.toHaveBeenCalled()
  })

  it('« Quantité inconnue » (sans litres) : arrosage complet, comme avant', async () => {
    mocks.enregistrerArrosageCultures.mockResolvedValue({ cultureIds: [7, 8], culturesMisesAJour: 2, dateEffective: new Date(), derniereIrrigationAvant: {} })
    const res = await PATCH(patch({ cultureIds: [7, 8], marquerArrosage: true, notes: null }))
    expect(res.status).toBe(200)
    expect(mocks.enregistrerArrosageCultures).toHaveBeenCalled()
    expect(mocks.enregistrerArrosageMesure).not.toHaveBeenCalled()
  })

  it('une quantité refusée renvoie son motif', async () => {
    mocks.enregistrerArrosageMesure.mockResolvedValue({ ok: false, erreur: 'Une quantité se note planche par planche' })
    const res = await PATCH(patch({ cultureIds: [7, 9], marquerArrosage: true, litres: 50 }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Une quantité se note planche par planche')
  })

  it('« Annuler » supprime l’intervention créée', async () => {
    mocks.annulerArrosageMesure.mockResolvedValue({ interventionsSupprimees: 1 })
    const res = await PATCH(patch({ annulerArrosage: true, interventionId: 501 }))
    expect(res.status).toBe(200)
    expect(mocks.annulerArrosageMesure).toHaveBeenCalledWith({ userId: 'u1', interventionId: 501, versionLue: undefined })
    expect(mocks.annulerArrosageCultures).not.toHaveBeenCalled()
  })

  // Fiche du 2026-12-31 : l'annulation rapide emportait la correction saisie entre-temps.
  it('« Annuler » envoie la version du geste ; corrigé depuis, il reste et la réponse le dit', async () => {
    mocks.annulerArrosageMesure.mockResolvedValue({ interventionsSupprimees: 0, corrigee: { intrantQuantite: 15, intrantUnite: 'L' } })
    const res = await PATCH(patch({ annulerArrosage: true, interventionId: 501, versionLue: 0 }))
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'ARROSAGE_CORRIGE', error: expect.stringContaining('15 L notés') })
    expect(mocks.annulerArrosageMesure).toHaveBeenCalledWith({ userId: 'u1', interventionId: 501, versionLue: 0 })
    expect((await PATCH(patch({ annulerArrosage: true, interventionId: 501, versionLue: 'x' }))).status).toBe(400)
  })
})

/**
 * QA cmvge3o5z — « À arroser aujourd'hui » de la page Irriguer lit la même
 * tournée que la page Tâches (cultures cochées), et nomme l'urgence écartée.
 */
describe('GET /api/cultures/irriguer : tournée du jour', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
  })

  it('compte la tournée des tâches et nomme le poireau non coché', async () => {
    const base = { raisonUrgence: 'Déficit', sousAbri: false, reserve: null }
    vi.mocked(computeConseilIrrigation).mockResolvedValue({
      data: [
        { ...base, id: 985, aIrriguer: true, urgence: 'haute', espece: { nom: 'Radis' }, planche: null },
        { ...base, id: 827, aIrriguer: true, urgence: 'haute', espece: { nom: 'Potimarron' }, planche: { id: 'c1', nom: 'C1', ilot: 'C' } },
        {
          ...base,
          id: 829,
          aIrriguer: null,
          urgence: 'critique',
          espece: { nom: 'Poireau' },
          variete: { id: 'Poireau Bleu de Solaise', nom: null },
          planche: { id: 'c2', nom: 'C2', ilot: 'C' },
        },
      ],
      stats: { critique: 1, haute: 2 },
    } as never)

    const res = await GET(new NextRequest('http://localhost/api/cultures/irriguer'))

    expect(res.status).toBe(200)
    const corps = await res.json()
    // Le conseil garde ses urgences (information) ...
    expect(corps.stats).toEqual({ critique: 1, haute: 2 })
    // ... mais « à arroser aujourd'hui » est la tournée de la page Tâches.
    expect(corps.tournee.lignes).toHaveLength(2)
    expect(corps.tournee.nbCultures).toBe(2)
    expect(corps.tournee.horsTournee).toEqual([
      { cultureId: 829, libelle: 'Poireau Bleu de Solaise', plancheNom: 'C2', urgence: 'critique', motif: 'non_cochee' },
    ])
    // Fiche du 2026-12-31 : chaque culture porte la portée opaque sous laquelle l'écran garde la clé
    // d'un arrosage envoyé. Par planche (à défaut par culture), sans identifiant lisible, et la même
    // que celle servie aux Tâches pour cette planche.
    const portees: Record<number, string> = Object.fromEntries(corps.data.map((c: { id: number; porteeArrosage: string }) => [c.id, c.porteeArrosage]))
    expect(Object.values(portees).every((p) => /^[0-9a-f]{64}$/.test(p))).toBe(true)
    expect(portees[985]).toBe(porteeArrosage('u1', 'u1', 'culture:985'))
    expect(portees[827]).toBe(porteeArrosage('u1', 'u1', 'planche:c1'))
    expect(new Set(Object.values(portees)).size).toBe(new Set(corps.data.map((c: { id: number; planche: { id: string } | null }) => c.planche?.id ?? c.id)).size)
  })
})

/**
 * Revue du 2026-11-11 : la route rendait 500 (ou un faux succès) pour des
 * refus et des entrées illisibles qu'elle sait nommer.
 */
describe('GET /api/cultures/irriguer : refus et entrées illisibles', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
  })

  it('carnet sans la météo : 403 avec le code et le lien d’abonnement, pas 500', async () => {
    vi.mocked(computeConseilIrrigation).mockRejectedValue(new AccesServiceRefuse())
    const res = await GET(new NextRequest('http://localhost/api/cultures/irriguer'))
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({
      code: 'FORMULE_INSUFFISANTE',
      abonnementUrl: '/parametres?section=abonnement',
      error: expect.stringContaining('Abonnement'),
    })
  })

  it('année illisible : 400, sans calcul', async () => {
    for (const annee of ['abc', '2026abc', '99999', '-1']) {
      const res = await GET(new NextRequest(`http://localhost/api/cultures/irriguer?annee=${annee}`))
      expect(res.status, annee).toBe(400)
    }
    expect(computeConseilIrrigation).not.toHaveBeenCalled()
  })

  it('sans année : la saison en cours', async () => {
    vi.mocked(computeConseilIrrigation).mockResolvedValue({ data: [], stats: {} } as never)
    const res = await GET(new NextRequest('http://localhost/api/cultures/irriguer'))
    expect(res.status).toBe(200)
    expect(computeConseilIrrigation).toHaveBeenCalledWith('u1', new Date().getFullYear())
  })

  it('ne sert chaque culture qu’une fois (ni `parIlot` ni `parTypeIrrigation`)', async () => {
    const c = { id: 1, aIrriguer: true, urgence: 'faible', raisonUrgence: '', sousAbri: false, reserve: null, espece: { nom: 'Radis' }, planche: null }
    vi.mocked(computeConseilIrrigation).mockResolvedValue({
      data: [c], parIlot: { A: [c] }, parTypeIrrigation: { 'Non défini': [c] }, stats: { total: 1 }, annee: 2026, meteo: null,
    } as never)
    const corps = await (await GET(new NextRequest('http://localhost/api/cultures/irriguer'))).json()
    expect(corps.data).toHaveLength(1)
    expect(corps.stats).toEqual({ total: 1 })
    expect(corps).not.toHaveProperty('parIlot')
    expect(corps).not.toHaveProperty('parTypeIrrigation')
  })
})

describe('PATCH /api/cultures/irriguer : refus et entrées illisibles', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'u1' } } })
  })

  it('« Noter » sans quantité sur des cultures introuvables : 404, pas « Arrosage noté »', async () => {
    mocks.enregistrerArrosageCultures.mockResolvedValue({
      cultureIds: [], plancheIds: [], culturesMisesAJour: 0, dateEffective: new Date(), derniereIrrigationAvant: {},
    })
    const res = await PATCH(patch({ cultureIds: [7, 8], marquerArrosage: true, notes: null }))
    expect(res.status).toBe(404)
    expect((await res.json()).error).toBe('Culture non trouvée')
  })

  it('coche « à irriguer » sans valeur booléenne : 400, rien n’est écrit', async () => {
    for (const corps of [{ cultureId: 5 }, { cultureId: 5, aIrriguer: 'oui' }, { cultureId: 5, aIrriguer: null }]) {
      const res = await PATCH(patch(corps))
      expect(res.status, JSON.stringify(corps)).toBe(400)
    }
  })

  it('corps illisible : 400', async () => {
    const res = await PATCH(new NextRequest('http://localhost/api/cultures/irriguer', {
      method: 'PATCH', body: '{pas du json', headers: { 'content-type': 'application/json' },
    }))
    expect(res.status).toBe(400)
    for (const corps of ['null', '[]', '"texte"']) {
      const r = await PATCH(new NextRequest('http://localhost/api/cultures/irriguer', {
        method: 'PATCH', body: corps, headers: { 'content-type': 'application/json' },
      }))
      expect(r.status, corps).toBe(400)
    }
  })
})
