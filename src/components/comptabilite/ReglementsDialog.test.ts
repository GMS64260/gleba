// @vitest-environment jsdom
import { createElement } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReglementsDialog } from './ReglementsDialog'

const suivi = (montantRegle = 0, id = 12) => Response.json({
  cible: { type: 'Facture', id }, libelle: 'Facture ' + id, devise: 'EUR',
  montantPieceAvantAvoirs: 12, montantTotal: 12, resteAPayer: 12 - montantRegle, montantRegle,
  historiquePaye: false, historiqueDeclarePaye: false, detaille: montantRegle > 0, tropPercu: 0,
  reglements: montantRegle ? [{
    id: 'virement', date: '2026-03-30T00:00:00Z', montant: montantRegle, modeReglement: 'Virement',
    reference: 'ACOMPTE', notes: null, operationBancaireId: null, annuleLe: null, motifAnnulation: null,
  }] : [],
})
const accepte = () => Response.json({ data: { id: 'virement' } }, { status: 201 })
const nom = 'Enregistrer ce règlement'
const montant = 'Montant reçu ou versé'
const envoyer = () => fireEvent.click(screen.getByRole('button', { name: nom }))
const ouvrir = (id = 12) => createElement(ReglementsDialog, { type: 'Facture', id, ouvert: true })
const indisponible = () => new Response('<html>Gateway Time-out</html>', { status: 504 })

