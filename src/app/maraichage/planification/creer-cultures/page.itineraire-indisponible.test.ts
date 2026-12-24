// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ resultat: {} as object, toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-annee-planification', () => ({
  useAnneePlanification: () => ({ annee: 2026, definirAnnee: vi.fn(), annees: [2026], pret: true }),
  useChargementPlanification: () => ({ resultat: m.resultat, chargement: false, erreur: false, recharger: vi.fn() }),
}))

import CreerCulturesPage from './page'

const etape = {
  plancheId: 'B1', plancheRef: 'p1', ilot: null, especeId: null, especeNom: null, especeCouleur: null, itpId: null, itpNom: null,
  annee: 2026, rotationAnnee: 2, rotationNbAnnees: 4, semaineSemis: null, semainePlantation: null, semaineRecolte: null,
  especesPresentes: [], etapeEntamee: false, itineraireIndisponible: true,
}
const afficher = (etapesNonSuivies: object[]) => {
  m.resultat = { data: [], etapesNonSuivies }
  render(createElement(CreerCulturesPage))
  return document.body.textContent ?? ''
}

afterEach(cleanup)

// Revue du 2026-12-22 : l'étape sautée en silence faisait dire que tout était créé.
describe('Créer les cultures : étape dont l’itinéraire n’est plus partagé', () => {
  it('la nomme avec sa raison, sans case à cocher, et ne dit pas que tout est créé', () => {
    const texte = afficher([etape])
    expect(texte).toContain('étape 2/4 : itinéraire indisponible')
    expect(texte).toContain("n'est plus partagé avec les autres membres")
    expect(texte).not.toContain('la planche porte déjà')
    expect(texte).not.toContain('Toutes les cultures sont déjà créées')
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
  })

  it('une planche déjà occupée garde son explication et sa case', () => {
    const texte = afficher([etape, { ...etape, plancheId: 'B2', itpId: 'i1', especeId: 'ail', especeNom: 'Ail', especesPresentes: ['Radis'], itineraireIndisponible: false }])
    expect(texte).toContain('la planche porte déjà')
    expect(texte).toContain('Déjà sur la planche en 2026 : Radis.')
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
  })
})
