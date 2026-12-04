// @vitest-environment jsdom
import { createElement } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

  it('n’applique que la dernière relecture des ventes quand deux réponses se croisent', async () => {
    render(createElement(ProductionTab))
    fireEvent.click(await screen.findByRole('button', { name: 'Règlements' }))
    // Chaque relecture des ventes attend désormais qu'on la libère, avec les
    // données du moment où elle a été demandée.
    const retenues: Array<() => void> = []
    const sansRetenue = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) => {
      if (!String(url).startsWith('/api/elevage/ventes?')) return sansRetenue(url, init)
      const reponse = await sansRetenue(url, init)
      return new Promise<Response>(resoudre => { retenues.push(() => resoudre(reponse)) })
    })
    const dialogue = within(await screen.findByRole('dialog'))
    for (const [montant, relectures] of [['32,45', 1], ['50', 2]] as const) {
      const enregistrer = await dialogue.findByRole('button', { name: 'Enregistrer ce règlement' })
      fireEvent.change(dialogue.getByLabelText('Montant reçu ou versé'), { target: { value: montant } })
      fireEvent.change(dialogue.getByLabelText('Mode de règlement'), { target: { value: 'Virement' } })
      fireEvent.click(enregistrer)
      await waitFor(() => expect(retenues).toHaveLength(relectures))
    }
    // La seconde relecture (reste 54,70 €) répond avant la première (reste 104,70 €).
    retenues[1]()
    expect(await screen.findByText(/reste : 54,70\s€/)).toBeTruthy()
    await act(async () => {
      retenues[0]()
      await new Promise(resoudre => setTimeout(resoudre, 50))
    })
    expect(screen.getByText(/reste : 54,70\s€/)).toBeTruthy()
  })

  it('garde le squelette de la nouvelle période quand une relecture dépassée répond', async () => {
    render(createElement(ProductionTab))
    fireEvent.click(await screen.findByRole('button', { name: 'Règlements' }))
    const retenues: Array<() => void> = []
    const sansRetenue = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) => {
      if (!String(url).startsWith('/api/elevage/ventes?')) return sansRetenue(url, init)
      const reponse = await sansRetenue(url, init)
      return new Promise<Response>(resoudre => { retenues.push(() => resoudre(reponse)) })
    })
    const dialogue = within(await screen.findByRole('dialog'))
    fireEvent.change(await dialogue.findByLabelText('Montant reçu ou versé'), { target: { value: '32,45' } })
    fireEvent.change(dialogue.getByLabelText('Mode de règlement'), { target: { value: 'Virement' } })
    fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer ce règlement' }))
    await waitFor(() => expect(retenues).toHaveLength(1))
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // Fenêtre fermée, la relecture d'après règlement toujours en route,
    // l'utilisateur change de période : lecture avec squelette.
    fireEvent.change(screen.getByLabelText('Période des ventes affichées'), { target: { value: 'toutes' } })
    await waitFor(() => expect(retenues).toHaveLength(2))
    const squelette = () => document.querySelectorAll('.animate-pulse').length > 0
    expect(squelette()).toBe(true)
    // La relecture dépassée répond la première, sans retirer le squelette…
    await act(async () => {
      retenues[0]()
      await new Promise(resoudre => setTimeout(resoudre, 50))
    })
    expect(squelette()).toBe(true)
    expect(screen.queryByRole('table')).toBeNull()
    // … que seule la lecture de la nouvelle période retire.
    retenues[1]()
    expect(await screen.findByText(/reste : 104,70\s€/)).toBeTruthy()
    expect(squelette()).toBe(false)
  })
})