async function saisir(fetch: typeof globalThis.fetch) {
  vi.stubGlobal('fetch', fetch)
  const vue = render(ouvrir())
  fireEvent.change(await screen.findByLabelText(montant), { target: { value: '5' } })
  fireEvent.change(screen.getByLabelText('Mode de règlement'), { target: { value: 'Virement' } })
  fireEvent.change(screen.getByLabelText('Référence du règlement'), { target: { value: 'ACOMPTE' } })
  return vue
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Versement interrompu', () => {
  it.each(['réseau', 'passerelle', 'page de connexion'])(
    'confirmation perdue (%s), la reprise garde le même paiement et sa clé',
    async panne => {
      const envois: Array<{ cleIdempotence: string }> = []
      await saisir(async (_, init) => {
        if (init?.method !== 'POST') return suivi(envois.length ? 5 : 0)
        envois.push(JSON.parse(String(init.body)))
        if (envois.length > 1) return accepte()
        if (panne === 'réseau') throw new TypeError('Failed to fetch')
        return panne === 'passerelle' ? indisponible() : new Response('<html>Connexion</html>')
      })
      envoyer()
      const alerte = await screen.findByRole('alert')
      expect(alerte.textContent).toMatch(/confirmation.*vérifi/i)
      expect(document.activeElement).toBe(alerte)
      expect((screen.getByLabelText(montant) as HTMLInputElement).value).toBe('5')
      envoyer()
      await screen.findByText(/Référence.*ACOMPTE/)
      expect((screen.getByLabelText(montant) as HTMLInputElement).value).toBe('7')
      expect(envois[0].cleIdempotence).toBeTruthy()
      expect(envois).toEqual([envois[0], envois[0]])
      expect(screen.queryByRole('alert')).toBeNull()
    },
  )

  it('une réponse 201 interrompue suffit pour relire le solde sans renvoyer le paiement', async () => {
    const methodes: string[] = []
    await saisir(async (_, init) => {
      methodes.push(init?.method ?? 'GET')
      if (init?.method === 'POST') return new Response('{', { status: 201 })
      return suivi(methodes.length === 1 ? 0 : 5)
    })
    envoyer()
    await screen.findByText(/Référence.*ACOMPTE/)
    expect(methodes).toEqual(['GET', 'POST', 'GET'])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('un versement confirmé suivi de deux lectures en échec ne permet jamais de ressaisir sur l’ancien solde', async () => {
    const methodes: string[] = []
    await saisir(async (_, init) => {
      methodes.push(init?.method ?? 'GET')
      if (init?.method === 'POST') return accepte()
      if (methodes.length === 1) return suivi()
      if (methodes.length === 3) throw new TypeError('Failed to fetch')
      return methodes.length === 4 ? indisponible() : suivi(5)
    })
    envoyer()
    for (let i = 0; i < 2; i++) {
      const alerte = await screen.findByRole('alert')
      expect(alerte.textContent).toMatch(/règlement enregistré/i)
      expect(document.activeElement).toBe(alerte)
      expect(screen.queryByText('Reste à payer')).toBeNull()
      expect(screen.queryByRole('button', { name: nom })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Actualiser le solde' }))
    }
    await screen.findByText(/Référence.*ACOMPTE/)
    expect((screen.getByLabelText(montant) as HTMLInputElement).value).toBe('7')
    expect(methodes).toEqual(['GET', 'POST', 'GET', 'GET', 'GET'])
  })

  it('un refus métier reste lisible et permet de corriger le montant', async () => {
    await saisir(async (_, init) => init?.method === 'POST'
      ? Response.json({ error: 'Le règlement dépasse le reste à payer.' }, { status: 409 }) : suivi())
    envoyer()
    expect((await screen.findByRole('alert')).textContent).toBe('Le règlement dépasse le reste à payer.')
    fireEvent.change(screen.getByLabelText(montant), { target: { value: '4' } })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: nom })).not.toBeNull()
  })

  // QA-186 : coupé avant le serveur puis refusé, le virement était annoncé « bien enregistré lors du premier envoi ».
  it('refusé après une coupure : le vrai motif, le solde relu, et la saisie à corriger avec la même clé', async () => {
    const envois: Array<{ cleIdempotence: string; montant: string }> = []
    let lectures = 0
    await saisir(async (_, init) => {
      if (init?.method !== 'POST') { lectures++; return suivi(envois.length > 2 ? 4 : 0) }
      envois.push(JSON.parse(String(init.body)))
      if (envois.length === 1) throw new TypeError('Failed to fetch')
      return envois.length === 2 ? Response.json({ error: 'Le règlement dépasse le reste à payer, qui est de 4,00 €.' }, { status: 409 }) : accepte()
    })
    envoyer()
    await screen.findByText(/Confirmation du règlement non reçue/)
    envoyer()
    const alerte = await screen.findByText(/dépasse le reste à payer/)
    expect(alerte.textContent).toBe('Le règlement dépasse le reste à payer, qui est de 4,00 €. L’historique vient d’être relu.')
    expect(lectures).toBe(2)
    expect((screen.getByLabelText(montant) as HTMLInputElement).value).toBe('5')
    expect((screen.getByLabelText('Référence du règlement') as HTMLInputElement).value).toBe('ACOMPTE')
    fireEvent.change(screen.getByLabelText(montant), { target: { value: '4' } })
    envoyer()
    await waitFor(() => expect((screen.getByLabelText(montant) as HTMLInputElement).value).toBe('8'))
    expect(envois.map((e) => e.montant)).toEqual(['5', '5', '4'])
    expect(new Set(envois.map((e) => e.cleIdempotence)).size).toBe(1)
  })

  it('refusé après une coupure sans pouvoir relire : le motif seul, sans formulaire sur un solde inconnu', async () => {
    let envois = 0, lectures = 0
    await saisir(async (_, init) => {
      if (init?.method !== 'POST') return ++lectures > 1 ? indisponible() : suivi()
      if (++envois === 1) throw new TypeError('Failed to fetch')
      return Response.json({ error: 'Cet exercice est clos.' }, { status: 409 })
    })
    envoyer()
    await screen.findByText(/Confirmation du règlement non reçue/)
    envoyer()
    expect((await screen.findByText(/exercice est clos/)).textContent).toBe('Cet exercice est clos.')
    expect(screen.queryByRole('button', { name: nom })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Actualiser le solde' })).not.toBeNull()
  })

  it.each([
    ['DEJA_ENREGISTRE', 'Le premier envoi avait bien été enregistré : 5,00 €', 5, ''],
    ['ENVOI_ANNULE', 'Ce versement avait bien été enregistré, puis il a été annulé', 0, 'ACOMPTE'],
  ])('le serveur dit %s : il est cru, la clé change et le mode se choisit de nouveau', async (code, error, regle, reference) => {
    const envois: Array<{ cleIdempotence: string }> = [], onChange = vi.fn()
    vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => {
      if (init?.method !== 'POST') return suivi(envois.length ? regle : 0)
      envois.push(JSON.parse(String(init.body)))
      if (envois.length === 1) throw new TypeError('Failed to fetch')
      return envois.length === 2 ? Response.json({ error, code }, { status: 409 }) : accepte()
    })
    render(createElement(ReglementsDialog, { type: 'Facture', id: 12, ouvert: true, onChange }))
    const remplir = (valeur: string) => {
      fireEvent.change(screen.getByLabelText(montant), { target: { value: valeur } })
      fireEvent.change(screen.getByLabelText('Mode de règlement'), { target: { value: 'Virement' } })
    }
    await screen.findByLabelText(montant)
    remplir('5')
    fireEvent.change(screen.getByLabelText('Référence du règlement'), { target: { value: 'ACOMPTE' } })
    envoyer()
    await screen.findByText(/Confirmation du règlement non reçue/)
    fireEvent.change(screen.getByLabelText(montant), { target: { value: '6' } })
    envoyer()
    expect((await screen.findByRole('alert')).textContent).toBe(error)
    expect((screen.getByLabelText('Mode de règlement') as HTMLSelectElement).value).toBe('')
    expect((screen.getByLabelText('Référence du règlement') as HTMLInputElement).value).toBe(reference)
    expect(onChange).toHaveBeenCalledTimes(1)
    remplir('3')
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(3))
    expect(envois[1].cleIdempotence).toBe(envois[0].cleIdempotence)
    expect(envois[2].cleIdempotence).not.toBe(envois[0].cleIdempotence)
  })

  // Fiche du 2027-01-02 : 26,85 € préparés sur une pièce déclarée payée partaient en virement sur la même
  // ligne, corrigée ailleurs en 36,85 € à payer sous une autre référence.
  it('pièce corrigée ailleurs : rien ne part, la pièce est relue et le mode se choisit de nouveau', async () => {
    const envois: Array<Record<string, unknown>> = []
    const lue = (piece: string, resteAPayer: number) => Response.json({
      cible: { type: 'Facture', id: 12 }, libelle: 'Graines de fève', piece, tiers: null, etatPiece: `etat-${piece}`, devise: 'EUR',
      montantPieceAvantAvoirs: 36.85, montantTotal: 36.85, resteAPayer, montantRegle: 0, historiquePaye: false, historiqueDeclarePaye: false, detaille: false, tropPercu: 0, reglements: [],
    })
    await saisir(async (_, init) => {
      if (init?.method !== 'POST') return envois.length ? lue('FEVES-86', 36.85) : lue('FEVES-68', 26.85)
      envois.push(JSON.parse(String(init.body)))
      return envois.length > 1 ? accepte() : Response.json({ error: 'Cette pièce a changé', code: 'FICHE_CHANGEE' }, { status: 409 })
    })
    expect(screen.getByText('Graines de fève · pièce FEVES-68')).toBeTruthy()
    envoyer()
    expect((await screen.findByRole('alert')).textContent).toBe('Cette pièce a changé')
    expect(screen.getByText('Graines de fève · pièce FEVES-86')).toBeTruthy()
    expect((screen.getByLabelText(montant) as HTMLInputElement).value).toBe('36.85')
    expect((screen.getByRole('button', { name: nom }) as HTMLButtonElement).disabled).toBe(true)
    // La référence et la note saisies restent ; l'envoi suivant porte sur la pièce relue.
    expect((screen.getByLabelText('Référence du règlement') as HTMLInputElement).value).toBe('ACOMPTE')
    fireEvent.change(screen.getByLabelText('Mode de règlement'), { target: { value: 'Virement' } })
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(2))
    expect(envois.map((e) => e.etatVu)).toEqual(['etat-FEVES-68', 'etat-FEVES-86'])
  })

  it('remboursement préparé, pièce corrigée ailleurs : le montant saisi reste, pas le reste à payer', async () => {
    await saisir(async (_, init) => init?.method === 'POST'
      ? Response.json({ error: 'Cette pièce a changé', code: 'FICHE_CHANGEE' }, { status: 409 }) : suivi(5))
    fireEvent.click(screen.getByRole('checkbox', { name: /remboursement réellement effectué/ }))
    fireEvent.change(screen.getByLabelText('Montant remboursé'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer le remboursement' }))
    await screen.findByRole('alert')
    expect((screen.getByLabelText('Montant remboursé') as HTMLInputElement).value).toBe('2')
    expect((screen.getByLabelText('Mode de règlement') as HTMLSelectElement).value).toBe('')
  })

  it.each(['POST', 'PATCH', 'DELETE'])(
    'le retour tardif d’une écriture %s ne rouvre pas la facture précédente',
    async methode => {
      let terminer!: (reponse: Response) => void
      const enCours = new Promise<Response>(resolve => { terminer = resolve })
      const demandes: string[] = []
      const vue = await saisir(async (url, init) => {
        demandes.push(init?.method ?? String(url).split('id=')[1])
        if (init?.method === methode) return enCours
        return String(url).endsWith('id=12') ? suivi(5) : suivi(0, 13)
      })
      const action = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
      if (methode === 'POST') envoyer()
      if (methode === 'PATCH') {
        action('Corriger la référence')
        action('Enregistrer la correction')
      }
      if (methode === 'DELETE') {
        action('Annuler la saisie')
        fireEvent.change(screen.getByLabelText('Motif'), { target: { value: 'Duplication de la saisie' } })
        action('Confirmer l’annulation')
      }
      expect(demandes).toEqual(['12', methode])
      vue.rerender(ouvrir(13))
      await screen.findByText('Facture 13')
      await act(async () => {
        terminer(methode === 'POST' ? accepte() : Response.json({ success: true }))
        await enCours
      })
      expect(demandes).toEqual(['12', methode, '13'])
      expect(screen.queryByText('Facture 12')).toBeNull()
      expect(screen.getByText('Facture 13')).toBeTruthy()
    },
  )

  // Contre-revue du 2026-12-31 : la garde visait le changement de facture, mais jouait aussi
  // pour la MÊME facture fermée puis rouverte pendant un envoi lent.
  const fermee = () => createElement(ReglementsDialog, { type: 'Facture', id: 12, ouvert: false })

  it('fermée puis rouverte pendant un envoi lent, la fenêtre relit le solde au retour du 201', async () => {
    let terminer!: (reponse: Response) => void
    const enCours = new Promise<Response>(resolve => { terminer = resolve })
    let regle = 0
    const vue = await saisir(async (_, init) => (init?.method === 'POST' ? enCours : suivi(regle)))
    envoyer()
    vue.rerender(fermee())
    vue.rerender(ouvrir(12))
    // La lecture de la réouverture devance la validation du virement : elle montre l'ancien solde.
    await waitFor(() => expect((screen.getByLabelText(montant) as HTMLInputElement).value).toBe('12'))
    regle = 5
    await act(async () => {
      terminer(accepte())
      await enCours
    })
    await screen.findByText(/Référence.*ACOMPTE/)
    expect((screen.getByLabelText(montant) as HTMLInputElement).value).toBe('7')
  })

  it('rouverte pendant un envoi dont la confirmation se perd, la fenêtre relit et garde la clé', async () => {
    let echouer!: (erreur: Error) => void
    const enCours = new Promise<Response>((_, reject) => { echouer = reject })
    const envois: Array<{ cleIdempotence: string }> = []
    const vue = await saisir(async (_, init) => {
      if (init?.method !== 'POST') return suivi(0)
      envois.push(JSON.parse(String(init.body)))
      return envois.length === 1 ? enCours : accepte()
    })
    envoyer()
    vue.rerender(fermee())
    vue.rerender(ouvrir(12))
    await act(async () => {
      echouer(new TypeError('Failed to fetch'))
      await enCours.catch(() => null)
    })
    expect((await screen.findByRole('alert')).textContent).toMatch(/historique vient d’être relu/)
    // Ressaisi à l'identique, le règlement part avec la clé du premier envoi : le serveur n'en compte qu'un.
    fireEvent.change(screen.getByLabelText(montant), { target: { value: '5' } })
    fireEvent.change(screen.getByLabelText('Mode de règlement'), { target: { value: 'Virement' } })
    fireEvent.change(screen.getByLabelText('Référence du règlement'), { target: { value: 'ACOMPTE' } })
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(2))
    expect(envois[1].cleIdempotence).toBe(envois[0].cleIdempotence)
  })

  it('après un acompte, le mode se choisit de nouveau : le solde prérempli ne part pas d’un second appui', async () => {
    let regle = 0
    await saisir(async (_, init) => {
      if (init?.method !== 'POST') return suivi(regle)
      regle = 5
      return accepte()
    })
    envoyer()
    await screen.findByText(/Référence.*ACOMPTE/)
    expect((screen.getByLabelText('Mode de règlement') as HTMLSelectElement).value).toBe('')
  })

  it('une facture illisible ne reprend ni le solde ni le formulaire de la précédente', async () => {
    const vue = await saisir(async url => String(url).endsWith('id=12') ? suivi() : indisponible())
    vue.rerender(ouvrir(13))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/solde/i))
    expect(screen.queryByText('Reste à payer')).toBeNull()
    expect(screen.queryByLabelText(montant)).toBeNull()
    expect(screen.queryByText('Facture 12')).toBeNull()
    expect(screen.getByRole('alert').textContent).not.toContain('enregistré')
  })
})

