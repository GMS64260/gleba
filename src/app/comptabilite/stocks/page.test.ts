// @vitest-environment jsdom

import { createElement } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StocksPage from './page'

// Objet stable : un objet neuf à chaque rendu relancerait la lecture sans fin.
const outils = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => outils }))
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

describe('stocks unifiés — un seul message quand rien ne s’affiche (FB-1SJ7DV)', () => {
  const lire = async (data: object[]) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data, alertes: [], stats: { totalItems: data.length, alertes: 0, valeurTotale: 0, parModule: {} }, reconciliationPotager: null })))
    render(createElement(StocksPage))
  }

  it('filtre sans article bas : le stock n’est pas dit vide', async () => {
    await lire([ligne('e1', 'elevage', 10)])
    await screen.findByText('Article fictif e1')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Uniquement les stocks bas' }))
    expect(screen.getByText('Aucun article sous le seuil minimum pour ce filtre.')).toBeTruthy()
    expect(screen.queryByText('Aucun stock enregistré')).toBeNull()
  })

  it('sans aucun article : le stock est vide, filtre coché ou non', async () => {
    await lire([])
    await screen.findByText('Aucun stock enregistré')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Uniquement les stocks bas' }))
    expect(screen.getByText('Aucun stock enregistré')).toBeTruthy()
    expect(screen.queryByText(/sous le seuil minimum/)).toBeNull()
  })
})

describe('stocks unifiés — ce qui est affiché', () => {
  it('dit que les stocks n’ont pas été lus au lieu d’« Aucun stock enregistré »', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'Panne fictive' }, { status: 500 })))
    render(createElement(StocksPage))
    expect((await screen.findByRole('alert')).textContent).toBe('Impossible de charger les stocks. Actualisez la page.')
    expect(screen.queryByText('Aucun stock enregistré')).toBeNull()
  })

  it('écrit les quantités à la française et ne dit pas « OK » sans seuil minimum', async () => {
    const article = (id: string, stock: number, stockMin: number | null, alerteBas = false) =>
      ({ ...ligne(id, 'potager', 10, alerteBas), stock, unite: 'kg', stockMin })
    // 12,3 kg et 7,9 kg de la même espèce : la somme rendue par le serveur.
    const data = [article('a1', 12.3 + 7.9, null), article('a2', 1250.5, 100), article('a3', 2.5, 7.5, true)]
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data, alertes: [data[2]], stats: { totalItems: 3, alertes: 1, valeurTotale: 30, parModule: {} }, reconciliationPotager: null })))
    render(createElement(StocksPage))
    await screen.findByText('Article fictif a1')
    const cellules = (nom: string) => [...screen.getAllByText(`Article fictif ${nom}`).at(-1)!.closest('tr')!.cells].map((c) => c.textContent!.replace(/\s/g, ' ').trim())
    expect(cellules('a1')).toEqual(['Maraîchage', 'Article fictif a1', '20,2 kg', '-', '10,00 €', '-'])
    expect(cellules('a2')).toEqual(['Maraîchage', 'Article fictif a2', '1 250,5 kg', '100 kg', '10,00 €', 'OK'])
    expect(cellules('a3')).toEqual(['Maraîchage', 'Article fictif a3', '2,5 kg', '7,5 kg', '10,00 €', 'Bas'])
  })
})
