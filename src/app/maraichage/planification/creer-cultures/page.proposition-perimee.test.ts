// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ resultat: {} as object, toast: vi.fn(), recharger: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-annee-planification', () => ({
  useAnneePlanification: () => ({ annee: 2027, definirAnnee: vi.fn(), annees: [2027], pret: true }),
  useChargementPlanification: () => ({ resultat: m.resultat, chargement: false, erreur: false, recharger: m.recharger }),
}))

import CreerCulturesPage from './page'

const proposition = {
  plancheId: 'B1', plancheRef: 'p1', ilot: null, especeId: 'haricot', especeNom: 'Haricot', especeCouleur: null, itpId: 'itp-haricot', itpNom: 'Haricot de printemps',
  annee: 2027, semaineSemis: 15, semainePlantation: null, semaineRecolte: 27, surface: 12, existante: false, vue: 'p1|2027|itp-haricot|haricot|15||27|',
}
let reponse: object
const envois: Record<string, unknown>[] = []
beforeEach(() => {
  envois.length = 0
  m.toast.mockClear(); m.recharger.mockClear()
  reponse = { success: true, created: 1, cultures: [], ignorees: [], avertissements: [] }
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    envois.push(JSON.parse(String(init?.body)))
    return Response.json(reponse, { status: 201 })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const creerLaProposition = async () => {
  m.resultat = { data: [proposition], etapesNonSuivies: [] }
  render(createElement(CreerCulturesPage))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Tout sélectionner' }))
  fireEvent.click(screen.getByRole('button', { name: /Créer 1 culture/ }))
  await waitFor(() => expect(envois).toHaveLength(1))
}

// Fiche du 2026-12-31 : la proposition cochée avant un changement du plan créait sa culture.
describe('Créer les cultures : la proposition part avec ce que l’écran montrait', () => {
  it('chaque ligne envoyée porte l’empreinte servie avec la proposition', async () => {
    await creerLaProposition()
    expect(envois[0]).toEqual({ cultures: [{ plancheId: 'B1', plancheRef: 'p1', itpId: 'itp-haricot', annee: 2027, vue: proposition.vue }] })
  })

  it('écartée parce que le plan a changé : le motif est dit, rien n’est annoncé créé, et la liste se relit', async () => {
    reponse = { success: true, created: 0, cultures: [], avertissements: [], ignorees: [{ plancheId: 'B1', itpId: 'itp-haricot', motif: 'le plan de rotation de cette planche a changé depuis l’affichage : cette proposition n’est plus la sienne' }] }
    await creerLaProposition()
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({
      variant: 'destructive', title: 'Aucune culture créée',
      description: expect.stringContaining('B1 : le plan de rotation de cette planche a changé depuis l’affichage'),
    })))
    expect(m.recharger).toHaveBeenCalled()
  })
})
