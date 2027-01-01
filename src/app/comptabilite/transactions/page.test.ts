// @vitest-environment jsdom
import { createElement } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TransactionsPage from './page'
import { ContexteDroitEcriture, PHRASE_CONSULTATION } from '@/components/exploitation/ZoneSaisie'

// Objets stables : un objet neuf à chaque rendu relancerait les chargements.
const m = vi.hoisted(() => ({
  toast: vi.fn(),
  router: { replace: vi.fn(), push: vi.fn() },
  recherche: { valeur: new URLSearchParams('tab=revenus') },
  session: { data: { user: { id: 'compte-fictif' } }, status: 'authenticated' },
}))
vi.mock('next/navigation', () => ({
  useRouter: () => m.router,
  useSearchParams: () => m.recherche.valeur,
  usePathname: () => '/comptabilite/transactions',
}))
vi.mock('next-auth/react', () => ({ useSession: () => m.session }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-devise', () => ({ useDevise: () => 'EUR' }))

// D374 : vente saisie à la main, 137,15 € TTC, pas encore encaissée.
const TOTAL = 137.15
interface Versement {
  id: string; montant: number; date: string; modeReglement: string; reference: null; notes: null
  annuleLe: string | null; motifAnnulation: string | null; operationBancaireId: null
}
let versements: Versement[]
let attenteRevenus: Promise<void> | null
const regle = () => Math.round(versements.filter((v) => !v.annuleLe).reduce((s, v) => s + v.montant, 0) * 100) / 100
const reste = () => Math.round((TOTAL - regle()) * 100) / 100
const vente = () => ({
  id: 'vente-manuelle-fictive', source: 'VenteManuelle', sourceId: 1, module: 'potager', date: '2026-12-01',
  description: 'Vente de légumes fictive', quantite: null, unite: null, prixUnitaire: null, montant: TOTAL,
  client: 'Client fictif', paye: false, modeReglement: 'Virement', monnaie: 'EUR', categorie: 'Ventes de légumes',
  comptable: true, corrigeable: true, reglementsDisponibles: true, montantRegle: regle(), resteAPayer: reste(),
})
const fetchMock = vi.fn<typeof fetch>()
const lecturesRevenus = () => fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/comptabilite/revenus?')).length

beforeEach(() => {
  vi.clearAllMocks()
  versements = []
  attenteRevenus = null
  m.recherche.valeur = new URLSearchParams('tab=revenus')
  window.history.replaceState(null, '', '/comptabilite/transactions?tab=revenus')
  window.localStorage.clear()
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  fetchMock.mockImplementation(async (url, init) => {
    const chemin = String(url)
    if (chemin.startsWith('/api/comptabilite/revenus?')) {
      if (attenteRevenus) await attenteRevenus
      return Response.json({ data: [vente()], stats: { total: TOTAL, count: 1, parModule: { potager: TOTAL }, parCategorie: [] } })
    }
    if (chemin.startsWith('/api/comptabilite/depenses?')) return Response.json({ data: [], stats: { total: 0, count: 0, parModule: {}, parCategorie: [] } })
    if (chemin.startsWith('/api/comptabilite/sources?')) return Response.json({ sources: [] })
    if (chemin === '/api/comptabilite/reglements' && init?.method === 'POST') {
      const corps = JSON.parse(init.body as string)
      versements = [...versements, {
        id: `versement-fictif-${versements.length + 1}`, montant: Number(String(corps.montant).replace(',', '.')),
        date: corps.date, modeReglement: corps.modeReglement, reference: null, notes: null,
        annuleLe: null, motifAnnulation: null, operationBancaireId: null,
      }]
      return Response.json({ data: versements.at(-1) }, { status: 201 })
    }
    if (chemin === '/api/comptabilite/reglements' && init?.method === 'DELETE') {
      const corps = JSON.parse(init.body as string)
      versements = versements.map((v) => v.id === corps.id ? { ...v, annuleLe: '2026-12-02T10:00:00.000Z', motifAnnulation: corps.motif } : v)
      return Response.json({ ok: true })
    }
    if (chemin === '/api/comptabilite/reglements?type=VenteManuelle&id=1') {
      return Response.json({
        cible: { type: 'VenteManuelle', id: 1 }, devise: 'EUR', libelle: 'Vente de légumes fictive',
        montantTotal: TOTAL, montantPieceAvantAvoirs: TOTAL, montantRegle: regle(), resteAPayer: reste(), tropPercu: 0,
        detaille: versements.length > 0, historiquePaye: false, historiqueDeclarePaye: false, reglements: versements,
      })
    }
    throw new Error(`Requête inattendue : ${chemin}`)
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function resteDansLaFenetre(dialogue: ReturnType<typeof within>) {
  return dialogue.getByText('Reste à payer').nextElementSibling?.textContent
}

describe('transactions — fenêtre des règlements d’une vente (D374)', () => {
  it('reste ouverte après un versement puis son annulation, la liste se mettant à jour derrière', async () => {
    render(createElement(TransactionsPage))
    expect(await screen.findByText('À encaisser')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Règlements' }))
    const dialogue = within(await screen.findByRole('dialog'))
    fireEvent.change(await dialogue.findByLabelText('Montant reçu ou versé'), { target: { value: '32,45' } })
    fireEvent.change(dialogue.getByLabelText('Mode de règlement'), { target: { value: 'Virement' } })
    fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer ce règlement' }))

    // La liste relue montre le règlement partiel…
    expect(await screen.findByText(/^Partiel · reste 104,70\s€$/)).toBeTruthy()
    expect(lecturesRevenus()).toBe(2)
    // … et la fenêtre, restée ouverte, le versement et le reste à payer.
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(resteDansLaFenetre(dialogue)).toMatch(/^104,70\s€$/)
    expect(dialogue.getByText(/· Virement · 32,45\s€$/)).toBeTruthy()

    fireEvent.click(dialogue.getByRole('button', { name: 'Annuler la saisie' }))
    fireEvent.change(dialogue.getByLabelText('Motif'), { target: { value: 'Erreur de saisie fictive' } })
    fireEvent.click(dialogue.getByRole('button', { name: 'Confirmer l’annulation' }))

    expect(await screen.findByText('À encaisser')).toBeTruthy()
    expect(lecturesRevenus()).toBe(3)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(resteDansLaFenetre(dialogue)).toMatch(/^137,15\s€$/)
    expect(dialogue.getByText('Annulé')).toBeTruthy()
  })

  it('garde le chargement visible quand le filtre d’atelier change', async () => {
    const { rerender } = render(createElement(TransactionsPage))
    expect(await screen.findByRole('table')).toBeTruthy()

    let liberer!: () => void
    attenteRevenus = new Promise((resolve) => { liberer = resolve })
    m.recherche.valeur = new URLSearchParams('tab=revenus&module=potager')
    rerender(createElement(TransactionsPage))

    await waitFor(() => expect(screen.queryByRole('table')).toBeNull())
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/^\/api\/comptabilite\/revenus\?.*module=potager/))
    await act(async () => liberer())
    expect(await screen.findByRole('table')).toBeTruthy()
  })
})

describe('transactions — détail par source', () => {
  it('une facture partagée entre deux ateliers ne compte qu’une fois au total (FB-T6US3I)', async () => {
    const habituel = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) => {
      if (!String(url).startsWith('/api/comptabilite/sources?')) return habituel(url, init)
      const facture = { source: 'facture', label: 'Factures', monnaie: 'EUR', count: 1 }
      return Response.json({ sources: [{ ...facture, module: 'verger', montant: 21.1 }, { ...facture, module: 'potager', montant: 10.55 }] })
    })
    render(createElement(TransactionsPage))
    fireEvent.click(await screen.findByRole('button', { name: /viennent ces chiffres/ }))
    const detail = within(document.getElementById('sources-revenus-detail')!)
    await waitFor(() => expect(detail.getAllByText('Factures')).toHaveLength(2))
    const cellules = within(detail.getByText('Total').closest('tr')!).getAllByRole('cell').map((c) => c.textContent)
    expect(cellules).toEqual(['Total', '1', expect.stringMatching(/^31,65\s€$/)])
  })
})

describe('transactions — catégorie d’une dépense (FB-AGGHEX)', () => {
  // jsdom n'a pas scrollIntoView, que la liste ouverte appelle.
  beforeEach(() => { Element.prototype.scrollIntoView = vi.fn() })
  afterEach(() => { Reflect.deleteProperty(Element.prototype, 'scrollIntoView') })

  it.each([
    ['choisie à la correction, elle part sous la clé de la saisie', true, { categorie: 'fertilisants' }],
    ['laissée vide, une ancienne dépense garde la sienne', false, { description: 'Engrais corrigé' }],
  ])('engrais : %s', async (_cas, choisie, envoye) => {
    m.recherche.valeur = new URLSearchParams('tab=depenses')
    const corps: Array<Record<string, unknown>> = []
    const habituel = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) => {
      if (init?.method === 'PATCH') {
        corps.push(JSON.parse(init.body as string))
        return Response.json({ data: {} })
      }
      if (!String(url).startsWith('/api/comptabilite/depenses?')) return habituel(url, init)
      const depense = { ...vente(), source: 'DepenseManuelle', sourceId: 7, description: 'Engrais fictif', fournisseur: null, categorie: 'Engrais et amendements' }
      return Response.json({ data: [depense], stats: { total: TOTAL, count: 1, parModule: { potager: TOTAL }, parCategorie: [] } })
    })
    render(createElement(TransactionsPage))
    fireEvent.click(await screen.findByTitle('Corriger cette écriture'))
    const dialogue = within(await screen.findByRole('dialog'))
    if (choisie) {
      fireEvent.keyDown(dialogue.getByLabelText('Catégorie'), { key: 'ArrowDown' })
      fireEvent.keyDown(await screen.findByRole('option', { name: 'Engrais et amendements' }), { key: 'Enter' })
    } else fireEvent.change(dialogue.getByLabelText('Description'), { target: { value: 'Engrais corrigé' } })
    fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(corps).toEqual([{ id: 7, ...envoye }]))
  })
})

