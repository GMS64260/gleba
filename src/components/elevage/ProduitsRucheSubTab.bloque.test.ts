// @vitest-environment jsdom
/**
 * Fiche du 2026-12-31 : la ruche annonçait « Stock disponible · Miel 1,75 kg » alors que la seule récolte
 * restante était bloquée, et que la sortie en refusait chaque gramme.
 */
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  toast: vi.fn(),
  garder: vi.fn(),
  router: { replace: vi.fn(), push: vi.fn() },
  recherche: new URLSearchParams(),
  session: { data: { user: { id: 'apiculteur-fictif' } }, status: 'authenticated' },
}))
vi.mock('next/navigation', () => ({ useRouter: () => m.router, useSearchParams: () => m.recherche, usePathname: () => '/elevage' }))
vi.mock('next-auth/react', () => ({ useSession: () => m.session }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/lib/creation-cliente', async (original) => ({ ...(await original<object>()), garderSousPortee: m.garder }))

import { ProduitsRucheSubTab } from './ProduitsRucheSubTab'
import { recoltesADetruire } from '@/lib/elevage/produits-ruche'

const recolte = (id: number, reste: { quantiteDisponible: number; quantiteBloquee: number; blocage: string | null }) => ({
  id, version: 1, date: '2026-12-20T00:00:00.000Z', produit: 'miel', quantite: id === 2 ? 2.125 : 1.125, unite: 'kg', numeroLot: `M-${id}`, notes: null, lot: null, animal: null, aVenir: false, ...reste,
})
const lecture = (bloque: boolean) => ({
  data: [
    recolte(2, bloque ? { quantiteDisponible: 0, quantiteBloquee: 1.75, blocage: 'Lot bloqué depuis le 31/12/2026 : analyse en attente' } : { quantiteDisponible: 1.75, quantiteBloquee: 0, blocage: null }),
    recolte(1, { quantiteDisponible: 0, quantiteBloquee: 0, blocage: null }),
  ],
  stats: [{ produit: 'miel', unite: 'kg', quantite: 3.25, nbRecoltes: 2 }],
  aVenir: [],
  stocks: [{ produit: 'miel', unite: 'kg', quantiteProduite: 3.25, sorti: 1.5, disponible: bloque ? 0 : 1.75, ...(bloque ? { bloque: 1.75 } : {}) }],
  mouvements: [], lots: [], ruches: [],
  porteeSortie: 'portee-ruche-fictive',
  meta: { annee: 2026, total: 2, affichees: 2 },
})

// Le composant a un paramètre par défaut, que `createElement` ne sait pas typer : il est rendu par un relais.
const Ecran = () => ProduitsRucheSubTab({ year: 2026 })
let bloque = true
/** La réponse de la sortie se perd en route. */
let perdue = false
const fetchMock = vi.fn<typeof fetch>()
const lectures = () => fetchMock.mock.calls.filter(([, init]) => !init?.method).length
beforeEach(() => {
  bloque = true
  perdue = false
  fetchMock.mockImplementation(async (_url, init) => {
    if (init?.method === 'POST') {
      if (perdue) throw new TypeError('Failed to fetch')
      return Response.json({ success: true, operationId: 'operation-fictive-0001' }, { status: 201 })
    }
    return Response.json(lecture(bloque))
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks() })


it('la carte annonce 0 kg disponible et nomme les 1,75 kg bloqués ; la ligne de la récolte le dit aussi', async () => {
  render(createElement(Ecran))
  const zone = (await screen.findByText(/Stock disponible · Miel/)).closest('div')!.parentElement!.parentElement as HTMLElement
  expect(within(zone).getByText(/^0 kg$/)).toBeTruthy()
  expect(within(zone).getByText(/Bloqué : 1,75 kg, en rayon mais hors du disponible/)).toBeTruthy()
  expect(within(zone).queryByText(/^1,75 kg$/)).toBeNull()
  // Sur la récolte : le bloqué, pas un « disponible » trompeur.
  await waitFor(() => expect(screen.getAllByText(/Bloqué : 1,75/).length).toBeGreaterThan(1))
  expect(screen.queryByText(/1,75 (kg )?disponible/)).toBeNull()
})

it('sans blocage, la carte garde 1,75 kg disponible et ne parle pas de blocage', async () => {
  bloque = false
  render(createElement(Ecran))
  const zone = (await screen.findByText(/Stock disponible · Miel/)).closest('div')!.parentElement!.parentElement as HTMLElement
  expect(within(zone).getByText(/^1,75 kg$/)).toBeTruthy()
  expect(screen.queryByText(/Bloqué :/)).toBeNull()
})

it('pour une destruction, la récolte bloquée se désigne avec son reste ; une récolte épuisée ne se propose pas', () => {
  const choix = recoltesADetruire(lecture(true).data, 'miel')
  expect(choix.map((c) => [c.recolte.id, c.reste, c.bloquee])).toEqual([[2, 1.75, true]])
  expect(recoltesADetruire(lecture(false).data, 'miel').map((c) => [c.recolte.id, c.reste, c.bloquee])).toEqual([[2, 1.75, false]])
  expect(recoltesADetruire(lecture(true).data, 'cire')).toEqual([])
})

// Fiche du 2026-12-31 : la même destruction, réponse perdue puis ressaisie après rechargement, comptait deux fois.
it('garde la portée reçue avec la lecture, et dit « Réponse non reçue » en relisant les sorties quand la réponse se perd', async () => {
  perdue = true
  render(createElement(Ecran))
  await screen.findByText(/Stock disponible · Miel/)
  expect(m.garder).toHaveBeenCalledWith('/api/elevage/stock-ruche', 'portee-ruche-fictive')
  fireEvent.click(screen.getByRole('button', { name: /Nouvelle sortie/ }))
  const quantite = await screen.findByLabelText(/Quantité/)
  fireEvent.change(quantite, { target: { value: '0.125' } })
  const avant = lectures()
  fireEvent.submit(quantite.closest('form')!)
  await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Réponse non reçue' })))
  expect(m.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'Stock de la ruche' }))
  await waitFor(() => expect(lectures()).toBeGreaterThan(avant))
})
