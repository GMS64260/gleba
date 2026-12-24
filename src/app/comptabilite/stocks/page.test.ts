// @vitest-environment jsdom

import { createElement } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StocksPage from './page'

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-devise', () => ({ useDevise: () => 'EUR' }))
vi.mock('@/lib/dashboard-navigation', () => ({ updateDashboardSearchParams: vi.fn() }))

const ligne = (id: string, module: string, valeur: number, alerteBas = false) => ({
  id, module, valeur, alerteBas,
  categorie: module === 'autre' ? 'Stock boutique' : 'Animaux',
  nom: `Article fictif ${id}`, stock: 1, unite: 'pièce', stockMin: null,
})

// D389 : trois lignes d'élevage et un produit boutique hors gestion (module « autre »).
const lignes = [
  ligne('e1', 'elevage', 10, true),
  ligne('e2', 'elevage', 10),
  ligne('e3', 'elevage', 10),
  ligne('b1', 'autre', 40),
]

beforeEach(() => {
  window.history.replaceState(null, '', '/comptabilite/stocks')
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url !== '/api/comptabilite/stocks') throw new Error(`Requête inattendue : ${url}`)
    return Response.json({
      data: lignes,
      alertes: lignes.filter((l) => l.alerteBas),
      stats: {
        totalItems: 4, alertes: 1, valeurTotale: 70,
        valeurParModule: { potager: 0, verger: 0, elevage: 30, autre: 40 },
        parModule: { potager: 0, verger: 0, elevage: 3, autre: 1 },
      },
      reconciliationPotager: null,
    })
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const totalArticles = () => screen.getByText(/^Total articles/).closest('.rounded-xl')!
  .querySelector('p.text-2xl')!.textContent
const pastilles = () => ['Maraîchage', 'Verger', 'Élevage', 'Autres stocks']
  .map((libelle) => screen.queryByTitle(libelle)?.textContent ?? null)

describe('stocks unifiés — tuile Répartition (D389)', () => {
  it('compte les « Autres stocks » et égale le total des articles', async () => {
    render(createElement(StocksPage))
    await screen.findByText('Article fictif b1')
    expect(totalArticles()).toBe('4')
    expect(pastilles()).toEqual(['0 M', '0 V', '3 E', '1 A'])
    expect(screen.getByText(/Autres 40,00/)).toBeTruthy()
  })

  it('suit le filtre « Uniquement les stocks bas » comme le total et la valeur', async () => {
    render(createElement(StocksPage))
    await screen.findByText('Article fictif b1')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Uniquement les stocks bas' }))
    expect(totalArticles()).toBe('1')
    expect(pastilles()).toEqual(['0 M', '0 V', '1 E', null])
    expect(screen.queryByText(/Autres 40,00/)).toBeNull()
  })
})
