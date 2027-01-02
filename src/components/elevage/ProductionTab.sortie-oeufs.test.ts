// @vitest-environment jsdom
/**
 * Fiche du 2026-12-31 : la fenêtre de sortie de stock d'œufs présélectionnait, en « Autoconsommation », la
 * ponte dont la date de consommation recommandée était dépassée, sans en montrer ni la date ni l'état.
 */
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  toast: vi.fn(),
  confirmer: vi.fn<(...question: unknown[]) => Promise<boolean>>(async () => false),
  garder: vi.fn(),
  router: { replace: vi.fn(), push: vi.fn() },
  recherche: new URLSearchParams('sub=oeufs'),
  session: { data: { user: { id: 'eleveur-fictif' } }, status: 'authenticated' },
}))
vi.mock('next/navigation', () => ({ useRouter: () => m.router, useSearchParams: () => m.recherche, usePathname: () => '/elevage' }))
vi.mock('next-auth/react', () => ({ useSession: () => m.session }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-devise', () => ({ useDevise: () => 'EUR' }))
vi.mock('@/lib/global-dialog', async (original) => ({ ...(await original<object>()), confirmDialog: m.confirmer }))
vi.mock('@/lib/creation-cliente', async (original) => ({ ...(await original<object>()), garderSousPortee: m.garder }))

import { ProductionTab } from './ProductionTab'

const lot = (id: number, datePonte: string, dcr: string, statut: string, restant: number) => ({
  id, datePonte: `${datePonte}T00:00:00.000Z`, lot: null, calibre: null, quantiteInitiale: 14, restant,
  limiteVente: `${dcr}T00:00:00.000Z`, dcr: `${dcr}T00:00:00.000Z`, statut,
})
const fetchMock = vi.fn<typeof fetch>()
const sorties = () => fetchMock.mock.calls.filter(([url, init]) => String(url) === '/api/elevage/stock-oeufs' && init?.method === 'POST')

beforeEach(() => {
  vi.clearAllMocks()
  m.confirmer.mockResolvedValue(false)
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T10:00:00.000Z') })
  window.localStorage.clear()
  window.history.replaceState(null, '', '/elevage?sub=oeufs')
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  fetchMock.mockImplementation(async (url, init) => {
    const chemin = String(url)
    if (chemin === '/api/elevage/stock-oeufs' && init?.method === 'POST') return Response.json({ data: { id: 'cmmouvementfictif0001' } }, { status: 201 })
    if (chemin === '/api/elevage/stock-oeufs') return Response.json({
      // Triés par date limite croissante, comme le serveur : la ponte hors date vient en tête.
      data: [lot(1, '2026-11-12', '2026-12-10', 'perime', 12), lot(2, '2026-12-08', '2027-01-05', 'a_consumer', 9), lot(3, '2026-12-20', '2027-01-17', 'commercialisable', 30)],
      stats: { commercialisables: 30, aConsommer: 9, perimes: 12, bloques: 0, total: 51 },
      porteeSortie: 'portee-sortie-fictive',
    })
    if (chemin.startsWith('/api/elevage/production-oeufs?')) return Response.json({ data: [], stats: null, meta: { total: 0 } })
    if (chemin === '/api/elevage/lots') return Response.json({ data: [] })
    if (chemin.startsWith('/api/elevage/stats?')) return Response.json({ stats: {} })
    throw new Error(`Requête inattendue : ${chemin}`)
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

const ouvrir = async () => {
  render(createElement(ProductionTab))
  const bouton = await screen.findByRole('button', { name: /Sortie de stock/ })
  await waitFor(() => expect((bouton as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(bouton)
}

it('propose la première ponte encore consommable, avec sa date et son état, et garde la portée reçue', async () => {
  await ouvrir()
  // Sous le choix : la date et l'état du lot proposé, celui du 8 décembre, pas la ponte hors date du 12 novembre.
  const rappel = await screen.findByText(/Date de consommation recommandée : 05\/01\/2027/)
  expect(rappel.textContent).toMatch(/À consommer$/)
  expect(screen.queryByText(/Date de consommation recommandée : 10\/12\/2026/)).toBeNull()
  expect(m.garder).toHaveBeenCalledWith('/api/elevage/stock-oeufs', 'portee-sortie-fictive')
})

it('envoie la sortie du lot proposé sans question : il n’est pas hors date', async () => {
  await ouvrir()
  await screen.findByText(/Date de consommation recommandée : 05\/01\/2027/)
  fireEvent.change(screen.getByLabelText(/Quantité/), { target: { value: '2' } })
  fireEvent.submit(screen.getByLabelText(/Quantité/).closest('form')!)
  await waitFor(() => expect(sorties()).toHaveLength(1))
  expect(m.confirmer).not.toHaveBeenCalled()
  expect(JSON.parse(String(sorties()[0][1]!.body))).toMatchObject({ productionId: 2, type: 'autoconsommation', quantite: 2 })
})
