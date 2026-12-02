// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Objets stables : un objet neuf à chaque rendu relancerait les chargements.
const m = vi.hoisted(() => ({
  toast: vi.fn(),
  router: { replace: vi.fn(), push: vi.fn() },
  recherche: new URLSearchParams('sub=ventes'),
  session: { data: { user: { id: 'eleveur-fictif' } }, status: 'authenticated' },
}))
vi.mock('next/navigation', () => ({
  useRouter: () => m.router,
  useSearchParams: () => m.recherche,
  usePathname: () => '/elevage',
}))
vi.mock('next-auth/react', () => ({ useSession: () => m.session }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-devise', () => ({ useDevise: () => 'EUR' }))

import { ProductionTab } from './ProductionTab'

// Même scénario que D374, sur une vente d'élevage : 137,15 €, non encaissée.
const TOTAL = 137.15
let regle: number
const reste = () => Math.round((TOTAL - regle) * 100) / 100
const vente = () => ({
  id: 1, date: '2026-12-01T00:00:00.000Z', type: 'lait', description: 'Vente de lait fictive',
  quantite: 100, unite: 'L', prixUnitaire: 1.3715, prixTotal: TOTAL, client: 'Client fictif',
  paye: false, montantRegle: regle, resteAPayer: reste(), modeReglement: 'Virement', factureId: null,
  tauxTVA: 5.5, notes: null, monnaie: 'EUR',
})
const fetchMock = vi.fn<typeof fetch>()
const lecturesVentes = () => fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/elevage/ventes?')).length

beforeEach(() => {
  vi.clearAllMocks()
  regle = 0
  window.localStorage.clear()
  window.history.replaceState(null, '', '/elevage?sub=ventes')
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  fetchMock.mockImplementation(async (url, init) => {
    const chemin = String(url)
    if (chemin.startsWith('/api/elevage/ventes?')) return Response.json({ data: [vente()], stats: { totalVentes: TOTAL, nbVentes: 1 } })
    if (chemin === '/api/comptabilite/reglements' && init?.method === 'POST') {
      regle += Number(String(JSON.parse(init.body as string).montant).replace(',', '.'))
      return Response.json({ ok: true }, { status: 201 })
    }
    if (chemin === '/api/comptabilite/reglements?type=VenteProduit&id=1') {
      return Response.json({
        cible: { type: 'VenteProduit', id: 1 }, devise: 'EUR', libelle: 'Vente de lait fictive',
        montantTotal: TOTAL, montantPieceAvantAvoirs: TOTAL, montantRegle: regle, resteAPayer: reste(), tropPercu: 0,
        detaille: regle > 0, historiquePaye: false, historiqueDeclarePaye: false, reglements: [],
      })
    }
    throw new Error(`Requête inattendue : ${chemin}`)
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('élevage — règlements d’une vente (même défaut que D374)', () => {
  it('garde la fenêtre ouverte après un versement partiel, la liste se mettant à jour derrière', async () => {
    render(createElement(ProductionTab))
    fireEvent.click(await screen.findByRole('button', { name: 'Règlements' }))
    const dialogue = within(await screen.findByRole('dialog'))
    fireEvent.change(await dialogue.findByLabelText('Montant reçu ou versé'), { target: { value: '32,45' } })
    fireEvent.change(dialogue.getByLabelText('Mode de règlement'), { target: { value: 'Virement' } })
    fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer ce règlement' }))

    expect(await screen.findByText('Partiellement encaissé')).toBeTruthy()
    expect(lecturesVentes()).toBe(2)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(dialogue.getByText('Reste à payer').nextElementSibling?.textContent).toMatch(/^104,70\s€$/)
  })
})