describe('transactions — correction et chargement', () => {
  it.each([
    ['un montant tapé avec un séparateur de milliers', /^Montant TTC/, '1 250,50', { montant: 1250.5 }],
    ['le client effacé', 'Client', '', { clientNom: null }],
  ])('corrige %s', async (_cas, champ, value, envoye) => {
    const corps: Array<Record<string, unknown>> = []
    const habituel = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) => {
      if (init?.method !== 'PATCH') return habituel(url, init)
      corps.push(JSON.parse(init.body as string))
      return Response.json({ data: {} })
    })
    render(createElement(TransactionsPage))
    fireEvent.click(await screen.findByTitle('Corriger cette écriture'))
    const dialogue = within(await screen.findByRole('dialog'))
    fireEvent.change(dialogue.getByLabelText(champ), { target: { value } })
    fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(corps).toEqual([{ id: 1, ...envoye }]))
  })

  it.each([
    ['le solde d’une réservation peut rester « À crédit »', true, true],
    ['un acompte de réservation est déjà reçu : « À crédit » ne se propose pas', false, false],
  ])('%s', async (_cas, reglementsDisponibles, propose) => {
    const habituel = fetchMock.getMockImplementation()!
    const ligne = { ...vente(), corrigeable: false, reglementsDisponibles, ecriture: { id: 1, suivi: { modeReglement: 'Chèque' } } }
    fetchMock.mockImplementation(async (url, init) => String(url).startsWith('/api/comptabilite/revenus?')
      ? Response.json({ data: [ligne], stats: { total: TOTAL, count: 1, parModule: { potager: TOTAL }, parCategorie: [] } })
      : habituel(url, init))
    render(createElement(TransactionsPage))
    fireEvent.click(await screen.findByText('Règlement et pièce'))
    const modes = within(await screen.findByRole('dialog')).getByLabelText<HTMLSelectElement>('Mode de règlement')
    expect(modes.value).toBe('Chèque')
    expect([...modes.options].some((o) => o.value === 'À crédit')).toBe(propose)
  })

  // Fiche du 2027-01-01 : « Encaissé » préparé au téléphone sur 137,15 €, montant corrigé au bureau ; l'envoi soldait le nouveau montant.
  it('montant changé ailleurs : rien n’est soldé, la fenêtre montre le nouveau montant et garde le choix', async () => {
    const corps: Array<[string | null, Record<string, unknown>]> = []
    const habituel = fetchMock.getMockImplementation()!
    let ligne = { ...vente(), reglementsDisponibles: false, modeReglement: null, vu: 'vu-1' } as Record<string, unknown>
    fetchMock.mockImplementation(async (url, init) => {
      if (init?.method === 'PATCH') {
        const vu = new URL(String(url), 'http://localhost').searchParams.get('vu')
        corps.push([vu, JSON.parse(init.body as string)])
        return vu === ligne.vu ? Response.json({ data: {} }) : Response.json({ error: 'Modifiée ailleurs.', code: 'FICHE_CHANGEE' }, { status: 409 })
      }
      return String(url).startsWith('/api/comptabilite/revenus?')
        ? Response.json({ data: [ligne], stats: { total: TOTAL, count: 1, parModule: { potager: TOTAL }, parCategorie: [] } })
        : habituel(url, init)
    })
    render(createElement(TransactionsPage))
    fireEvent.click(await screen.findByTitle('Corriger cette écriture'))
    const dialogue = within(await screen.findByRole('dialog'))
    fireEvent.change(dialogue.getByLabelText('Mode de règlement'), { target: { value: 'Virement' } })
    ligne = { ...ligne, montant: 200, vu: 'vu-2' }
    fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Écriture modifiée ailleurs', description: expect.stringMatching(/maintenant de 200,00/) })))
    await waitFor(() => expect(dialogue.getByLabelText<HTMLInputElement>(/^Montant TTC/).value).toBe('200'))
    expect(dialogue.getByLabelText<HTMLSelectElement>('Mode de règlement').value).toBe('Virement')
    fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(corps).toHaveLength(2))
    expect(corps[1][0]).toBe('vu-2')
    expect(corps[1][1]).toMatchObject({ modeReglement: 'Virement' })
    expect(corps[1][1]).not.toHaveProperty('montant')
  })

  it('corriger une écriture : le client et le n° de pièce vidés sont effacés, une description vide est refusée (FB-J0K81H)', async () => {
    const corps: Array<Record<string, unknown>> = []
    const habituel = fetchMock.getMockImplementation()!
    const ligne = { ...vente(), reglementsDisponibles: false, numeroPiece: 'P-12' }
    fetchMock.mockImplementation(async (url, init) => {
      if (init?.method === 'PATCH') { corps.push(JSON.parse(init.body as string)); return Response.json({ data: {} }) }
      return String(url).startsWith('/api/comptabilite/revenus?')
        ? Response.json({ data: [ligne], stats: { total: TOTAL, count: 1, parModule: { potager: TOTAL }, parCategorie: [] } })
        : habituel(url, init)
    })
    render(createElement(TransactionsPage))
    fireEvent.click(await screen.findByTitle('Corriger cette écriture'))
    const dialogue = within(await screen.findByRole('dialog'))
    expect(dialogue.getByText(/Vider le client ou le\s+n° de pièce l'efface/)).toBeTruthy()
    expect(dialogue.queryByText(/champ laissé vide reste inchangé/)).toBeNull()
    fireEvent.change(document.getElementById('edit-tiers')!, { target: { value: '' } })
    fireEvent.change(document.getElementById('edit-piece')!, { target: { value: '' } })
    fireEvent.change(dialogue.getByLabelText('Description'), { target: { value: '  ' } })
    fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Description manquante' })))
    expect(corps).toEqual([])
    fireEvent.change(dialogue.getByLabelText('Description'), { target: { value: 'Vente de légumes fictive' } })
    fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(corps).toHaveLength(1))
    expect(corps[0]).toMatchObject({ clientNom: null, numeroPiece: null })
    expect(corps[0]).not.toHaveProperty('description')
  })

  it('en consultation, la saisie est verrouillée et le dit avant qu’on la remplisse (FB-MEN7W7)', async () => {
    m.recherche.valeur = new URLSearchParams('tab=saisie')
    window.history.replaceState(null, '', '/comptabilite/transactions?tab=saisie')
    render(createElement(ContexteDroitEcriture.Provider, { value: false }, createElement(TransactionsPage)))
    const bouton = await screen.findByRole('button', { name: /^Enregistrer la/ })
    expect(bouton.matches(':disabled')).toBe(true)
    expect(screen.getByText(PHRASE_CONSULTATION)).toBeTruthy()
  })

  it('une récolte vendue, mise « À crédit » par erreur, redevient encaissée', async () => {
    const corps: Array<Record<string, unknown>> = []
    let paye = true
    let mode: string | null = null
    const habituel = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) => {
      if (init?.method === 'PATCH') {
        corps.push(JSON.parse(init.body as string))
        mode = corps.at(-1)!.modeReglement as string
        paye = corps.at(-1)!.paye as boolean
        return Response.json({ data: {} })
      }
      if (!String(url).startsWith('/api/comptabilite/revenus?')) return habituel(url, init)
      const ligne = { ...vente(), source: 'RecolteArbre', comptable: undefined, corrigeable: false, paye, modeReglement: mode, ecriture: { id: 7, suivi: { modeReglement: mode } } }
      return Response.json({ data: [ligne], stats: { total: TOTAL, count: 1, parModule: { potager: TOTAL }, parCategorie: [] } })
    })
    render(createElement(TransactionsPage))
    const choisir = async (modeReglement: string, encaisse?: boolean) => {
      fireEvent.click(await screen.findByText('Règlement et pièce'))
      const dialogue = within(await screen.findByRole('dialog'))
      fireEvent.change(dialogue.getByLabelText('Mode de règlement'), { target: { value: modeReglement } })
      const case_ = dialogue.getByRole<HTMLInputElement>('checkbox', { name: 'Encaissement confirmé' })
      expect(case_.checked).toBe(false)
      if (encaisse) fireEvent.click(case_)
      fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
    await choisir('À crédit')
    await choisir('Virement', true)
    expect(corps).toEqual([{ id: 7, modeReglement: 'À crédit', paye: false }, { id: 7, modeReglement: 'Virement', paye: true }])
  })

  it('depuis Rapports, ne liste que les dépenses au taux supposé et le dit sur chacune', async () => {
    m.recherche.valeur = new URLSearchParams('tab=depenses&taux=suppose')
    const depense = (sourceId: number, description: string, plus: object = {}) => ({ ...vente(), id: `intervention-${sourceId}`, source: 'Intervention', sourceId, description, corrigeable: false, ...plus })
    const habituel = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) => String(url).startsWith('/api/comptabilite/depenses?')
      ? Response.json({ data: [depense(1, 'Paillage fictif', { tauxSuppose: 5.5 }), depense(2, 'Gazole fictif')], stats: { total: 2 * TOTAL, count: 2, parModule: {}, parCategorie: [] } })
      : habituel(url, init))
    const { rerender } = render(createElement(TransactionsPage))
    expect(await screen.findByText('Dépenses au taux de TVA supposé (1)')).toBeTruthy()
    expect(screen.getByText('Paillage fictif').parentElement!.textContent).toContain('TVA 5,5 % supposée')
    expect(screen.queryByText('Gazole fictif')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Voir toutes les dépenses' }))
    expect(m.router.replace).toHaveBeenLastCalledWith('/comptabilite/transactions?tab=depenses', { scroll: false })
    m.recherche.valeur = new URLSearchParams('tab=depenses')
    rerender(createElement(TransactionsPage))
    expect(await screen.findByText('Gazole fictif')).toBeTruthy()
    expect(screen.getByText('Dépenses (2)')).toBeTruthy()
  })

  it('refuse un montant illisible au lieu d’en garder le début', async () => {
    render(createElement(TransactionsPage))
    fireEvent.click(await screen.findByTitle('Corriger cette écriture'))
    const dialogue = within(await screen.findByRole('dialog'))
    fireEvent.change(dialogue.getByLabelText(/^Montant TTC/), { target: { value: '12,50,00' } })
    fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Montant invalide' })))
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false)
  })

  it.each([
    ['revenus', 'Aucun revenu', 'Impossible de charger les revenus. Actualisez la page.'],
    ['depenses', 'Aucune dépense', 'Impossible de charger les dépenses. Actualisez la page.'],
  ])('dit que les %s n’ont pas été lus au lieu d’une liste vide', async (onglet, vide, message) => {
    m.recherche.valeur = new URLSearchParams(`tab=${onglet}`)
    const habituel = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) =>
      String(url).startsWith(`/api/comptabilite/${onglet}?`) ? Response.json({ error: 'Panne fictive' }, { status: 500 }) : habituel(url, init))
    render(createElement(TransactionsPage))
    expect(await screen.findByText(message)).toBeTruthy()
    expect(screen.queryByText(vide)).toBeNull()
  })

  it('ne garde pas les lignes du filtre précédent quand la nouvelle lecture échoue', async () => {
    const { rerender } = render(createElement(TransactionsPage))
    expect(await screen.findByText('Vente de légumes fictive')).toBeTruthy()
    const habituel = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) =>
      String(url).startsWith('/api/comptabilite/revenus?') ? Response.json({ error: 'Panne fictive' }, { status: 500 }) : habituel(url, init))
    m.recherche.valeur = new URLSearchParams('tab=revenus&module=verger')
    rerender(createElement(TransactionsPage))
    expect(await screen.findByText('Impossible de charger les revenus. Actualisez la page.')).toBeTruthy()
    expect(screen.queryByText('Vente de légumes fictive')).toBeNull()
  })

  it('montre dans une carte les dépenses sans atelier comprises dans le total', async () => {
    m.recherche.valeur = new URLSearchParams('tab=depenses')
    const habituel = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) =>
      String(url).startsWith('/api/comptabilite/depenses?')
        ? Response.json({ data: [], stats: { total: 320, count: 2, totalAnalytique: 0, parModule: { potager: 200, verger: 0, elevage: 0, autre: 120 }, parCategorie: [] } })
        : habituel(url, init))
    render(createElement(TransactionsPage))
    const carte = (await screen.findByText('sans atelier')).parentElement!
    expect(carte.textContent?.replace(/\s/g, ' ')).toContain('120,00 €')
  })
})

