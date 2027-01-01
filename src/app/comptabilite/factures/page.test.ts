// @vitest-environment jsdom

import { createElement } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import FacturesPage from './page'
import * as anciennete from '@/lib/comptabilite/anciennete-impayees'
import { construireImpayees } from '@/lib/comptabilite/impayees'
import { detaillerImpayees, projeterDevisesImpayees } from '@/lib/comptabilite/ventilation-impayees'
import type { Devise } from '@/lib/territoires'
import { refusPlafondsAvoir } from '@/lib/comptabilite/plafonds-avoir'
import { dateIsoFacture } from '@/lib/facture-regles'

const { toast, ouvrirApercu } = vi.hoisted(() => ({ toast: vi.fn(), ouvrirApercu: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-devise', () => ({ useDevise: () => 'XPF' }))
vi.mock('@/hooks/use-exploitation', () => ({ useExploitation: () => ({ peutEcrire: true }) }))
vi.mock('@/lib/apercu-document', () => ({ ouvrirApercu }))
const dialogue = vi.hoisted(() => ({ confirmer: vi.fn<(question: string) => Promise<boolean>>(async () => true) }))
vi.mock('@/lib/global-dialog', () => ({ confirmDialog: dialogue.confirmer }))
vi.mock('next/navigation', () => ({ usePathname: () => '/comptabilite/factures' }))
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { user: { id: 'test-fictif' } }, status: 'authenticated' }) }))
vi.mock('@/components/commercial/ChoisirStock', () => ({ ChoisirStock: () => null, prixHTDuStock: vi.fn() }))
vi.mock('@/components/commercial/EnvoyerDocument', () => ({ EnvoyerDocument: () => null }))
// La facturation du document est testée dans son composant ; ici, son contrat
// de succès doit actualiser les deux listes de la page parente.
vi.mock('@/components/commercial/DocumentsCommerciaux', () => ({
  DocumentsCommerciaux: ({ onFacture }: { onFacture: () => void }) => createElement('button', { onClick: onFacture }, 'Document facturé'),
}))

interface FactureFictive {
  id: number
  numero: string
  type: string
  statut: string
  date: string
  dateEcheance: null
  clientNom: string
  totalHT: number
  totalTTC: number
  montantRegle: number
  factureOrigineId?: number
  emetteurSnapshot: { devise: string; territoire: string }
  mouvementsStock?: Array<{ quantite: number }>
  lignes?: Array<{ tauxTVA: number; montantHT: number; montantTVA: number; montantTTC: number }>
}

function facture(): FactureFictive {
  return {
    id: 1, numero: 'TEST-F-001', type: 'facture', statut: 'emise',
    // Premier jour de l'année : un avoir daté du jour ne la précède jamais.
    date: `${new Date().getFullYear()}-01-01`, dateEcheance: null,
    clientNom: 'Client fictif', totalHT: 100, totalTTC: 100, montantRegle: 0,
    emetteurSnapshot: { devise: 'EUR', territoire: 'FR' },
  }
}

const fetchMock = vi.fn<typeof fetch>()
let factures: FactureFictive[]
let ventes: Array<{ id: number; date: string; type: string; description: string; prixTotal: number; client: string }>
let ventesManuelles: Array<{ id: number; date: string; categorie: string; description: string; montant: number; monnaie: Devise; client: string }>
let refus: string | null
/** Réponse de GET /api/comptabilite/impayees, avec les fonctions du serveur. */
const reponseImpayees = () => {
  const { items } = construireImpayees({ factures, ventes, ventesManuelles })
  return detaillerImpayees(projeterDevisesImpayees(items, { factures, ventesManuelles }), 'XPF')
}
const lecturesImpayees = () => fetchMock.mock.calls.filter(([url]) => url === '/api/comptabilite/impayees').length
const lecturesEmises = () => fetchMock.mock.calls.filter(([url]) => url === `/api/comptabilite/factures?year=${new Date().getFullYear()}`).length

