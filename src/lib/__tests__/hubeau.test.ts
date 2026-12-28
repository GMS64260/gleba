/**
 * Nappe la plus proche (`fetchNappeInfo`, revue du 2026-11-11). Les stations
 * sont un extrait d'une réponse réelle de Hub'Eau (données publiques) autour
 * d'un point du Cher : 264 stations dans la boîte de 100 km, dont beaucoup
 * arrêtées depuis des années.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ lu: vi.fn(), range: vi.fn() }))
vi.mock('@/lib/prisma', () => ({ default: { genericCache: { findUnique: m.lu, upsert: m.range } } }))

import { fetchNappeInfo, profondeurRecopieeDuNiveau } from '@/lib/hubeau'
import { __resetEtatsMemoire } from '@/lib/cache-helper'

const POINT = { lat: 47.08, lng: 2.4 }

// Forme réelle : `altitude_station` arrive en chaîne, `date_fin_mesure` peut manquer.
const STATIONS = [
  { code_bss: '05483X0041/P210', altitude_station: '176.05', nom_departement: 'Nièvre', profondeur_investigation: 4.75, date_fin_mesure: '2011-03-17', nom_commune: 'Saincaize-Meauce', x: 3.067608283, y: 46.891482319 },
  { code_bss: '05742X0022/861', altitude_station: '186.0', nom_departement: 'Allier', profondeur_investigation: null, date_fin_mesure: null, nom_commune: 'Le Veurdre', x: 3.039823373, y: 46.756103434 },
  { code_bss: '03646X0086/F1', altitude_station: '129.0', nom_departement: 'Loiret', profondeur_investigation: 67.3, date_fin_mesure: '2026-11-03', nom_commune: 'Vitry-aux-Loges', x: 2.30815915, y: 47.914524773 },
  { code_bss: '05716X0008/F1', altitude_station: '184.65', nom_departement: 'Indre', profondeur_investigation: 131.7, date_fin_mesure: '2026-11-06', nom_commune: 'Nohant-Vic', x: 1.959874698, y: 46.638596213 },
  { code_bss: '04002X0015/F1', altitude_station: '135.0', nom_departement: 'Loiret', profondeur_investigation: 60.05, date_fin_mesure: '1974-03-22', nom_commune: 'Varennes-Changy', x: 2.655254161, y: 47.86274443 },
]

const mesure = (date: string, niveau: number | null) => ({ date_mesure: date, niveau_nappe_eau: niveau, profondeur_nappe: 12, qualification: 'Correcte' })

type Reponse = { ok: boolean; status: number; json: () => Promise<unknown> }
const ok = (json: unknown): Reponse => ({ ok: true, status: 200, json: async () => json })

/** `fetch` simulé de Hub'Eau : aucune requête réelle. */
function simulerHubEau(opts: {
  stations?: () => Promise<Reponse>
  chroniques?: (codeBss: string) => Promise<Reponse>
}) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- second argument typé pour lire `mock.calls`
  const f = vi.fn(async (url: string, _init?: RequestInit) => {
    const u = new URL(String(url))
    if (u.pathname.endsWith('/stations')) {
      return (opts.stations ?? (async () => ok({ count: STATIONS.length, next: null, data: STATIONS })))()
    }
    const code = u.searchParams.get('code_bss') ?? ''
    return (opts.chroniques ?? (async () => ok({ data: [mesure('2026-11-06', 171.2), mesure('2026-11-05', 171.2)] })))(code)
  })
  vi.stubGlobal('fetch', f)
  return f
}

const appelsChroniques = (f: ReturnType<typeof simulerHubEau>) =>
  f.mock.calls.map(([url]) => new URL(String(url))).filter((u) => u.pathname.endsWith('/chroniques')).map((u) => u.searchParams.get('code_bss'))

