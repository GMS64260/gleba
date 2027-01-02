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

// Contre-relecture du 2027-01-01 : la relecture ne rendait que la première page, et tout refus fermait la fenêtre.
it('un refus sur un mouvement venu de « Afficher la suite » garde la fenêtre ouverte : la relecture va jusqu’à lui', async () => {
  const habituel = vi.mocked(fetch).getMockImplementation()!
  const premier = { ...operation, id: 'op0', libelle: 'PRLV ASSURANCE FICTIVE', restePrincipal: 0, reglements: [{ id: 'r0', libelle: 'Assurance', montant: 240 }] }
  const lectures: string[] = []
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (init?.method) return Response.json({ error: 'Refus fictif du serveur' }, { status: 409 })
    const reponse = await habituel(url, init)
    if (/candidats|cibles/.test(String(url))) return reponse
    lectures.push(String(url))
    const corps = await reponse.json()
    return String(url).includes('curseur=page2')
      ? Response.json({ ...corps, operations: [operation], curseurSuivant: null })
      : Response.json({ ...corps, operations: [premier], curseurSuivant: 'page2' })
  })
  render(createElement(BanquePage))
  fireEvent.click(await screen.findByRole('button', { name: 'Afficher la suite' }))
  fireEvent.click(await screen.findByRole('button', { name: /^Rapprocher\s/ }))
  const fenetre = await screen.findByRole('dialog')
  await waitFor(() => expect(screen.getByRole('option', { name: /Semences/ })).toBeTruthy())
  fireEvent.change(screen.getByLabelText('Pièce à régler ou règlement existant'), { target: { value: 'DepenseManuelle:3' } })
  fireEvent.change(await screen.findByLabelText('Mode réellement utilisé'), { target: { value: 'Virement' } })
  const avant = lectures.length
  fireEvent.click(screen.getByRole('button', { name: 'Confirmer le rapprochement' }))
  expect(fenetre.contains(await screen.findByText('Refus fictif du serveur'))).toBe(true)
  // Relu après le refus : la première page, puis la suite jusqu'au mouvement ouvert.
  await waitFor(() => expect(lectures.slice(avant).map((u) => u.includes('curseur=page2'))).toEqual([false, true]))
  expect(screen.getByRole('dialog')).toBeTruthy()
  expect(screen.queryByText(/n’est plus dans les lignes affichées/)).toBeNull()
})

/**
 * Fiche du 2026-12-31 : la réponse d'un rapprochement perdue, la relecture montrait le mouvement
 * soldé, mais le dialogue gardait « Solde disponible : 10,25 € », le même montant et le bouton actif.
 */
const rapprocherSansReponse = async (resteAvant: number, resteApres: number, absentApres = false) => {
  const habituel = vi.mocked(fetch).getMockImplementation()!
  const envois: Array<{ montant: string; cleIdempotence: string }> = []
  let enregistre = false
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (init?.method === 'POST') {
      envois.push(JSON.parse(String(init.body)).rapprochement)
      // Le serveur enregistre le premier envoi ; sa réponse se perd.
      if (!enregistre) { enregistre = true; throw new TypeError('Pas de connexion au serveur. Réessayez.') }
      return Response.json({ data: {} })
    }
    const reponse = await habituel(url, init)
    if (/candidats|cibles/.test(String(url))) return reponse
    const corps = await reponse.json()
    const reste = enregistre ? resteApres : resteAvant
    // `absentApres` : le mouvement venait de « Afficher la suite », la relecture ne rend que la première page.
    return Response.json({ ...corps, operations: enregistre && absentApres ? [] : [{ ...operation, brut: -17.5, montant: -17.5, restePrincipal: reste, reglements: enregistre ? [{ id: 'r1', libelle: 'Semences', montant: resteAvant - resteApres }] : [] }] })
  })
  render(createElement(BanquePage))
  fireEvent.click(await screen.findByRole('button', { name: /^Rapprocher\s/ }))
  const fenetre = await screen.findByRole('dialog')
  await waitFor(() => expect(screen.getByRole('option', { name: /Semences/ })).toBeTruthy())
  fireEvent.change(screen.getByLabelText('Pièce à régler ou règlement existant'), { target: { value: 'DepenseManuelle:3' } })
  fireEvent.change(await screen.findByLabelText('Mode réellement utilisé'), { target: { value: 'Virement' } })
  fireEvent.click(screen.getByRole('button', { name: 'Confirmer le rapprochement' }))
  await waitFor(() => expect(envois).toHaveLength(1))
  return { fenetre, envois }
}

