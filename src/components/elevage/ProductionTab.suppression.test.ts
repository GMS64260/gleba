// @vitest-environment jsdom
/**
 * Fiches du 2026-12-31 sur les ventes d'élevage : la suppression demandée pour une vente l'emportait après
 * sa correction sur un autre poste, et 1 500 g de miel à 0,0146 € s'affichaient « à 0,01 € » pour 21,90 €.
 */
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// Objets stables : un objet neuf à chaque rendu relancerait les chargements.
const m = vi.hoisted(() => ({
  toast: vi.fn(),
  confirmer: vi.fn<(...question: unknown[]) => Promise<boolean>>(async () => true),
  garder: vi.fn(),
  router: { replace: vi.fn(), push: vi.fn() },
  recherche: new URLSearchParams('sub=ventes'),
  session: { data: { user: { id: 'eleveur-fictif' } }, status: 'authenticated' },
}))
vi.mock('next/navigation', () => ({ useRouter: () => m.router, useSearchParams: () => m.recherche, usePathname: () => '/elevage' }))
vi.mock('next-auth/react', () => ({ useSession: () => m.session }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-devise', () => ({ useDevise: () => 'EUR' }))
vi.mock('@/lib/global-dialog', async (original) => ({ ...(await original<object>()), confirmDialog: m.confirmer }))
vi.mock('@/lib/creation-cliente', async (original) => ({ ...(await original<object>()), garderSousPortee: m.garder }))

import { ProductionTab } from './ProductionTab'
import { vueVersion } from '@/lib/api/etat-vu'

let version: number
/** Ce que les avoirs ont repris de la vente affichée. */
let avoir = 0
const vente = () => ({
  id: 7, version, date: '2026-12-20T00:00:00.000Z', type: 'miel', description: 'Miel fictif',
  quantite: version === 4 ? 1500 : 1800, unite: 'g', prixUnitaire: 0.0146, prixTotal: version === 4 ? 21.9 : 26.28, client: 'Client fictif',
  paye: false, montantRegle: 0, resteAPayer: version === 4 ? 21.9 : 26.28, modeReglement: null, factureId: null,
  tauxTVA: 5.5, notes: null, monnaie: 'EUR',
})
const fetchMock = vi.fn<typeof fetch>()
const suppressions = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([url]) => String(url))
const lecturesVentes = () => fetchMock.mock.calls.filter(([url, init]) => String(url).startsWith('/api/elevage/ventes?') && !init?.method).length

beforeEach(() => {
  vi.clearAllMocks()
  m.confirmer.mockResolvedValue(true)
  version = 4
  avoir = 0
  window.localStorage.clear()
  window.history.replaceState(null, '', '/elevage?sub=ventes')
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  fetchMock.mockImplementation(async (url, init) => {
    const chemin = String(url)
    if (chemin.startsWith('/api/elevage/ventes?') && init?.method === 'DELETE') {
      // Le serveur compare ce que la question montrait à la vente du moment.
      const vu = new URL(chemin, 'http://gleba.test').searchParams.get('vu')
      return vu === vueVersion({ version })
        ? Response.json({ success: true })
        : Response.json({ error: 'Cette vente a changé depuis l’affichage : elle n’a pas été supprimée. Relisez-la.', code: 'FICHE_CHANGEE' }, { status: 409 })
    }
    if (chemin.startsWith('/api/elevage/ventes?')) return Response.json({ porteeVente: 'portee-vente-fictive', data: [{ ...vente(), avoirsTTC: avoir }], stats: { totalVentes: Math.round((vente().prixTotal - avoir) * 100) / 100, avoirsTTC: avoir, nbVentes: 1 } })
    throw new Error(`Requête inattendue : ${chemin}`)
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('le prix unitaire garde ses décimales utiles : 1 500 g à 0,0146 € font bien 21,90 €', async () => {
  render(createElement(ProductionTab))
  expect(await screen.findByText('0,0146 €')).toBeTruthy()
  expect(screen.queryByText('0,01 €')).toBeNull()
})

it('la question nomme la vente, et la suppression vaut pour la vente affichée', async () => {
  render(createElement(ProductionTab))
  fireEvent.click(await screen.findByRole('button', { name: /^Supprimer / }))
  await waitFor(() => expect(suppressions()).toHaveLength(1))
  expect(String(m.confirmer.mock.calls[0][0])).toMatch(/Vente du 20\/12\/2026 : 1\s500 g, Client fictif, 21,90\s€\./)
  expect(suppressions()[0]).toBe(`/api/elevage/ventes?id=7&vu=${encodeURIComponent(vueVersion({ version: 4 }))}`)
  await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Vente supprimée' })))
})

it('corrigée sur un autre poste pendant la question, la vente reste et la liste se relit', async () => {
  render(createElement(ProductionTab))
  const bouton = await screen.findByRole('button', { name: /^Supprimer / })
  const lues = lecturesVentes()
  // Un autre poste porte la vente à 1 800 g pendant que la question est ouverte.
  version = 5
  fireEvent.click(bouton)
  await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Vente modifiée ailleurs', variant: 'destructive' })))
  expect(m.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'Vente supprimée' }))
  await waitFor(() => expect(lecturesVentes()).toBeGreaterThan(lues))
})

it('question refusée : aucune demande ne part', async () => {
  m.confirmer.mockResolvedValue(false)
  render(createElement(ProductionTab))
  fireEvent.click(await screen.findByRole('button', { name: /^Supprimer / }))
  await waitFor(() => expect(m.confirmer).toHaveBeenCalled())
  expect(suppressions()).toHaveLength(0)
})

// Contre-relecture du 2027-01-01 : l'onglet affichait en « chiffre d'affaires » une vente créditée par avoir.
it('le chiffre d’affaires est net des avoirs, la ligne dit ce qui a été repris, et la portée reçue est gardée', async () => {
  avoir = 5.48
  render(createElement(ProductionTab))
  expect(await screen.findByText(/Avoirs déduits : 5,48\s€/)).toBeTruthy()
  expect(screen.getByText(/dont 5,48\s€ d’avoir/)).toBeTruthy()
  expect(screen.getAllByText(/^16,42\s€$/).length).toBeGreaterThan(0)
  expect(m.garder).toHaveBeenCalledWith('/api/elevage/ventes', 'portee-vente-fictive')
})