// Fiche du 2026-12-31 : la confirmation ouverte avant la correction du bureau n'envoyait que l'identifiant,
// et « Supprimer définitivement » emportait l'écriture passée de 12 € à 18 €.
describe('transactions — suppression d’une écriture corrigée entre-temps', () => {
  const supprimer = async (reponse: () => Response) => {
    const habituel = fetchMock.getMockImplementation()!
    const suppressions: string[] = []
    fetchMock.mockImplementation(async (url, init) => {
      const chemin = String(url)
      if (chemin.startsWith('/api/comptabilite/revenus?')) return Response.json({ data: [{ ...vente(), vu: 'empreinte-fictive-de-la-vente' }], stats: { total: TOTAL, count: 1, parModule: { potager: TOTAL }, parCategorie: [] } })
      if (init?.method === 'DELETE' && chemin.startsWith('/api/comptabilite/ventes-manuelles')) { suppressions.push(chemin); return reponse() }
      return habituel(url, init)
    })
    render(createElement(TransactionsPage))
    fireEvent.click(await screen.findByTitle('Supprimer cette écriture'))
    fireEvent.click(await screen.findByRole('button', { name: 'Supprimer définitivement' }))
    await waitFor(() => expect(suppressions).toHaveLength(1))
    return suppressions
  }

  it('l’empreinte servie avec la ligne part avec la suppression', async () => {
    const suppressions = await supprimer(() => Response.json({ success: true }))
    expect(suppressions).toEqual(['/api/comptabilite/ventes-manuelles?id=1&vu=empreinte-fictive-de-la-vente'])
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Écriture supprimée' })))
  })

  it('corrigée ailleurs depuis : le refus se lit, la question se referme et la liste est relue', async () => {
    const avant = lecturesRevenus()
    await supprimer(() => Response.json({ error: 'Cette vente a changé depuis que la question s’est affichée : rien n’a été supprimé.', code: 'FICHE_CHANGEE' }, { status: 409 }))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Suppression refusée', description: expect.stringContaining('rien n’a été supprimé') })))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Supprimer définitivement' })).toBeNull())
    await waitFor(() => expect(lecturesRevenus()).toBeGreaterThan(avant + 1))
  })
})

