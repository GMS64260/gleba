// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Contre-revue du 2026-12-26 : la fiche d'un abattage
// laissait choisir un autre lot sans jamais l'enregistrer, et aucun écran ne
// permettait d'annuler un abattage saisi par erreur.
const m = vi.hoisted(() => ({
  toast: vi.fn(),
  confirmer: vi.fn(),
  router: { replace: vi.fn(), push: vi.fn() },
  recherche: new URLSearchParams('sub=abattages'),
  session: { data: { user: { id: 'eleveur-fictif' } }, status: 'authenticated' },
}))
vi.mock('next/navigation', () => ({
  useRouter: () => m.router,
  useSearchParams: () => m.recherche,
  usePathname: () => '/elevage',
}))
vi.mock('next-auth/react', () => ({ useSession: () => m.session }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-devise', () => ({ useDevise: () => 'EUR' }))
vi.mock('@/lib/global-dialog', () => ({ confirmDialog: m.confirmer, alertDialog: vi.fn() }))

import { avecEtatVu, vueVersion } from '@/lib/api/etat-vu'
import { ProductionTab } from './ProductionTab'

const espece = { id: 'poulet_test', nom: 'Poulet', couleur: null }
const DU_LOT = {
  id: 31, version: 3, date: '2026-10-05T00:00:00.000Z', quantite: 4, poidsVif: 10, poidsCarcasse: 7,
  destination: 'vente', prixVente: 60, factureId: null, lieu: null, nEtablissementDestination: null, notes: null,
  animal: null, lot: { id: 71, nom: 'Lot fermé par cet abattage', especeAnimale: espece },
}
const D_UN_ANIMAL = {
  ...DU_LOT, id: 32, quantite: 1, destination: 'auto_consommation', prixVente: null,
  animal: { id: 501, nom: 'Bête fictive', identifiant: 'FR-TEST-1', race: '', especeAnimale: espece }, lot: null,
}
let abattages: Array<Record<string, unknown>>
let reponseAnnulation: () => Response
const fetchMock = vi.fn<typeof fetch>()
const appels = (methode: string) => fetchMock.mock.calls.filter(([, init]) => init?.method === methode)

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
  window.history.replaceState(null, '', '/elevage?sub=abattages')
  abattages = [DU_LOT, D_UN_ANIMAL]
  reponseAnnulation = () => Response.json({ success: true })
  m.confirmer.mockResolvedValue(true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  fetchMock.mockImplementation(async (url, init) => {
    const chemin = String(url)
    if (init?.method === 'DELETE') {
      const reponse = reponseAnnulation()
      if (reponse.ok) abattages = abattages.filter((a) => a.id !== Number(new URL(chemin, 'http://localhost').searchParams.get('id')))
      return reponse
    }
    if (init?.method === 'PATCH') return Response.json({ data: DU_LOT })
    if (chemin.startsWith('/api/elevage/abattages?')) return Response.json({ data: abattages, stats: {} })
    // Le lot de l'abattage est clôturé : il n'est plus parmi les lots actifs.
    if (chemin.startsWith('/api/elevage/lots?')) return Response.json({ data: [{ id: 72, nom: 'Autre lot', quantiteActuelle: 9, especeAnimale: espece }] })
    throw new Error(`Requête inattendue : ${chemin}`)
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const ouvrir = async () => { render(createElement(ProductionTab)); await screen.findByText('Lot fermé par cet abattage') }

describe('élevage — corriger et annuler un abattage', () => {
  it('montre le lot de l’abattage sans proposer d’en changer, et l’enregistre inchangé', async () => {
    await ouvrir()
    fireEvent.click(screen.getByRole('button', { name: 'Modifier l’abattage du 05/10/2026, Lot fermé par cet abattage' }))
    const fiche = within(await screen.findByRole('dialog'))
    expect(fiche.getByText('Lot : Lot fermé par cet abattage')).toBeTruthy()
    expect(fiche.getByText(/annulez cet abattage dans la liste/)).toBeTruthy()
    expect(fiche.queryByLabelText('Lot *')).toBeNull()

    fireEvent.click(fiche.getByRole('button', { name: 'Mettre à jour' }))
    await waitFor(() => expect(appels('PATCH')).toHaveLength(1))
    expect(JSON.parse(String(appels('PATCH')[0][1]!.body))).toMatchObject({ id: 31, lotId: 71, versionLue: 3 })
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Abattage mis à jour' })))
  })

  it('corrige l’abattage d’un animal sans demander de lot', async () => {
    await ouvrir()
    fireEvent.click(screen.getByRole('button', { name: /^Modifier l’abattage.*Bête fictive/ }))
    const fiche = within(await screen.findByRole('dialog'))
    expect(fiche.getByText('Animal : Bête fictive · FR-TEST-1')).toBeTruthy()
    fireEvent.click(fiche.getByRole('button', { name: 'Mettre à jour' }))
    await waitFor(() => expect(appels('PATCH')).toHaveLength(1))
    expect(JSON.parse(String(appels('PATCH')[0][1]!.body))).toMatchObject({ id: 32, lotId: null })
  })

  it('corrige un ancien abattage dont la fiche a été supprimée, et dit ce que son annulation change', async () => {
    abattages = [DU_LOT, { ...D_UN_ANIMAL, id: 33, animal: null }]
    await ouvrir()
    fireEvent.click(screen.getByRole('button', { name: /^Modifier l’abattage.*fiche supprimée/ }))
    const fiche = within(await screen.findByRole('dialog'))
    expect(fiche.getByText('Lot ou animal : fiche supprimée')).toBeTruthy()
    fireEvent.click(fiche.getByRole('button', { name: 'Mettre à jour' }))
    await waitFor(() => expect(appels('PATCH')).toHaveLength(1))
    expect(JSON.parse(String(appels('PATCH')[0][1]!.body))).toMatchObject({ id: 33, lotId: null })

    m.confirmer.mockResolvedValueOnce(false)
    fireEvent.click(await screen.findByRole('button', { name: /^Annuler l’abattage.*fiche supprimée/ }))
    await waitFor(() => expect(m.confirmer.mock.calls.at(-1)?.[0]).toContain('le cheptel ne change pas'))
  })

  it('annule après avoir dit ce qui revient, puis relit la liste', async () => {
    await ouvrir()
    fireEvent.click(screen.getByRole('button', { name: 'Annuler l’abattage du 05/10/2026, Lot fermé par cet abattage' }))
    await waitFor(() => expect(screen.queryByText('Lot fermé par cet abattage')).toBeNull())
    expect(m.confirmer.mock.calls[0][0]).toMatch(/4 têtes\)\. Le lot retrouve 4 têtes\. La vente de 60,00\s€ sort des revenus\./)
    expect(appels('DELETE').map(([url]) => String(url))).toEqual([avecEtatVu('/api/elevage/abattages?id=31', vueVersion({ version: 3 }))])
    expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Abattage annulé' }))
  })

  // Fiche du 2027-01-01 : la question annonçait 4 têtes, le bureau en avait noté une de plus entre-temps.
  it('corrigé ailleurs pendant la question : rien n’est annulé, et la liste se relit', async () => {
    reponseAnnulation = () => {
      abattages = [{ ...DU_LOT, version: 4, quantite: 5 }, D_UN_ANIMAL]
      return Response.json({ error: 'Cet abattage a changé depuis que la question s’est affichée : rien n’a été annulé.', code: 'FICHE_CHANGEE' }, { status: 409 })
    }
    await ouvrir()
    const annuler = () => fireEvent.click(screen.getByRole('button', { name: 'Annuler l’abattage du 05/10/2026, Lot fermé par cet abattage' }))
    annuler()
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Abattage modifié ailleurs', description: expect.stringContaining('rien n’a été annulé') })))
    reponseAnnulation = () => Response.json({ success: true })
    await waitFor(() => { annuler(); expect(m.confirmer.mock.calls.at(-1)?.[0]).toContain('5 têtes') })
    await waitFor(() => expect(String(appels('DELETE').at(-1)![0])).toBe(avecEtatVu('/api/elevage/abattages?id=31', vueVersion({ version: 4 }))))
  })

  it('n’envoie rien si l’on garde l’abattage, et montre le refus de la route', async () => {
    m.confirmer.mockResolvedValueOnce(false)
    await ouvrir()
    const bouton = () => screen.getByRole('button', { name: /^Annuler l’abattage.*Bête fictive/ })
    fireEvent.click(bouton())
    await waitFor(() => expect(m.confirmer).toHaveBeenCalledTimes(1))
    expect(m.confirmer.mock.calls[0][0]).toContain('L’animal redevient présent dans le cheptel.')
    expect(appels('DELETE')).toHaveLength(0)

    reponseAnnulation = () => Response.json({ error: 'La facture F-1 est payée : émettez d’abord un avoir.' }, { status: 409 })
    fireEvent.click(bouton())
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Abattage non annulé', description: 'La facture F-1 est payée : émettez d’abord un avoir.',
    })))
    expect(screen.getByText('Bête fictive · FR-TEST-1')).toBeTruthy()
  })
})