beforeEach(() => {
  vi.clearAllMocks()
  factures = []
  ventes = []
  ventesManuelles = []
  refus = null
  window.history.replaceState(null, '', '/comptabilite/factures?tab=impayees')
  window.localStorage.clear()
  Element.prototype.scrollIntoView = vi.fn()
  fetchMock.mockImplementation(async (url, init) => {
    const chemin = String(url)
    if (chemin === '/api/comptabilite/factures' && init?.method) {
      if (refus) return Response.json({ error: refus }, { status: 409 })
      const corps = JSON.parse(init.body as string)
      if (init.method === 'PATCH') {
        factures = factures.map(f => f.id === corps.id ? { ...f, statut: corps.statut } : f)
        return Response.json({ data: factures[0] })
      }
      const piece: FactureFictive = {
        ...facture(), ...corps, id: factures.length + 1,
        numero: corps.type === 'avoir' ? 'TEST-AV-001' : 'TEST-F-001', statut: 'emise',
      }
      factures = [...factures, piece]
      return Response.json({ data: piece }, { status: 201 })
    }
    if (chemin === '/api/comptabilite/impayees') return Response.json(reponseImpayees())
    if (chemin.startsWith('/api/comptabilite/factures?')) {
      const filtre = new URL(chemin, 'http://localhost').searchParams
      const annee = filtre.get('year')!
      return Response.json({ data: factures.filter(f => (annee === 'all' || f.date.startsWith(annee)) && f.type === (filtre.get('type') ?? f.type)) })
    }
    if (chemin.endsWith('/stock') && init?.method === 'POST') {
      factures = factures.map(f => ({ ...f, mouvementsStock: [{ quantite: -1 }, { quantite: 1 }] }))
      return Response.json({})
    }
    if (chemin === '/api/comptabilite/reglements' && init?.method === 'POST') {
      if (refus) return Response.json({ error: refus }, { status: 409 })
      const corps = JSON.parse(init.body as string)
      if (corps.type !== 'Facture' || !factures.some(f => f.id === corps.id)) {
        return Response.json({ error: 'Cette facture fictive est absente.' }, { status: 404 })
      }
      const montant = Number(String(corps.montant).replace(',', '.'))
      factures = factures.map(f => f.id === corps.id ? { ...f, montantRegle: f.montantRegle + montant } : f)
      // Le POST confirme la transaction en 201, puis le dialogue relit le solde.
      return Response.json({ data: { id: 'versement-' + corps.cleIdempotence, montant } }, { status: 201 })
    }
    if (chemin.startsWith('/api/comptabilite/reglements?')) {
      const filtre = new URLSearchParams(chemin.split('?')[1])
      const id = Number(filtre.get('id'))
      const type = filtre.get('type')
      const vente = type === 'VenteProduit' ? ventes.find(v => v.id === id) : undefined
      const f = vente
        ? { numero: vente.description, totalTTC: vente.prixTotal, montantRegle: 0 }
        : type === 'Facture' && factures.find(f => f.id === id)
      if (!f) return Response.json({ error: 'Pièce fictive absente.' }, { status: 404 })
      return Response.json({
        cible: { type, id }, devise: 'EUR', libelle: f.numero,
        montantTotal: f.totalTTC, montantPieceAvantAvoirs: f.totalTTC, montantRegle: f.montantRegle,
        resteAPayer: f.totalTTC - f.montantRegle, tropPercu: 0,
        detaille: true, historiquePaye: false, historiqueDeclarePaye: false, reglements: [],
      })
    }
    if (chemin === '/api/exploitation') return Response.json({ data: { regimeTva: 'franchise' } })
    if (chemin.startsWith('/api/comptabilite/clients')) return Response.json({ data: [] })
    throw new Error(`Requête inattendue : ${chemin}`)
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
})

function onglet(nom: string) {
  fireEvent.mouseDown(screen.getByRole('tab', { name: new RegExp(`^${nom}`) }), { button: 0, ctrlKey: false })
  return within(screen.getByRole('tabpanel'))
}

async function ouvrir() {
  render(createElement(FacturesPage))
  await waitFor(() => expect(lecturesImpayees()).toBe(1))
  await waitFor(() => expect(screen.queryAllByRole('row').length || screen.queryByText('Toutes les factures sont payées !')).toBeTruthy())
}

async function montantDu(montant: string) {
  const panneau = onglet('Impayées')
  await waitFor(() => {
    const carte = panneau.getByText('Montant total dû').parentElement!.parentElement!
    expect(carte.textContent?.replace(/\s/g, ' ')).toContain(montant === '0' ? '0 F' : `${montant} €`)
  })
  return panneau
}

/** Onglet Avoir, facture d'origine choisie et motif écrit. */
async function commencerAvoir() {
  const panneau = onglet('Avoir')
  fireEvent.keyDown(panneau.getAllByRole('combobox')[0], { key: 'ArrowDown' })
  fireEvent.click(await screen.findByRole('option', { name: /TEST-F-001/ }))
  fireEvent.change(panneau.getByPlaceholderText('Ex: Marchandise retournée, erreur de facturation…'), { target: { value: 'Remise fictive' } })
  return panneau
}

async function remplirAvoir(montant: string) {
  const panneau = await commencerAvoir()
  fireEvent.change(panneau.getByPlaceholderText('0,00'), { target: { value: montant } })
  return panneau
}

async function creerAvoir(montant = '25') {
  const panneau = await remplirAvoir(montant)
  fireEvent.click(panneau.getByRole('button', { name: "Créer l'avoir" }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Avoir créé' })))
}

describe('Impayées : ancienneté civile dans le tableau réel', () => {
  it.each(['Facture', 'VenteProduit', 'VenteManuelle'] as const)(
    '%s : après minuit local, jours signés, libellés et couleurs partagent le helper', async (source) => {
      // En Europe/Paris : 18 novembre 23:30 UTC = 19 novembre 00:30 local.
      // Fixer TZ au lancement : changer process.env.TZ dans un worker ne suffit pas.
      const maintenant = new Date(2026, 10, 19, 0, 30)
      if (process.env.TZ === 'Europe/Paris') expect(maintenant.toISOString()).toBe('2026-11-18T23:30:00.000Z')
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(maintenant)
      const calcul = vi.spyOn(anciennete, 'ancienneteImpayee')
      const ecarts = [0, 1, 2, -1, -2, 14, 15, 30, 31]
      const pieces = ecarts.map((jours, index) => {
        const date = new Date(Date.UTC(2026, 10, 19 - jours)).toISOString()
        const client = `Client fictif écart ${jours}`
        const id = index + 1
        if (source === 'Facture') {
          factures.push({ ...facture(), id, numero: `TEST-${id}`, date, clientNom: client })
        } else if (source === 'VenteProduit') {
          ventes.push({ id, date, type: 'lait', description: 'Vente fictive', prixTotal: 40, client })
        } else {
          ventesManuelles.push({ id, date, categorie: 'autre', description: 'Vente fictive', montant: 120, monnaie: 'EUR', client })
        }
        return { jours, date, client }
      })
      // La facture du jour conserve son reste dû après un avoir partiel.
      if (source === 'Facture') factures.push({ ...facture(), id: 100, numero: 'TEST-AV', type: 'avoir', totalTTC: 25, factureOrigineId: 1 })
      await ouvrir()
      const verifier = () => {
        const panneau = within(screen.getByRole('tabpanel'))
        for (const { jours, date, client } of pieces) {
          const ligne = panneau.getByRole('row', { name: new RegExp(`${client} `) })
          const badge = within(ligne).getByText(`${jours} jour${Math.abs(jours) > 1 ? 's' : ''}`)
          const couleur = jours > 30 ? 'red' : jours > 14 ? 'orange' : 'yellow'
          expect(badge.className).toContain(`bg-${couleur}-100`)
          expect(badge.className).toContain(`text-${couleur}-800`)
          expect(ligne.classList.contains('bg-red-50')).toBe(jours > 30)
          expect(ligne.classList.contains('bg-orange-50')).toBe(jours > 14 && jours <= 30)
          const montant = source === 'VenteProduit' ? '40 F' : source === 'VenteManuelle' ? '120,00 €' : jours === 0 ? '75,00 €' : '100,00 €'
          expect(ligne.textContent?.replace(/\s/g, ' ')).toContain(montant)
          expect(calcul).toHaveBeenCalledWith(date, maintenant)
        }
      }
      verifier()
      const appels = fetchMock.mock.calls.length
      onglet('Factures émises')
      onglet('Impayées')
      verifier()
      expect(fetchMock.mock.calls).toHaveLength(appels)
      expect(fetchMock.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true)
    },
  )
})

describe('Avoir : répartition annoncée et date', () => {
  it('le second avoir qui solde la facture annonce et envoie le HT et la TVA qui restent (FB-X59O1W)', async () => {
    const montants = (montantHT: number, montantTVA: number, montantTTC: number) => ({ tauxTVA: 5.5, montantHT, montantTVA, montantTTC })
    factures = [
      { ...facture(), totalHT: 28, totalTTC: 29.52, lignes: Array.from({ length: 8 }, () => montants(3.5, 0.19, 3.69)) },
      // Premier avoir émis l'année d'après : hors de la liste de l'exercice affiché.
      { ...facture(), id: 2, numero: 'TEST-AV-000', type: 'avoir', factureOrigineId: 1, date: `${new Date().getFullYear() + 1}-01-01`, totalHT: 13.99, totalTTC: 14.76, lignes: [montants(13.99, 0.77, 14.76)] },
    ]
    await ouvrir()
    const panneau = await remplirAvoir('14.76')
    const apercu = panneau.getByLabelText("Aperçu de l'avoir").textContent?.replace(/\s/g, ' ')
    expect(apercu).toBe("Total HT : 14,01 €TVA : 0,75 €Total TTC de l'avoir : 14,76 €")
    await creerAvoir('14.76')
    const envoi = fetchMock.mock.calls.find(([url, init]) => url === '/api/comptabilite/factures' && init?.method === 'POST')!
    expect(JSON.parse(envoi[1]!.body as string)).toMatchObject({
      totalHT: 14.01, totalTVA: 0.75, totalTTC: 14.76, lignes: [montants(14.01, 0.75, 14.76)],
    })
  })

  it('lit « 1 500,50 » en entier, et n’envoie rien tant qu’un montant ne se lit pas', async () => {
    factures = [{ ...facture(), totalHT: 2000, totalTTC: 2110, lignes: [{ tauxTVA: 5.5, montantHT: 2000, montantTVA: 110, montantTTC: 2110 }] }]
    await ouvrir()
    const panneau = await remplirAvoir('1 500,50')
    expect(panneau.getByLabelText("Aperçu de l'avoir").textContent?.replace(/\s/g, ' ')).toContain("Total TTC de l'avoir : 1 500,50 €")
    const montant = panneau.getByPlaceholderText<HTMLInputElement>('0,00')
    fireEvent.change(montant, { target: { value: '1500,50,' } })
    const creer = panneau.getByRole<HTMLButtonElement>('button', { name: "Créer l'avoir" })
    expect([montant.getAttribute('aria-invalid'), creer.disabled, panneau.getByRole('alert').textContent]).toEqual(['true', true, 'Un montant ne se lit pas. Exemple : 1500,50.'])
  })

  const auTaux = (tauxTVA: number, montantHT: number, montantTVA: number) => ({ tauxTVA, montantHT, montantTVA, montantTTC: montantHT + montantTVA })
  const aDeuxTaux = () => ({ ...facture(), totalHT: 200, totalTTC: 225.5, lignes: [auTaux(20, 100, 20), auTaux(5.5, 100, 5.5)] })

  it('à deux taux, reprend la facture entière tant qu’aucun avoir n’existe', async () => {
    factures = [aDeuxTaux()]
    await ouvrir()
    const panneau = await commencerAvoir()
    fireEvent.click(panneau.getByRole('button', { name: 'Reprendre la facture entière' }))
    expect(panneau.getByLabelText<HTMLInputElement>('TVA 20 % (origine 120,00 EUR TTC)').value).toBe('120,00')
    expect(panneau.getByLabelText<HTMLInputElement>('TVA 5,5 % (origine 105,50 EUR TTC)').value).toBe('105,50')
    // Un taux illisible valait zéro : l'avoir partait sans lui.
    const creer = panneau.getByRole<HTMLButtonElement>('button', { name: "Créer l'avoir" })
    expect(creer.disabled).toBe(false)
    fireEvent.change(panneau.getByLabelText('TVA 20 % (origine 120,00 EUR TTC)'), { target: { value: '52,50.' } })
    expect(creer.disabled).toBe(true)
  })

  it('après un premier avoir, reprend ce qui reste à chaque taux : le serveur l’accepte', async () => {
    const premier = [auTaux(20, 50, 10)]
    factures = [
      aDeuxTaux(),
      { ...facture(), id: 2, numero: 'TEST-AV-000', type: 'avoir', factureOrigineId: 1, totalHT: 50, totalTTC: 60, lignes: premier },
    ]
    await ouvrir()
    const panneau = await commencerAvoir()
    fireEvent.click(panneau.getByRole('button', { name: 'Reprendre tout ce qui reste' }))
    const reste20 = panneau.getByLabelText<HTMLInputElement>('TVA 20 % (reste 60,00 EUR TTC)')
    expect([reste20.value, panneau.getByLabelText<HTMLInputElement>('TVA 5,5 % (origine 105,50 EUR TTC)').value]).toEqual(['60,00', '105,50'])

    fireEvent.click(panneau.getByRole('button', { name: "Créer l'avoir" }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Avoir créé' })))
    const envoi = fetchMock.mock.calls.find(([url, init]) => url === '/api/comptabilite/factures' && init?.method === 'POST')!
    const corps = JSON.parse(envoi[1]!.body as string)
    expect(corps).toMatchObject({ totalHT: 150, totalTVA: 15.5, totalTTC: 165.5 })
    expect(refusPlafondsAvoir(aDeuxTaux().lignes, premier, corps.lignes)).toBeNull()
  })

  it('ne laisse pas dater un avoir avant sa facture, et dit pourquoi (FB-0L823C)', async () => {
    const annee = new Date().getFullYear()
    factures = [facture()]
    await ouvrir()
    const panneau = await remplirAvoir('25')
    const date = panneau.getByLabelText<HTMLInputElement>('Date')
    const creer = panneau.getByRole<HTMLButtonElement>('button', { name: "Créer l'avoir" })
    expect([date.min, creer.disabled]).toEqual([`${annee}-01-01`, false])
    fireEvent.change(date, { target: { value: `${annee - 1}-12-31` } })
    expect(panneau.getByRole('alert').textContent).toBe(`La facture TEST-F-001 est datée du 01/01/${annee} : son avoir ne peut pas porter une date antérieure.`)
    expect(creer.disabled).toBe(true)
    // Année trop longue en cours de frappe : `new Date` ne la lit pas, l'écran reste ouvert.
    fireEvent.change(date, { target: { value: '275761-01-01' } })
    expect(panneau.queryByRole('alert')).toBeNull()
    fireEvent.change(date, { target: { value: `${annee}-01-01` } })
    expect(panneau.queryByRole('alert')).toBeNull()
    expect(creer.disabled).toBe(false)
  })
  it('émise le soir en Martinique, la facture porte déjà le lendemain : l’avoir proposé part de cette date', async () => {
    // Le navigateur affiche encore le 18 à 19 h 30. À Paris, il est déjà 0 h 30 le 19.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 10, 18, 19, 30) })
    factures = [{ ...facture(), date: '2026-11-18T19:30:00-04:00' }]
    await ouvrir()
    const panneau = await remplirAvoir('25')
    expect(panneau.getByLabelText<HTMLInputElement>('Date').value).toBe('2026-11-19')
    expect(panneau.queryByRole('alert')).toBeNull()
    expect(panneau.getByRole<HTMLButtonElement>('button', { name: "Créer l'avoir" }).disabled).toBe(false)
  })
})

describe('Factures : actualisation des créances après mutation', () => {
  it('affiche immédiatement 100 EUR après création puis 75 EUR après un avoir de 25 EUR, même avec une exploitation XPF', async () => {
    await ouvrir()
    const panneau = onglet('Nouvelle facture')
    fireEvent.change(panneau.getByLabelText('Nom du client *'), { target: { value: 'Client fictif' } })
    fireEvent.change(panneau.getByPlaceholderText('Description'), { target: { value: 'Prestation fictive' } })
    fireEvent.change(panneau.getByLabelText('Prix unitaire HT'), { target: { value: '100' } })
    fireEvent.click(panneau.getByRole('button', { name: 'Enregistrer et générer le PDF' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Facture enregistrée' })))
    expect((await montantDu('100,00')).getByText('TEST-F-001')).toBeTruthy()
    await creerAvoir()
    const impayees = await montantDu('75,00')
    expect(impayees.getByRole('row', { name: /TEST-F-001/ }).textContent?.replace(/\s/g, ' ')).toContain('75,00 €')
    expect(ouvrirApercu).toHaveBeenCalledTimes(2)
  })

  it('actualise aussi une facture déjà présente après création d’un avoir', async () => {
    factures = [facture()]
    await ouvrir()
    await montantDu('100,00')
    await creerAvoir()
    await montantDu('75,00')
  })

  it('retire immédiatement la créance après annulation de la facture', async () => {
    factures = [facture()]
    await ouvrir()
    fireEvent.click(onglet('Factures émises').getByTitle('Annuler la facture'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Facture annulée' }))
    expect((await montantDu('0')).getByText('Toutes les factures sont payées !')).toBeTruthy()
  })

  // Contre-revue du 2026-12-31 : le PDF nommait l'avoir, l'écran disait encore « facture ».
  it('annuler un avoir le nomme, dans la question comme dans l’avis', async () => {
    factures = [{ ...facture(), id: 2, numero: 'TEST-AV-001', type: 'avoir', totalHT: -25, totalTTC: -25, factureOrigineId: 1 }]
    dialogue.confirmer.mockClear()
    await ouvrir()
    fireEvent.click(onglet('Factures émises').getByTitle('Annuler l’avoir'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Avoir annulé' }))
    expect(dialogue.confirmer).toHaveBeenCalledWith('Annuler définitivement l’avoir TEST-AV-001 ?')
  })

  it('conserve la créance et l’erreur existante si l’annulation est refusée en HTTP', async () => {
    factures = [facture()]
    refus = 'Annulation fictive refusée'
    await ouvrir()
    fireEvent.click(onglet('Factures émises').getByTitle('Annuler la facture'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ variant: 'destructive', title: 'Erreur', description: refus }))
    expect((await montantDu('100,00')).getByText('TEST-F-001')).toBeTruthy()
    expect(lecturesImpayees()).toBe(1)
    expect(lecturesEmises()).toBe(1)
  })

  it.each(['Impayées', 'Factures émises'])('ajuste puis retire la créance après règlements depuis %s', async (depart) => {
    factures = [facture()]
    await ouvrir()
    for (const [versement, restant] of [['25', '75,00'], ['75', '0']]) {
      fireEvent.click(onglet(depart).getByRole('button', { name: 'Règlements' }))
      const dialogue = within(await screen.findByRole('dialog'))
      const montant = await dialogue.findByLabelText('Montant reçu ou versé')
      fireEvent.change(montant, { target: { value: versement } })
      fireEvent.change(dialogue.getByLabelText('Mode de règlement'), { target: { value: 'Espèces' } })
      fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer ce règlement' }))
      await waitFor(() => expect(factures[0].montantRegle).toBe(100 - (restant === '0' ? 0 : 75)))
      // Le dialogue peut être démonté par le chargement des impayées.
      await waitFor(() => expect(lecturesImpayees()).toBe(restant === '0' ? 3 : 2))
      const fermer = screen.queryByRole('button', { name: 'Fermer' })
      if (fermer) fireEvent.click(fermer)
      await montantDu(restant)
    }
    expect(screen.getByText('Toutes les factures sont payées !')).toBeTruthy()
    expect(lecturesEmises()).toBe(3)
  })

  it('affecte un règlement uniquement à la seconde facture du même client', async () => {
    factures = [facture(), { ...facture(), id: 2, numero: 'TEST-F-002', totalHT: 12, totalTTC: 12 }]
    await ouvrir()
    const ligne = onglet('Factures émises').getByText('TEST-F-002').closest('tr')!
    fireEvent.click(within(ligne).getByRole('button', { name: 'Règlements' }))
    const dialogue = within(await screen.findByRole('dialog'))
    const champ = await dialogue.findByLabelText<HTMLInputElement>('Montant reçu ou versé')
    expect(champ.value).toBe('12')
    fireEvent.change(champ, { target: { value: '5' } })
    fireEvent.change(dialogue.getByLabelText('Mode de règlement'), { target: { value: 'Virement' } })
    fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer ce règlement' }))
    await waitFor(() => expect(lecturesImpayees()).toBe(2))
    expect(factures.map(f => f.montantRegle)).toEqual([0, 5])
    expect(dialogue.getByLabelText<HTMLInputElement>('Montant reçu ou versé').value).toBe('7')
  })

  it('garde la fenêtre des règlements ouverte après un versement partiel depuis Impayées (D374)', async () => {
    factures = [facture()]
    await ouvrir()
    fireEvent.click(onglet('Impayées').getByRole('button', { name: 'Règlements' }))
    const dialogue = within(await screen.findByRole('dialog'))
    fireEvent.change(await dialogue.findByLabelText('Montant reçu ou versé'), { target: { value: '25' } })
    fireEvent.change(dialogue.getByLabelText('Mode de règlement'), { target: { value: 'Espèces' } })
    fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer ce règlement' }))
    await waitFor(() => expect(lecturesImpayees()).toBe(2))
    // La liste relue derrière la fenêtre…
    await waitFor(() => {
      const carte = screen.getByText('Montant total dû').parentElement!.parentElement!
      expect(carte.textContent?.replace(/\s/g, ' ')).toContain('75,00 €')
    })
    // … et la fenêtre, restée ouverte, avec le reste à payer relu.
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(dialogue.getByText('Reste à payer').nextElementSibling?.textContent).toMatch(/^75,00\s€$/)
  })

  it('garde la fenêtre ouverte quand le versement solde la créance depuis Impayées (D374)', async () => {
    factures = [facture()]
    await ouvrir()
    fireEvent.click(onglet('Impayées').getByRole('button', { name: 'Règlements' }))
    const dialogue = within(await screen.findByRole('dialog'))
    // Le montant proposé est le reste à payer : l'action par défaut solde la créance.
    expect((await dialogue.findByLabelText<HTMLInputElement>('Montant reçu ou versé')).value).toBe('100')
    fireEvent.change(dialogue.getByLabelText('Mode de règlement'), { target: { value: 'Espèces' } })
    fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer ce règlement' }))
    // La créance soldée quitte la liste…
    expect(await screen.findByText('Toutes les factures sont payées !')).toBeTruthy()
    // … sans emporter la fenêtre, qui montre le versement confirmé.
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(dialogue.getByText('Reste à payer').nextElementSibling?.textContent).toMatch(/^0,00\s€$/)
  })

  it('rend le focus au bouton Règlements de la créance quand la fenêtre se ferme (D374)', async () => {
    factures = [facture()]
    await ouvrir()
    const bouton = onglet('Impayées').getByRole('button', { name: 'Règlements' })
    bouton.focus()
    fireEvent.click(bouton)
    const dialogue = await screen.findByRole('dialog')
    await within(dialogue).findByLabelText('Montant reçu ou versé')
    fireEvent.keyDown(dialogue, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(bouton))
  })

  it('pose le focus sur l’onglet Impayées quand la créance soldée a quitté la liste (D374)', async () => {
    factures = [facture()]
    await ouvrir()
    fireEvent.click(onglet('Impayées').getByRole('button', { name: 'Règlements' }))
    const dialogue = within(await screen.findByRole('dialog'))
    await dialogue.findByLabelText('Montant reçu ou versé')
    fireEvent.change(dialogue.getByLabelText('Mode de règlement'), { target: { value: 'Espèces' } })
    fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer ce règlement' }))
    expect(await screen.findByText('Toutes les factures sont payées !')).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // Le bouton a disparu avec sa ligne : le focus va au contenu de l'onglet,
    // pas au corps de la page.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('tabpanel', { name: /Impayées/ })))
  })

  it('ne rouvre pas la fenêtre quand on revient sur Impayées après l’avoir quitté par l’historique', async () => {
    factures = [facture()]
    await ouvrir()
    fireEvent.click(onglet('Impayées').getByRole('button', { name: 'Règlements' }))
    await within(await screen.findByRole('dialog')).findByLabelText('Montant reçu ou versé')
    // « Précédent » du navigateur vers Factures émises, fenêtre encore ouverte…
    act(() => {
      window.history.pushState(null, '', '/comptabilite/factures?tab=emises')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // … puis retour sur Impayées : la fenêtre reste fermée.
    act(() => {
      window.history.pushState(null, '', '/comptabilite/factures?tab=impayees')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await screen.findByText('Créances en attente de paiement')
    await act(async () => { await new Promise(resoudre => setTimeout(resoudre, 50)) })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('n’applique que la dernière relecture des impayés quand deux réponses se croisent (D374)', async () => {
    factures = [facture()]
    await ouvrir()
    // Chaque relecture des impayés attend désormais qu'on la libère, avec les
    // données du moment où elle a été demandée.
    const retenues: Array<() => void> = []
    const sansRetenue = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) => {
      if (url !== '/api/comptabilite/impayees') return sansRetenue(url, init)
      const instantane = reponseImpayees()
      return new Promise<Response>(resoudre => { retenues.push(() => resoudre(Response.json(instantane))) })
    })
    const totalDu = () => screen.getByText('Montant total dû').parentElement!.parentElement!.textContent?.replace(/\s/g, ' ')
    fireEvent.click(onglet('Impayées').getByRole('button', { name: 'Règlements' }))
    const dialogue = within(await screen.findByRole('dialog'))
    for (const relectures of [1, 2]) {
      const enregistrer = await dialogue.findByRole('button', { name: 'Enregistrer ce règlement' })
      fireEvent.change(dialogue.getByLabelText('Montant reçu ou versé'), { target: { value: '25' } })
      fireEvent.change(dialogue.getByLabelText('Mode de règlement'), { target: { value: 'Espèces' } })
      fireEvent.click(enregistrer)
      await waitFor(() => expect(retenues).toHaveLength(relectures))
    }
    // La seconde relecture (50 € dus) répond avant la première (75 € dus).
    retenues[1]()
    await waitFor(() => expect(totalDu()).toContain('50,00 €'))
    await act(async () => {
      retenues[0]()
      await new Promise(resoudre => setTimeout(resoudre, 50))
    })
    expect(totalDu()).toContain('50,00 €')
  })

  it('garde le squelette d’une actualisation en cours quand une relecture dépassée des impayés répond (D374)', async () => {
    factures = [facture()]
    await ouvrir()
    const retenues: Array<() => void> = []
    const sansRetenue = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) => {
      if (url !== '/api/comptabilite/impayees') return sansRetenue(url, init)
      const instantane = reponseImpayees()
      return new Promise<Response>(resoudre => { retenues.push(() => resoudre(Response.json(instantane))) })
    })
    fireEvent.click(onglet('Impayées').getByRole('button', { name: 'Règlements' }))
    const dialogue = within(await screen.findByRole('dialog'))
    fireEvent.change(await dialogue.findByLabelText('Montant reçu ou versé'), { target: { value: '25' } })
    fireEvent.change(dialogue.getByLabelText('Mode de règlement'), { target: { value: 'Espèces' } })
    fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer ce règlement' }))
    await waitFor(() => expect(retenues).toHaveLength(1))
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // Fenêtre fermée, la relecture d'après règlement toujours en route,
    // l'utilisateur actualise la page : lecture avec squelette.
    fireEvent.click(screen.getByRole('button', { name: 'Actualiser' }))
    await waitFor(() => expect(retenues).toHaveLength(2))
    const squelette = () => screen.getByRole('tabpanel').querySelectorAll('.animate-pulse').length > 0
    expect(squelette()).toBe(true)
    // La relecture dépassée répond la première, sans retirer le squelette…
    await act(async () => {
      retenues[0]()
      await new Promise(resoudre => setTimeout(resoudre, 50))
    })
    expect(squelette()).toBe(true)
    // … que seule l'actualisation retire.
    retenues[1]()
    await waitFor(() => expect(squelette()).toBe(false))
    await montantDu('75,00')
  })

  it('conserve la créance et affiche l’erreur HTTP d’un règlement refusé', async () => {
    factures = [facture()]
    refus = 'Règlement fictif refusé'
    await ouvrir()
    fireEvent.click(onglet('Factures émises').getByRole('button', { name: 'Règlements' }))
    const dialogue = within(await screen.findByRole('dialog'))
    await dialogue.findByLabelText('Montant reçu ou versé')
    fireEvent.change(dialogue.getByLabelText('Mode de règlement'), { target: { value: 'Espèces' } })
    fireEvent.click(dialogue.getByRole('button', { name: 'Enregistrer ce règlement' }))
    expect((await dialogue.findByRole('alert')).textContent).toBe(refus)
    fireEvent.click(dialogue.getByRole('button', { name: 'Fermer' }))
    await montantDu('100,00')
    expect(lecturesImpayees()).toBe(1)
  })

  it.each(['Devis', 'Bons de livraison'])('actualise les deux listes après facturation depuis %s', async (depart) => {
    await ouvrir()
    const documents = onglet(depart)
    factures = [facture()]
    fireEvent.click(documents.getByRole('button', { name: 'Document facturé' }))
    expect(await screen.findByText('TEST-F-001')).toBeTruthy()
    expect((await montantDu('100,00')).getByText('TEST-F-001')).toBeTruthy()
    expect(lecturesEmises()).toBe(2)
  })

  it('le retour physique en stock actualise uniquement les factures sans modifier la créance', async () => {
    factures = [{ ...facture(), mouvementsStock: [{ quantite: -1 }] }]
    await ouvrir()
    fireEvent.click(onglet('Factures émises').getByRole('button', { name: 'Retour en stock' }))
    // La date du retour se demande (revue du 2026-12-31) : aujourd'hui par défaut, jamais avant la vente.
    const jour = onglet('Factures émises').getByLabelText<HTMLInputElement>('Revenu en stock le')
    expect(jour.value).toBe(dateIsoFacture(new Date()))
    expect(jour.min).toBe(dateIsoFacture(facture().date))
    fireEvent.change(jour, { target: { value: dateIsoFacture(facture().date) } })
    fireEvent.click(onglet('Factures émises').getByRole('button', { name: 'Remettre en stock' }))
    expect(await screen.findByText('Stock retourné')).toBeTruthy()
    const envoi = fetchMock.mock.calls.find(([url, init]) => String(url).endsWith('/stock') && init?.method === 'POST')!
    expect(JSON.parse(String(envoi[1]!.body))).toEqual({ action: 'retourner', dateRetour: dateIsoFacture(facture().date) })
    await montantDu('100,00')
    expect(lecturesImpayees()).toBe(1)
    expect(lecturesEmises()).toBe(2)
  })
})

describe('Factures : listes des créances et des factures émises', () => {
  it('affiche le total et le nombre du serveur, et dit quand la liste est incomplète (FB-IBPVRH)', async () => {
    const date = `${new Date().getFullYear()}-01-05T00:00:00.000Z`
    ventesManuelles = Array.from({ length: 5001 }, (_, i) => ({
      id: i + 1, date, categorie: 'legumes', description: `Panier fictif ${i + 1}`, montant: i ? 10 : 100, monnaie: 'EUR', client: `Restaurant fictif ${i + 1}`,
    }))
    const { data, ...compte } = reponseImpayees()
    const habituel = fetchMock.getMockImplementation()!
    // Trois lignes suffisent à l'écran : seuls comptent le nombre et le total rendus.
    fetchMock.mockImplementation(async (url, init) =>
      url === '/api/comptabilite/impayees' ? Response.json({ ...compte, data: data.slice(0, 3) }) : habituel(url, init))
    await ouvrir()
    const panneau = await montantDu('50 100,00')
    const texte = (e: Element) => e.textContent?.replace(/\s/g, ' ')
    expect(texte(panneau.getByText('Créances en attente').parentElement!.parentElement!)).toBe('Créances en attente5 001')
    expect(texte(screen.getByRole('tab', { name: /^Impayées/ }))).toContain('5 001')
    expect(texte(panneau.getByText(/lignes affichées/))).toBe('3 lignes affichées sur 5 001, les plus anciennes d’abord. Le total compte toutes les créances.')
  })

  it('ne parle pas de lignes affichées quand la liste est complète', async () => {
    ventesManuelles = [{ id: 1, date: facture().date, categorie: 'legumes', description: 'Panier fictif', montant: 20, monnaie: 'EUR', client: 'Restaurant fictif' }]
    await ouvrir()
    const panneau = await montantDu('20,00')
    expect(panneau.getByRole('row', { name: /Restaurant fictif/ })).toBeTruthy()
    expect(panneau.queryByText(/lignes affichées/)).toBeNull()
  })

  it.each([['/api/comptabilite/impayees'], ['/api/comptabilite/factures?year=all']])('ne dit pas « tout est payé » quand %s n’a pas répondu', async (panne) => {
    const habituel = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) =>
      String(url).startsWith(panne) ? Response.json({ error: 'Panne fictive' }, { status: 500 }) : habituel(url, init))
    render(createElement(FacturesPage))
    expect(await screen.findByText('Impossible de charger les créances. Actualisez la page.')).toBeTruthy()
    expect(screen.queryByText('Toutes les factures sont payées !')).toBeNull()
    const carte = screen.getByText('Montant total dû').parentElement!.parentElement!
    expect(carte.textContent).toContain('—')
  })

  it('garde toutes les créances d’un membre à qui l’élevage est fermé, ventes d’élevage comprises', async () => {
    factures = [facture()]
    ventes = [{ id: 7, date: facture().date, type: 'fromage', description: 'Tommes fictives', prixTotal: 240, client: 'Client fictif' }]
    // La comptabilité lui est ouverte : rien ne se lit dans l'élevage.
    const habituel = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) =>
      String(url).startsWith('/api/elevage/') ? Response.json({ error: 'Module fermé' }, { status: 403 }) : habituel(url, init))
    await ouvrir()
    await montantDu('100,00')
    fireEvent.click(within(screen.getByText('Tommes fictives').closest('tr')!).getByRole('button', { name: 'Règlements' }))
    await waitFor(() => expect(fetchMock.mock.calls.map(([url]) => String(url)))
      .toContain('/api/comptabilite/reglements?type=VenteProduit&id=7'))
    expect((await screen.findByLabelText<HTMLInputElement>('Montant reçu ou versé')).value).toBe('240')
  })

  it('ne dit pas « aucune facture » quand la liste de l’année n’a pas pu être lue', async () => {
    const habituel = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) =>
      String(url) === `/api/comptabilite/factures?year=${new Date().getFullYear()}`
        ? Response.json({ error: 'Panne fictive' }, { status: 500 }) : habituel(url, init))
    await ouvrir()
    const panneau = onglet('Factures émises')
    expect(await panneau.findByText('Impossible de charger les factures. Actualisez la page.')).toBeTruthy()
    expect(panneau.queryByText('Aucune facture émise cette année.')).toBeNull()
  })

  it('d’un client à l’autre, l’adresse et la livraison du premier ne suivent pas (FB-T3HXAO)', async () => {
    const habituel = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) => String(url).startsWith('/api/comptabilite/clients')
      ? Response.json({ data: [
          { id: 1, nom: 'Auberge fictive', type: 'particulier', adresse: '1 rue des Tests', codePostal: '64000', ville: 'Pau' },
          { id: 2, nom: 'Bistrot fictif', type: 'particulier', adresse: null, codePostal: null, ville: null },
        ] })
      : habituel(url, init))
    await ouvrir()
    const panneau = onglet('Nouvelle facture')
    const fiche = await panneau.findByLabelText<HTMLSelectElement>('Fiche client')
    const adresse = () => panneau.getByLabelText<HTMLInputElement>('Adresse')
    await waitFor(() => expect(fiche.options.length).toBe(3))
    fireEvent.change(fiche, { target: { value: '1' } })
    expect(adresse().value).toBe('1 rue des Tests, 64000, Pau')
    fireEvent.click(panneau.getByLabelText('Adresse de livraison différente de celle du client'))
    fireEvent.change(fiche, { target: { value: '2' } })
    expect(adresse().value).toBe('')
    expect(panneau.getByLabelText<HTMLInputElement>('Adresse de livraison différente de celle du client').checked).toBe(false)
    // Saisie pour ce client-ci : elle reste s'il est choisi à nouveau, et part avec « Sans fiche » seulement si elle vient de la fiche.
    fireEvent.change(adresse(), { target: { value: '2 chemin saisi' } })
    fireEvent.change(fiche, { target: { value: '2' } })
    expect(adresse().value).toBe('2 chemin saisi')
    fireEvent.change(fiche, { target: { value: '' } })
    expect(adresse().value).toBe('2 chemin saisi')
    fireEvent.change(fiche, { target: { value: '1' } })
    fireEvent.change(fiche, { target: { value: '' } })
    expect(adresse().value).toBe('')
  })

  it('le nom d’un autre client tapé à la main retire aussi l’adresse et la livraison du premier (suites de FB-T3HXAO)', async () => {
    const habituel = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) => String(url).startsWith('/api/comptabilite/clients')
      ? Response.json({ data: [
          { id: 1, nom: 'Auberge fictive', type: 'particulier', adresse: null, codePostal: null, ville: null },
          { id: 2, nom: 'Bistrot fictif', type: 'particulier', adresse: null, codePostal: null, ville: null },
        ] })
      : habituel(url, init))
    await ouvrir()
    const panneau = onglet('Nouvelle facture')
    await waitFor(() => expect(panneau.getByLabelText<HTMLSelectElement>('Fiche client').options.length).toBe(3))
    const adresse = panneau.getByLabelText<HTMLInputElement>('Adresse')
    const livraison = panneau.getByLabelText<HTMLInputElement>('Adresse de livraison différente de celle du client')
    /** Le nom se tape lettre à lettre : entre deux clients, aucune fiche ne correspond. */
    const taper = (nom: string) => {
      const champ = panneau.getByLabelText('Nom du client *')
      for (const saisie of ['', nom.slice(0, 4), nom]) fireEvent.change(champ, { target: { value: saisie } })
      fireEvent.blur(champ)
    }
    taper('Auberge fictive')
    fireEvent.change(adresse, { target: { value: '1 rue des Tests' } })
    fireEvent.click(livraison)
    // Le même nom retapé garde la saisie, un autre client la retire.
    taper('auberge fictive')
    expect(adresse.value).toBe('1 rue des Tests')
    taper('Bistrot fictif')
    expect(adresse.value).toBe('')
    expect(livraison.checked).toBe(false)
    // Une adresse tapée sans fiche affichée est celle du client qui vient.
    taper('Client de passage')
    fireEvent.change(adresse, { target: { value: '3 chemin saisi' } })
    taper('Auberge fictive')
    expect(adresse.value).toBe('3 chemin saisi')
    // Un nom sans fiche est aussi un autre client.
    fireEvent.click(livraison)
    taper('Autre passant')
    expect(adresse.value).toBe('')
    expect(livraison.checked).toBe(false)
    // « Sans fiche » garde le client, donc sa livraison ; un autre nom la retire.
    taper('Bistrot fictif')
    fireEvent.click(livraison)
    fireEvent.change(panneau.getByLabelText('Fiche client'), { target: { value: '' } })
    fireEvent.blur(panneau.getByLabelText('Nom du client *'))
    expect(livraison.checked).toBe(true)
    taper('Troisième passant')
    expect(livraison.checked).toBe(false)
  })

  it('un lien vers une facture l’affiche, même réglée et d’un autre exercice (FB-T3HXAO)', async () => {
    const passee = new Date().getFullYear() - 1
    factures = [{ ...facture(), id: 41, numero: 'TEST-F-041', date: `${passee}-03-10`, montantRegle: 100 }]
    window.history.replaceState(null, '', '/comptabilite/factures?id=41')
    const habituel = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) => String(url) === '/api/comptabilite/factures?id=41'
      ? Response.json({ data: factures }) : habituel(url, init))
    render(createElement(FacturesPage))
    const ligne = (await screen.findByText('TEST-F-041')).closest('tr')!
    expect(ligne.className).toContain('bg-amber-50')
    expect(screen.getByRole('tab', { name: /^Factures émises/ }).getAttribute('aria-selected')).toBe('true')
    // Rechargée, la page montre la même liste ; le lien n'agit qu'une fois.
    expect(window.location.search).toBe(`?tab=emises&annee=${passee}`)
  })
})