// Fiche du 2026-12-31 : la page ouverte la veille datait du 31 décembre la première dépense du 1er janvier.
describe('transactions — date proposée à l’ouverture de Saisie', () => {
  afterEach(() => { vi.useRealTimers() })
  const dateDuFormulaire = () => document.querySelector<HTMLInputElement>('form input[type="date"]')
  const aller = (rerender: (ui: ReturnType<typeof createElement>) => void, onglet: string) => {
    m.recherche.valeur = new URLSearchParams(onglet)
    rerender(createElement(TransactionsPage))
  }

  it('propose le jour où Saisie s’ouvre, pas celui du chargement de la page', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 31, 22, 0) })
    const { rerender } = render(createElement(TransactionsPage))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    // La nuit passe, la page reste ouverte sur la liste.
    vi.setSystemTime(new Date(2027, 0, 1, 8, 0))
    aller(rerender, 'tab=saisie&type=depense')
    await waitFor(() => expect(dateDuFormulaire()?.value).toBe('2027-01-01'))
  })

  it('garde une date choisie la veille', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 31, 22, 0) })
    m.recherche.valeur = new URLSearchParams('tab=saisie&type=depense')
    const { rerender } = render(createElement(TransactionsPage))
    await waitFor(() => expect(dateDuFormulaire()?.value).toBe('2026-12-31'))
    fireEvent.change(dateDuFormulaire()!, { target: { value: '2026-12-15' } })
    aller(rerender, 'tab=depenses')
    vi.setSystemTime(new Date(2027, 0, 1, 8, 0))
    aller(rerender, 'tab=saisie&type=depense')
    await waitFor(() => expect(dateDuFormulaire()?.value).toBe('2026-12-15'))
  })
})