// Fiches du 2026-12-31 : la fenêtre d'annulation, restée ouverte, annulait un encaissement corrigé sur un autre
// poste sans montrer sa nouvelle référence ; deux annulations contradictoires étaient annoncées réussies.
describe('Annulation d’un versement', () => {
  const demander = async (refus: object) => {
    const corps: Array<Record<string, unknown>> = []
    let lectures = 0
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') { corps.push(JSON.parse(String(init.body))); return Response.json(refus, { status: 409 }) }
      lectures += 1
      return suivi(5)
    }))
    render(ouvrir())
    fireEvent.click(await screen.findByRole('button', { name: 'Annuler la saisie' }))
    fireEvent.change(screen.getByLabelText('Motif'), { target: { value: 'Saisie en double' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer l’annulation' }))
    await waitFor(() => expect(corps).toHaveLength(1))
    return { corps, lectures: () => lectures }
  }

  it('dit la référence et la note montrées ; corrigé ailleurs, rien n’est annulé, la liste se relit et la fenêtre reste ouverte', async () => {
    const message = 'Ce versement a été corrigé depuis l’ouverture de la fenêtre : référence « CHQ 2 », note « Reçu vérifié ». Rien n’a été annulé : vérifiez-le, puis confirmez de nouveau si l’annulation est toujours voulue.'
    const { corps, lectures } = await demander({ error: message, code: 'FICHE_CHANGEE' })
    expect(corps[0]).toEqual({ id: 'virement', motif: 'Saisie en double', nature: 'erreur', referenceLue: 'ACOMPTE', notesLue: null })
    expect((await screen.findByRole('alert')).textContent).toBe(message)
    expect(lectures()).toBe(2)
    expect(screen.getByRole('button', { name: 'Confirmer l’annulation' })).toBeTruthy()
    expect((screen.getByLabelText('Motif') as HTMLTextAreaElement).value).toBe('Saisie en double')
  })

  it('déjà annulé autrement : le traitement enregistré est dit, et la fenêtre d’annulation se ferme', async () => {
    const message = 'Ce versement est déjà annulé comme paiement rejeté, avec le motif « Chèque revenu impayé ». Votre demande (erreur de saisie) n’a pas été enregistrée : le premier choix est conservé.'
    const { lectures } = await demander({ error: message, code: 'REGLEMENT_DEJA_ANNULE' })
    expect((await screen.findByRole('alert')).textContent).toBe(message)
    expect(lectures()).toBe(2)
    expect(screen.queryByRole('button', { name: 'Confirmer l’annulation' })).toBeNull()
  })
})

