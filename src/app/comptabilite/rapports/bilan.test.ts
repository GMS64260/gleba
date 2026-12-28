// @vitest-environment jsdom
/**
 * Onglet Bilan des Rapports : la date où s'arrêtent les postes (FB-02YDYI), le
 * crédit de TVA à l'actif et un résultat sans taxe (FB-VY5BVE, FB-FPG4WB).
 */
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@/hooks/use-toast', () => ({ useToast: () => m.outils }))
vi.mock('@/hooks/use-devise', () => ({ useDevise: () => 'EUR' }))
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { user: { id: 'compte-fictif' } }, status: 'authenticated' }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({}), usePathname: () => '/comptabilite/rapports', useSearchParams: () => new URLSearchParams() }))
const m = vi.hoisted(() => ({ outils: { toast: vi.fn() } }))

import Rapports from './page'

const modules = { potager: 0, verger: 0, elevage: 0, autre: 0 }
const nul = [{ monnaie: 'EUR', total: 0, count: 0 }]
/** Un matériel de 1 200 € TTC impayé, tel que la route le rend au réel ou en franchise. */
const bilan = (immobilisations: number, creditTVA: number, clientsARembourser = 0) => ({
  year: 2026, arreteAu: '2026-12-24', resultatHorsTaxes: creditTVA > 0,
  actif: { immobilisations, stocks: 0, creances: 0, creditTVA, disponibilites: 0 },
  passif: { capital: 0, resultatExercice: 0, dettesFournisseurs: 1200, clientsARembourser, tvaAPayer: 0, ecartEquilibrage: 0 },
  totalActif: 1200, totalPassif: 1200, diagnostic: { ecart: 0, ecartAbs: 0, severity: 'ok', reasons: [], capitalSaisi: false, dispoSaisies: false },
})
let reponse: { collecteTva: boolean; bilan: ReturnType<typeof bilan> }

beforeEach(() => {
  window.localStorage.clear()
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.startsWith('/api/comptabilite/stats?')) {
      return Response.json({
        stats: { revenus: 0, depenses: 1200, benefice: -1200, margePercent: null, collecteTva: reponse.collecteTva, revenusParDevise: nul, depensesParDevise: nul, beneficeParDevise: nul, revenusParModule: modules, depensesParModule: modules },
        charts: { mensuel: [], revenusParCategorie: [], depensesParCategorie: [], parModule: [] },
      })
    }
    if (url.startsWith('/api/comptabilite/bilan?')) return Response.json(reponse.bilan)
    if (/^\/api\/comptabilite\/(revenus|depenses)\?/.test(url)) return Response.json({ data: [], stats: { count: 0 } })
    return Response.json({ error: 'Non utilisé ici' }, { status: 409 })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

async function ouvrirBilan() {
  render(createElement(Rapports))
  fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Bilan' }), { button: 0, ctrlKey: false })
  await screen.findByText('Total ACTIF')
  // « Immobilisations corporelles21x · valeur après usure | 1 000,00 € » : une ligne par poste.
  return screen.getAllByRole('row').map((l) => Array.from(l.children, (c) => (c.textContent ?? '').replace(/\s/g, ' ')).join(' | '))
}

it('au réel : date d’arrêté, crédit de TVA à l’actif, résultat hors taxes', async () => {
  reponse = { collecteTva: true, bilan: bilan(1000, 200) }
  const lignes = await ouvrirBilan()
  expect(screen.getByText('Arrêté au 24/12/2026')).toBeTruthy()
  expect(lignes).toContain('Immobilisations corporelles21x · valeur après usure | 1 000,00 €')
  expect(lignes).toContain('Crédit de TVA4456 − 4457 · TVA à récupérer | 200,00 €')
  expect(lignes).toContain('Résultat de l\'exercice (hors taxes)12 · aucune usure de biens durables déduite | 0,00 €')
})

it('en franchise : aucun crédit de TVA ni mention de taxe', async () => {
  reponse = { collecteTva: false, bilan: bilan(1200, 0) }
  const lignes = await ouvrirBilan()
  expect(lignes.some((l) => l.startsWith('Crédit de TVA') || l.startsWith('À rembourser'))).toBe(false)
  expect(lignes).toContain('Résultat de l\'exercice12 · aucune usure de biens durables déduite | 0,00 €')
})

it('hors de France, ou pour un exercice d’avant la franchise : la taxe retirée du résultat se dit quand même', async () => {
  reponse = { collecteTva: false, bilan: bilan(1000, 200) }
  expect(await ouvrirBilan()).toContain('Résultat de l\'exercice (hors taxes)12 · aucune usure de biens durables déduite | 0,00 €')
})

it('l’argent à rembourser aux clients se lit au passif', async () => {
  reponse = { collecteTva: true, bilan: bilan(1000, 200, 45.91) }
  expect(await ouvrirBilan()).toContain('À rembourser aux clients411 · ventes annulées ou corrigées après paiement | 45,91 €')
})
