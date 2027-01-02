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
  nbPlants: 0, stockActuel: 0, aPreciser: false, aCommander: 0, cultures: [{ plancheId: '', surface: 0, nbPlants: 0 }], ...o,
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
    const texte = afficher([besoin('Tomate', { aPreciser: true })])
    expect(texte).toContain('sans planche')
    expect(texte).toContain('À préciser')
    expect(screen.queryAllByText('OK')).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Export' }))
    expect(m.csv.mock.calls[0][1][1]).toEqual(['Tomate', '', '19', '', 0, 0, 0, 'à préciser', 'sans planche'])
  })

  it('un besoin couvert par le stock reste « OK »', () => {
    const texte = afficher([besoin('Poireau', { nbPlants: 20, stockActuel: 22, cultures: [{ plancheId: 'P1', surface: 4, nbPlants: 20 }] })])
    expect(screen.queryAllByText('OK').length).toBeGreaterThan(0)
    expect(texte).not.toContain('À préciser')
  })

  // QA-134 : sans cette mention, 48 plants en stock sur 70 restaient inexpliqués.
  it('dit quand des plants du stock sont déjà pris avant la semaine 1', () => {
    const ligne = { nbPlants: 50, stockActuel: 48, aCommander: 7, cultures: [{ plancheId: 'P1', surface: 4, nbPlants: 50 }] }
    expect(afficher([besoin('Laitue', { ...ligne, stockPrisAvant: 22 })])).toContain('dont 22 déjà pris avant la semaine 1')
    cleanup()
    expect(afficher([besoin('Laitue', ligne)])).not.toContain('semaine 1')
  })
})

// QA-184 : les vingt tomates repiquées restaient à commander.
it('garde le besoin de la saison et nomme ce qui est en place, à l’écran comme dans le fichier', () => {
  const planche = (nbPlants: number) => ({ cultures: [{ plancheId: 'P1', surface: 4, nbPlants }] })
  afficher([
    besoin('Tomate', { nbPlants: 20, dejaPlantes: 20, ...planche(20) }),
    besoin('Laitue', { nbPlants: 50, dejaPlantes: 30, stockActuel: 35, stockPlante: 30, aCommander: 17, ...planche(50) }),
    besoin('Poireau', { nbPlants: 20, aCommander: 22, ...planche(20) }),
    besoin('Céleri', { nbPlants: 20, dejaPlantes: 20, stockActuel: 20, stockPlante: 20, aPreciser: true, ...planche(20) }),
  ])
  const ligne = (nom: string) => screen.getAllByText(nom)[0].closest('tr')!.textContent
  expect(ligne('Tomate')).toMatch(/20déjà plantés-OK/)
  expect(ligne('Laitue')).toMatch(/50dont 30 déjà plantés35dont 30 plantés depuis le comptage17/)
  expect(ligne('Poireau')).not.toMatch(/plantés|OK/)
  expect(ligne('Céleri')).toMatch(/20déjà plantés20plantés depuis le comptageÀ préciser/)

  fireEvent.click(screen.getByRole('button', { name: 'Export' }))
  const [titres, ...lignes] = m.csv.mock.calls[0][1] as unknown[][]
  const colonnes = ['Espèce', 'Nb plants', 'Déjà plantés', 'Stock', 'Stock planté depuis le comptage', 'À commander'].map((t) => titres.indexOf(t))
  expect(lignes.map((l) => colonnes.map((c) => l[c]))).toEqual([
    ['Tomate', 20, 20, 0, 0, 0], ['Laitue', 50, 30, 35, 30, 17], ['Poireau', 20, 0, 0, 0, 22], ['Céleri', 20, 20, 20, 20, 'à préciser'],
  ])
})

// Fiches du 2026-12-31 : « serre-b », affichée, rendait zéro résultat ; la carte disait « sans stock » avec 90 plants.
describe('Plants nécessaires : recherche par planche et récapitulatif', () => {
  const tomates = [
    besoin('Tomate', { varieteId: 'v1', varieteNom: 'Cœur fictif', semainePlantation: 11, nbPlants: 50, stockActuel: 55, aCommander: 0, cultures: [{ plancheId: 'serre-a', surface: 10, nbPlants: 50 }] }),
    besoin('Tomate', { varieteId: 'v1', varieteNom: 'Cœur fictif', semainePlantation: 14, nbPlants: 50, stockActuel: 15, aCommander: 40, cultures: [{ plancheId: 'serre-b', surface: 10, nbPlants: 50 }] }),
  ]

  it('le nom d’une planche affichée retrouve sa ligne, et l’export ne garde qu’elle', async () => {
    afficher(tomates)
    fireEvent.change(screen.getByPlaceholderText(/Rechercher/), { target: { value: 'serre-b' } })
    await vi.waitFor(() => expect(screen.queryByText(/serre-a/)).toBeNull())
    expect(screen.getByText(/serre-b/)).toBeTruthy()
    expect(screen.queryByText(/Aucune ligne ne correspond/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Export' }))
    const lignes = m.csv.mock.calls[0][1] as unknown[][]
    expect(lignes).toHaveLength(2)
    expect(lignes[1]).toEqual(['Tomate', 'Cœur fictif', '14', 50, 0, 15, 0, 40, 'serre-b'])
  })

  it('une espèce en partie couverte est dite « en stock insuffisant », pas « sans stock »', () => {
    m.resultat = { data: tomates, stats: { nbEspeces: 1, totalPlants: 100, totalCultures: 2, totalACommander: 40, especesSansStock: 0, especesACompleter: 1, parSemaine: {} } }
    render(createElement(PlantsPage))
    const texte = document.body.textContent ?? ''
    expect(texte).toContain('1 espèce en stock insuffisant')
    expect(texte).not.toContain('sans stock')
  })

  it('sans aucun plant, l’espèce reste « sans stock »', () => {
    m.resultat = { data: [besoin('Chou', { nbPlants: 10, aCommander: 11, cultures: [{ plancheId: 'B1', surface: 2, nbPlants: 10 }] })], stats: { nbEspeces: 1, totalPlants: 10, totalCultures: 1, totalACommander: 11, especesSansStock: 2, parSemaine: {} } }
    render(createElement(PlantsPage))
    expect(document.body.textContent).toContain('2 espèces sans stock')
  })
})

