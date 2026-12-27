/**
 * Pluie d'une planche (`pluviometrie`) et de la liste des cultures
 * (`pluviometrie-bulk`) : mêmes chiffres que le conseil d'irrigation, et
 * jamais « 0 mm » quand la pluie est inconnue.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({ planche: vi.fn(), planches: vi.fn(), parcelle: vi.fn(), previsions: vi.fn(), archive: vi.fn() }))
vi.mock('@/lib/prisma', () => ({ default: {
  planche: { findFirst: m.planche, findMany: m.planches }, parcelleGeo: { findFirst: m.parcelle },
} }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: 'ferme-synthetique' } } }),
  getUserId: (s: { user: { id: string } }) => s.user.id,
}))
vi.mock('@/lib/cache-helper', () => ({ getOrFetch: async (_cle: string, charger: () => Promise<unknown>) => charger() }))
vi.mock('@/lib/meteo', async (original) => ({
  ...(await original<typeof import('@/lib/meteo')>()),
  fetchOpenMeteoForecast: m.previsions,
  fetchOpenMeteoHistory: m.archive,
}))
import { GET } from './route'
import { GET as GET_LISTE } from '../pluviometrie-bulk/route'
import { resumeMeteo } from '@/lib/irrigation-conseil'
import { ajouterJours, chargerMeteoBilan } from '@/lib/irrigation/meteo-bilan'

const AUJOURDHUI = '2026-07-16'
const jour = (n: number) => ajouterJours(AUJOURDHUI, n)

/** Modèle de prévision : 31 jours passés, aujourd'hui, 7 jours à venir. */
function modele(pluies: Record<string, number> | null) {
  vi.stubGlobal('fetch', vi.fn(async () => {
    if (!pluies) throw new TypeError('fetch failed')
    const time = Array.from({ length: 39 }, (_, i) => jour(i - 31))
    return { ok: true, status: 200, json: async () => ({
      utc_offset_seconds: 7200,
      daily: { time, precipitation_sum: time.map((d) => pluies[d] ?? 0), et0_fao_evapotranspiration: time.map(() => 5) },
    }) }
  }))
}
/** Archive : sèche sauf `pluies` ; la pluie des deux derniers jours n'est pas encore publiée. */
function archive(pluies: Record<string, number>) {
  return Array.from({ length: 60 }, (_, i) => jour(i - 60)).map((date) => ({
    date, precipitation: pluies[date] ?? 0, et0: 5, ...(date >= jour(-2) ? { precipitationInconnue: true } : {}),
  }))
}

const lire = async () => (await (await GET(new NextRequest('http://localhost/api/meteo/pluviometrie?plancheId=pl1'))).json()).pluviometrie
const lireListe = async () => (await GET_LISTE(new NextRequest('http://localhost/api/meteo/pluviometrie-bulk?ids=pl1'))).json()

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  // 00 h 30 à Paris le 16 : le jour UTC est encore le 15.
  vi.setSystemTime(new Date('2026-07-15T22:30:00Z'))
  const parcelleGeo = { id: 'p1', nom: 'Les Prés', centroidLat: 47.08, centroidLng: 2.4 }
  m.planche.mockResolvedValue({ id: 'pl1', nom: 'A1', type: 'Plein champ', parcelleGeo })
  m.planches.mockResolvedValue([{ id: 'pl1', type: 'Plein champ', parcelleGeo }])
  m.previsions.mockResolvedValue({ current: null, daily: [{ date: AUJOURDHUI, precipitation: 6, precipitationProba: 80 }] })
  m.archive.mockResolvedValue([])
  modele({})
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('pluie d’une planche et de la liste des cultures', () => {
  it('l’orage d’hier, pas encore dans l’archive, compte comme dans le conseil d’irrigation', async () => {
    m.archive.mockResolvedValue(archive({ [jour(-5)]: 4.2, [jour(-20)]: 10 }))
    modele({ [jour(-1)]: 22 })
    const conseil = resumeMeteo((await chargerMeteoBilan(47.08, 2.4))!)
    expect(conseil.pluie7jPassees).toBeCloseTo(26.2, 5)

    const planche = await lire()
    expect(planche.total7j).toBe(26.2)
    expect(planche.total30j).toBe(36.2)
    expect(planche.joursSansPluie).toBe(conseil.joursSansPluie)
    expect(planche.historique.at(-1)).toEqual({ date: jour(-1), mm: 22 })
    expect(planche.historique).toHaveLength(30)
    expect(await lireListe()).toEqual([{ plancheId: 'pl1', sousAbri: false, total7j: 26.2, joursSansPluie: conseil.joursSansPluie }])
  })

  it('archive en panne : les jours passés du modèle, comme le conseil', async () => {
    m.archive.mockRejectedValue(new Error('Open-Meteo archive error: 502'))
    modele({ [jour(-3)]: 12.34 })
    expect(await lire()).toMatchObject({ total7j: 12.3, total30j: 12.3, joursSansPluie: 3 })
  })

  it('pluie inconnue : ni 0 mm ni jours sans pluie, et les prévisions restent servies', async () => {
    m.archive.mockRejectedValue(new Error('Open-Meteo archive error: 502'))
    modele(null)
    const planche = await lire()
    expect(planche).toMatchObject({ total7j: null, total30j: null, joursSansPluie: 0, historique: [], historiqueIndisponible: true })
    expect(planche.prochainePluie).toBe(AUJOURDHUI)
    expect(await lireListe()).toEqual([{ plancheId: 'pl1', sousAbri: false, total7j: null, joursSansPluie: null }])
  })

  it('planche sans parcelle : la liste lit la parcelle la plus ancienne, comme le conseil', async () => {
    m.planches.mockResolvedValue([{ id: 'pl1', type: 'Plein champ', parcelleGeo: null }])
    m.parcelle.mockImplementation(async ({ orderBy }: { orderBy?: unknown }) => JSON.stringify(orderBy ?? '').includes('"createdAt":"asc"')
      ? { id: 'nord', nom: 'Nord', centroidLat: 48.6, centroidLng: 2.1, typeSol: null }
      : { id: 'sud', nom: 'Sud', centroidLat: 43.3, centroidLng: -0.4, typeSol: null })
    await lireListe()
    expect(m.archive).toHaveBeenCalledTimes(1)
    expect(m.archive.mock.calls[0].slice(0, 2)).toEqual([48.6, 2.1])
  })
})