beforeEach(() => {
  vi.clearAllMocks()
  __resetEtatsMemoire()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-11T10:00:00Z'))
  m.lu.mockResolvedValue(null)
  // Comme Prisma : une colonne JSON obligatoire refuse `null`.
  m.range.mockImplementation(async ({ create }: { create: { data: unknown } }) => {
    if (create.data === null) throw new Error('Argument `data` must not be null')
    return {}
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('fetchNappeInfo', () => {
  it('retient la station en service la plus proche, sans interroger les stations arrêtées', async () => {
    const f = simulerHubEau({})
    const info = await fetchNappeInfo(POINT.lat, POINT.lng)
    // Saincaize-Meauce (55 km) est la plus proche mais arrêtée depuis 2011.
    expect(info?.station).toMatchObject({ code_bss: '05716X0008/F1', nom_commune: 'Nohant-Vic', altitude_station: 184.65 })
    expect(appelsChroniques(f)).toEqual(['05716X0008/F1'])
  })

  it('demande une page assez large pour couvrir la boîte, avec la date de fin de mesure', async () => {
    const f = simulerHubEau({})
    await fetchNappeInfo(POINT.lat, POINT.lng)
    const stations = new URL(String(f.mock.calls[0][0]))
    expect(Number(stations.searchParams.get('size'))).toBeGreaterThanOrEqual(500)
    expect(stations.searchParams.get('fields')).toContain('date_fin_mesure')
    // Seules les stations qui ont mesuré depuis 90 jours sont demandées.
    expect(stations.searchParams.get('date_recherche')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('aucune station : rend null, et ce résultat se range en cache', async () => {
    simulerHubEau({ stations: async () => ok({ count: 0, next: null, data: [] }) })
    await expect(fetchNappeInfo(POINT.lat, POINT.lng)).resolves.toBeNull()
    expect(m.range).toHaveBeenCalledTimes(1)
    expect(m.range.mock.calls[0][0].create.data).not.toBeNull()
  })

  it('un résultat « aucune station » relu du cache reste null', async () => {
    simulerHubEau({ stations: async () => ok({ count: 0, next: null, data: [] }) })
    await fetchNappeInfo(POINT.lat, POINT.lng)
    const range = m.range.mock.calls[0][0].create
    m.lu.mockResolvedValue({ key: range.key, data: range.data, expiresAt: new Date('2026-11-11T16:00:00Z') })
    const f = simulerHubEau({})
    await expect(fetchNappeInfo(POINT.lat, POINT.lng)).resolves.toBeNull()
    expect(f).not.toHaveBeenCalled()
  })

  it('panne de Hub’Eau (HTTP ou réseau) : une erreur reconnaissable, pas « aucune station »', async () => {
    simulerHubEau({ stations: async () => ({ ok: false, status: 502, json: async () => ({}) }) })
    await expect(fetchNappeInfo(POINT.lat, POINT.lng)).rejects.toMatchObject({ name: 'HubEauIndisponibleError' })

    __resetEtatsMemoire()
    simulerHubEau({ stations: async () => { throw new TypeError('fetch failed') } })
    await expect(fetchNappeInfo(POINT.lat, POINT.lng)).rejects.toMatchObject({ name: 'HubEauIndisponibleError' })

    // Les relevés en panne pour toutes les stations : même chose, et rien n'est
    // rangé pour six heures.
    __resetEtatsMemoire()
    simulerHubEau({ chroniques: async () => ({ ok: false, status: 503, json: async () => ({}) }) })
    await expect(fetchNappeInfo(POINT.lat, POINT.lng)).rejects.toMatchObject({ name: 'HubEauIndisponibleError' })
    expect(m.range).not.toHaveBeenCalled()
  })

  it('un relevé sans niveau ne compte pas pour 0 m dans la tendance', async () => {
    const jours = ['06', '05', '04', '03', '02', '01']
    simulerHubEau({ chroniques: async () => ok({ data: [
      mesure('2026-11-06', 171.2), mesure('2026-11-05', null),
      ...jours.slice(2).map((j) => mesure(`2026-11-${j}`, 171.2)),
      ...['31', '30', '29', '28'].map((j) => mesure(`2026-10-${j}`, 171.2)),
    ] }) })
    const info = await fetchNappeInfo(POINT.lat, POINT.lng)
    expect(info).toMatchObject({ tendance: 'stable', niveauActuel: 171.2 })
  })

  it('peu de relevés : une nappe qui descend n’est pas dite stable', async () => {
    // Un relevé par semaine, 20 cm de moins à chaque fois : 80 cm en quatre semaines.
    simulerHubEau({ chroniques: async () => ok({ data: [
      mesure('2026-11-06', 170.4), mesure('2026-10-30', 170.6), mesure('2026-10-23', 170.8),
      mesure('2026-10-16', 171), mesure('2026-10-09', 171.2),
    ] }) })
    const info = await fetchNappeInfo(POINT.lat, POINT.lng)
    expect(info?.tendance).toBe('baisse')
    expect(info?.variationMensuelle).toBeCloseTo(-0.86, 2)
  })

  it('relevés quotidiens : 1 cm de moins par jour fait 30 cm par mois', async () => {
    simulerHubEau({ chroniques: async () => ok({ data: Array.from({ length: 30 }, (_, i) =>
      mesure(new Date(Date.UTC(2026, 10, 6) - i * 86_400_000).toISOString().slice(0, 10), Math.round((170 + i * 0.01) * 100) / 100)) }) })
    expect((await fetchNappeInfo(POINT.lat, POINT.lng))?.variationMensuelle).toBeCloseTo(-0.3, 2)
  })

  it('une station en panne et une autre sans relevé : indisponible, pas « aucune station »', async () => {
    simulerHubEau({ chroniques: async (code) => code === '05716X0008/F1'
      ? { ok: false, status: 503, json: async () => ({}) }
      : ok({ data: [] }) })
    await expect(fetchNappeInfo(POINT.lat, POINT.lng)).rejects.toMatchObject({ name: 'HubEauIndisponibleError' })
    expect(m.range).not.toHaveBeenCalled()
  })
})

describe('profondeur recopiée du niveau (QA cmy7myu7m)', () => {
  const releve = (jour: string, niveau: number, profondeur: number | null) => ({ date_mesure: jour, niveau_nappe_eau: niveau, profondeur_nappe: profondeur, qualification: 'Correcte' })
  // Relevés réels de 05366X0035/PIEZO : les deux champs montent ensemble.
  const recopies = [releve('2026-11-10', 69.2, 69.2), releve('2026-11-09', 69.16, 69.16), releve('2026-11-08', 69.03, 69.03), releve('2026-11-05', 68.9, 68.9), releve('2026-11-01', 68.61, 68.61)]

  it('écarte la profondeur, garde le niveau, la date et la tendance', async () => {
    simulerHubEau({ chroniques: async () => ok({ data: recopies }) })
    const info = await fetchNappeInfo(POINT.lat, POINT.lng)
    expect(info).toMatchObject({ profondeurActuelle: null, profondeurIncoherente: true, niveauActuel: 69.2, dateReleve: '2026-11-10', tendance: 'hausse' })
    expect(info!.mesures.every((m) => m.profondeur_nappe === null)).toBe(true)
  })

  it('garde une profondeur qui varie à l’inverse du niveau, ou égale au niveau un seul jour', async () => {
    simulerHubEau({ chroniques: async () => ok({ data: [releve('2026-11-10', 40, 40), releve('2026-11-09', 39.5, 40.5), releve('2026-11-08', 39, 41)] }) })
    expect(await fetchNappeInfo(POINT.lat, POINT.lng)).toMatchObject({ profondeurActuelle: 40, profondeurIncoherente: false })
    // Nappe immobile : rien ne distingue une recopie d'une coïncidence.
    expect(profondeurRecopieeDuNiveau([releve('2026-11-10', 40, 40), releve('2026-11-09', 40, 40)])).toBe(false)
    expect(profondeurRecopieeDuNiveau([])).toBe(false)
    expect(profondeurRecopieeDuNiveau([releve('2026-11-10', 40, null), releve('2026-11-09', 41, null)])).toBe(false)
  })
})
