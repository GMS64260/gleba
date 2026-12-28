// @vitest-environment jsdom
/**
 * Rapprochement d'un relevé avec des dépenses saisies « payées », le défaut du
 * formulaire : la liste des pièces doit dire leur montant, pas « reste 0,00 € ».
 */
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { user: { id: 'compte-fictif' } }, status: 'authenticated' }) }))
import BanquePage from './page'

const operation = {
  id: 'op1', compteId: 'c1', reference: 'csv:1', libelle: 'CB STATION FICTIVE', date: '2026-10-12T12:00:00.000Z', famille: 'releve',
  brut: -240, frais: 0, montant: -240, statut: 'comptabilisee', aVerifier: false, motifExclusion: null,
  restePrincipal: 240, resteFrais: 0, virementId: null, virementRapproche: false, especes: false, reglements: [],
}
const cible = (id: number, libelle: string, total: number, regle: number, detaille: boolean) => ({
  type: 'DepenseManuelle', id, libelle, sens: 'decaissement', devise: 'EUR', detaille, montantTotal: total, montantRegle: regle, resteAPayer: total - regle,
})

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.startsWith('/api/comptabilite/banque/candidats')) return Response.json({ data: [], curseurSuivant: null })
    if (url.startsWith('/api/comptabilite/reglements/cibles')) return Response.json({ data: [
      cible(1, 'Gazole', 240, 240, false), cible(2, 'Terreau', 300, 100, true), cible(3, 'Semences', 80, 0, false),
    ] })
    return Response.json({
      compteDemo: false, connexions: [], curseurSuivant: null, peutConnecter: false,
      configuration: { oauthDisponible: false, chiffrementDisponible: false },
      comptes: [{ id: 'c1', nom: 'Compte fictif', devise: 'EUR', source: 'releve', solde: null, soldeAu: null }],
      operations: [operation],
    })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('nomme le montant d’une dépense notée payée et le reste des autres', async () => {
  render(createElement(BanquePage))
  fireEvent.click(await screen.findByRole('button', { name: /^Rapprocher\s240/ }))
  await waitFor(() => expect(screen.getByRole('option', { name: /Gazole/ })).toBeTruthy())
  const libelle = (nom: RegExp) => screen.getByRole('option', { name: nom }).textContent!.replace(/\s/g, ' ')
  expect(libelle(/Gazole/)).toBe('Gazole · notée payée, 240,00 €')
  expect(libelle(/Terreau/)).toBe('Terreau · reste 200,00 €')
  expect(libelle(/Semences/)).toBe('Semences · reste 80,00 €')
})

it.each([
  ['un débit', -240, 'Saisir la dépense', 'depense'],
  ['un crédit', 240, 'Saisir la recette', 'vente'],
])('sans pièce à rapprocher, %s mène à la bonne saisie (FB-M9ATGE)', async (_nom, montant, lien, type) => {
  const habituel = vi.mocked(fetch).getMockImplementation()!
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    const reponse = await habituel(url, init)
    if (/candidats|cibles/.test(String(url))) return reponse
    const corps = await reponse.json()
    return Response.json({ ...corps, operations: [{ ...operation, brut: montant, montant }] })
  })
  render(createElement(BanquePage))
  fireEvent.click(await screen.findByRole('button', { name: /^Rapprocher\s/ }))
  expect((await screen.findByRole('link', { name: lien })).getAttribute('href')).toBe(`/comptabilite/transactions?tab=saisie&type=${type}`)
})

it('un refus s’affiche dans la fenêtre ouverte, et s’efface dès qu’on corrige', async () => {
  const habituel = vi.mocked(fetch).getMockImplementation()!
  vi.mocked(fetch).mockImplementation(async (url, init) => init?.method
    ? Response.json({ error: 'Refus fictif du serveur' }, { status: 409 }) : habituel(url, init))
  render(createElement(BanquePage))
  fireEvent.click(await screen.findByRole('button', { name: /^Exclure/ }))
  const fenetre = await screen.findByRole('dialog')
  const motif = fenetre.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')!
  fireEvent.change(motif, { target: { value: 'Virement personnel' } })
  fireEvent.click(screen.getByRole('button', { name: 'Confirmer l’exclusion' }))
  const alerte = await screen.findByText('Refus fictif du serveur')
  expect(fenetre.contains(alerte)).toBe(true)
  expect(screen.getAllByText('Refus fictif du serveur')).toHaveLength(1)
  fireEvent.change(motif, { target: { value: 'Virement personnel, compte joint' } })
  await waitFor(() => expect(screen.queryByText('Refus fictif du serveur')).toBeNull())
})
