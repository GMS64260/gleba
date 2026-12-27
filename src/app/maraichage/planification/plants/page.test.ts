// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ resultat: {} as object, csv: vi.fn() }))
vi.mock('@/hooks/use-annee-planification', () => ({
  useAnneePlanification: () => ({ annee: 2026, definirAnnee: vi.fn(), annees: [2026], pret: true }),
  useChargementPlanification: () => ({ resultat: m.resultat, chargement: false, erreur: false, recharger: vi.fn() }),
}))
vi.mock('../export-csv', () => ({ telechargerCsv: m.csv }))

import PlantsPage from './page'

const besoin = (especeNom: string, o: object) => ({
  especeId: especeNom, especeNom, especeCouleur: null, varieteId: null, varieteNom: null, semainePlantation: 19,
  nbPlants: 0, stockActuel: 0, aCommander: 0, cultures: [{ plancheId: '', surface: 0, nbPlants: 0 }], ...o,
})
const afficher = (data: object[]) => {
  m.resultat = { data, stats: { nbEspeces: 1, totalPlants: 0, totalCultures: 1, totalACommander: 0, especesSansStock: 0, parSemaine: {} } }
  render(createElement(PlantsPage))
  return document.body.textContent ?? ''
}

beforeEach(() => {
  m.csv.mockClear()
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('Plants nécessaires : une culture sans planche ni quantité', () => {
  it('a un besoin « À préciser », jamais « OK », à l’écran comme dans le fichier', () => {
    const texte = afficher([besoin('Tomate', {})])
    expect(texte).toContain('sans planche')
    expect(texte).toContain('À préciser')
    expect(screen.queryAllByText('OK')).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Export' }))
    expect(m.csv.mock.calls[0][1][1]).toEqual(['Tomate', '', '19', '', 0, 'à préciser', 'sans planche'])
  })

  it('un besoin couvert par le stock reste « OK »', () => {
    const texte = afficher([besoin('Poireau', { nbPlants: 20, stockActuel: 22, cultures: [{ plancheId: 'P1', surface: 4, nbPlants: 20 }] })])
    expect(screen.queryAllByText('OK').length).toBeGreaterThan(0)
    expect(texte).not.toContain('À préciser')
  })
})