it('réponse perdue, mouvement soldé à la relecture : le dialogue se ferme et dit le rapprochement enregistré', async () => {
  await rapprocherSansReponse(10.25, 0)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByText('Rapprochement enregistré : ce mouvement est soldé, il ne reste rien à rapprocher.')).toBeTruthy()
  expect(screen.queryByText(/Pas de connexion au serveur/)).toBeNull()
})

// Contre-relecture du 2026-12-31 : le dialogue gardait son ancien solde et son bouton actif.
it('réponse perdue, mouvement absent de la relecture : le dialogue se ferme et dit où le retrouver', async () => {
  await rapprocherSansReponse(10.25, 0, true)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByText(/ce mouvement n’est plus dans les lignes affichées\. Retrouvez-le avec « Afficher la suite »/)).toBeTruthy()
})

it('réponse perdue, mouvement entamé à la relecture : le dialogue montre ce qui reste, et la part suivante a sa clé', async () => {
  const { fenetre, envois } = await rapprocherSansReponse(17.5, 10.25)
  await waitFor(() => expect(fenetre.textContent).toContain('Solde disponible : 10,25'))
  expect(fenetre.querySelector('[role="status"]')!.textContent!.replace(/\s/g, ' ')).toBe('Un rapprochement de 7,25 € est déjà enregistré sur ce mouvement. Il reste 10,25 € à rapprocher.')
  expect(screen.queryByText(/Pas de connexion au serveur/)).toBeNull()
  // La pièce se choisit de nouveau : rien ne part sur l'ancien choix.
  expect((screen.getByRole('button', { name: 'Confirmer le rapprochement' }) as HTMLButtonElement).disabled).toBe(true)
  // Les pièces sont relues elles aussi : leur reste a changé.
  await waitFor(() => expect(screen.getByRole('option', { name: /Semences/ })).toBeTruthy())
  await waitFor(() => expect((screen.getByLabelText('Pièce à régler ou règlement existant') as HTMLSelectElement).disabled).toBe(false))
  fireEvent.change(screen.getByLabelText('Pièce à régler ou règlement existant'), { target: { value: 'DepenseManuelle:3' } })
  await waitFor(() => expect((screen.getByLabelText('Pièce à régler ou règlement existant') as HTMLSelectElement).value).toBe('DepenseManuelle:3'))
  fireEvent.change(await screen.findByLabelText('Mode réellement utilisé'), { target: { value: 'Virement' } })
  fireEvent.click(screen.getByRole('button', { name: 'Confirmer le rapprochement' }))
  await waitFor(() => expect(envois).toHaveLength(2))
  expect(envois[1].montant).toBe('10.25')
  expect(envois[1].cleIdempotence).not.toBe(envois[0].cleIdempotence)
})

// QA-186 : la clé de cette fenêtre a déjà servi. Elle se ferme sur la liste relue au lieu de refuser sans fin.
it.each([
  ['DEJA_ENREGISTRE', 'Le premier envoi avait bien été enregistré : 80,00 €'],
  ['ENVOI_ANNULE', 'Ce versement avait bien été enregistré, puis il a été annulé'],
])('le serveur dit %s : la fenêtre se ferme et le message reste à l’écran', async (code, error) => {
  const habituel = vi.mocked(fetch).getMockImplementation()!
  vi.mocked(fetch).mockImplementation(async (url, init) => init?.method === 'POST'
    ? Response.json({ error, code }, { status: 409 }) : habituel(url, init))
  render(createElement(BanquePage))
  fireEvent.click(await screen.findByRole('button', { name: /^Rapprocher\s240/ }))
  await waitFor(() => expect(screen.getByRole('option', { name: /Semences/ })).toBeTruthy())
  fireEvent.change(screen.getByLabelText('Pièce à régler ou règlement existant'), { target: { value: 'DepenseManuelle:3' } })
  fireEvent.change(await screen.findByLabelText('Mode réellement utilisé'), { target: { value: 'Virement' } })
  fireEvent.click(screen.getByRole('button', { name: 'Confirmer le rapprochement' }))
  expect(await screen.findByText(error)).toBeTruthy()
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByText(error)).toBeTruthy()
})
