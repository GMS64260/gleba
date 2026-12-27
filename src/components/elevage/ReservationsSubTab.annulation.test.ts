// @vitest-environment jsdom
/** Écran des réservations : ce que devient l'argent reçu quand on annule, puis son remboursement (FB-IPJG9E). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, Fragment, type ReactNode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const toast = vi.hoisted(() => vi.fn())
const ferme = vi.hoisted(() => ({ devise: 'EUR' }))
vi.mock('lucide-react', () => import('@/lib/phosphor-icons'))
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => '/elevage' }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-devise', () => ({ useDevise: () => ferme.devise }))
vi.mock('@/lib/global-dialog', () => ({ confirmDialog: async () => true }))
vi.mock('@/components/ui/select', () => ({
  Select: ({ value, onValueChange, children, disabled }: { value: string; onValueChange: (value: string) => void; children: ReactNode; disabled?: boolean }) =>
    createElement('select', { value, disabled, 'data-radix': 'oui', onChange: (e: { target: { value: string } }) => onValueChange(e.target.value) }, children),
  SelectTrigger: () => null, SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => createElement(Fragment, null, children),
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => createElement('option', { value }, children),
}))
import { ReservationsSubTab } from './ReservationsSubTab'

const base = {
  id: 'r1', version: 3, acquereurNom: 'Client fictif', acquereurEmail: null, acquereurTel: null, naissanceId: null, petitNaissanceId: null,
  statut: 'confirmee', acompte: 105.5, montant: 500, dateReservation: '2025-12-10T00:00:00.000Z', dateLivraison: null, notes: null,
  recettes: true, montantRecu: 105.5, modeRecuInconnu: false, aRembourser: 0,
}
let reservation: Record<string, unknown>
let ecritures: Array<{ methode: string; corps: unknown }>
let refus: { status: number; corps: object } | null
beforeEach(() => {
  reservation = { ...base }; ecritures = []; refus = null; toast.mockClear(); ferme.devise = 'EUR'
  vi.stubGlobal('fetch', vi.fn(async (url: string, options?: { method?: string; body?: string }) => {
    if (!options?.method) return Response.json({ data: String(url).startsWith('/api/elevage/reservations') ? [reservation] : [] })
    ecritures.push({ methode: options.method, corps: options.body ? JSON.parse(options.body) : null })
    if (refus) { const r = refus; refus = null; return Response.json(r.corps, { status: r.status }) }
    return Response.json({ data: reservation })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

/** Le statut se change dans la liste ; la question s'ouvre dans un dialogue. */
async function changerDansLaListe(statut: string) {
  render(createElement(ReservationsSubTab))
  await screen.findByText('Client fictif')
  fireEvent.change(document.querySelector('select[data-radix]')!, { target: { value: statut } })
}
const dialogue = async () => within(await screen.findByRole('dialog'))
const valider = (d: Awaited<ReturnType<typeof dialogue>>, nom: string) => fireEvent.click(d.getByRole('button', { name: nom }))

describe('annuler une réservation dont une somme a été reçue', () => {
  it('demande ce que devient la somme, sans rien envoyer avant la réponse', async () => {
    await changerDansLaListe('annulee')
    const d = await dialogue()
    expect(d.getByRole('group').textContent).toMatch(/Vous avez reçu 105,50\s€\. Que devient cette somme \?/)
    valider(d, 'Annuler la réservation')
    expect(d.getByRole('alert').textContent).toBe('Indiquez ce que devient cette somme.')
    expect(document.activeElement).toBe(d.getByRole('radio', { name: /Remboursée au client/ }))
    expect(ecritures).toEqual([])
    fireEvent.click(d.getByRole('radio', { name: /Gardée par l’élevage/ }))
    valider(d, 'Annuler la réservation')
    await waitFor(() => expect(ecritures).toEqual([{ methode: 'PATCH', corps: { id: 'r1', statut: 'annulee', remboursement: 'garde' } }]))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Réservation annulée' }))
  })

  it('gardée, une somme avec de la TVA devient une indemnité : l’écran le dit et demande comment elle était entrée', async () => {
    await changerDansLaListe('annulee')
    expect((await dialogue()).getByRole('radio', { name: 'Gardée par l’élevage La recette reste dans vos comptes, à sa date.' })).toBeTruthy()
    cleanup()
    Object.assign(reservation, { gardeEnIndemnite: true, modeRecuInconnu: true })
    await changerDansLaListe('annulee')
    const d = await dialogue()
    fireEvent.click(d.getByRole('radio', { name: 'Gardée par l’élevage Elle devient une indemnité, sans TVA.' }))
    valider(d, 'Annuler la réservation')
    expect(d.getByRole('alert').textContent).toBe('Indiquez comment cette somme avait été reçue.')
    fireEvent.change(d.getByLabelText('Reçue par'), { target: { value: 'Chèque' } })
    valider(d, 'Annuler la réservation')
    await waitFor(() => expect(ecritures.map((e) => e.corps)).toEqual([{ id: 'r1', statut: 'annulee', remboursement: 'garde', modeRecu: 'Chèque' }]))
  })

  it('un acompte sans mode connu : comment il est entré, puis comment et quel jour il est rendu', async () => {
    reservation.modeRecuInconnu = true
    await changerDansLaListe('annulee')
    const d = await dialogue()
    fireEvent.click(d.getByRole('radio', { name: /Remboursée au client/ }))
    valider(d, 'Annuler la réservation')
    expect(d.getByRole('alert').textContent).toBe('Indiquez comment cette somme avait été reçue.')
    fireEvent.change(d.getByLabelText('Reçue par'), { target: { value: 'Chèque' } })
    valider(d, 'Annuler la réservation')
    expect(d.getByRole('alert').textContent).toMatch(/comment et quel jour/)
    fireEvent.change(d.getByLabelText('Remboursée par'), { target: { value: 'Virement' } })
    fireEvent.change(d.getByLabelText('Remboursée le'), { target: { value: '2026-02-03' } })
    valider(d, 'Annuler la réservation')
    await waitFor(() => expect(ecritures.map((e) => e.corps)).toEqual([{ id: 'r1', statut: 'annulee', remboursement: { modeReglement: 'Virement', date: '2026-02-03' }, modeRecu: 'Chèque' }]))
  })

  it('page ouverte avant l’acompte : la question vient du serveur', async () => {
    Object.assign(reservation, { recettes: false, montantRecu: 0 })
    refus = { status: 400, corps: { code: 'REMBOURSEMENT_A_PRECISER', error: 'De l’argent a été reçu pour cette réservation.', montant: 105.5, modeRecuInconnu: false, gardeEnIndemnite: true } }
    await changerDansLaListe('annulee')
    const d = await dialogue()
    expect(d.getByRole('group').textContent).toMatch(/105,50\s€.*Elle devient une indemnité, sans TVA\./)
    fireEvent.click(d.getByRole('radio', { name: /À rembourser au client/ }))
    valider(d, 'Annuler la réservation')
    await waitFor(() => expect(ecritures.map((e) => e.corps)).toEqual([{ id: 'r1', statut: 'annulee' }, { id: 'r1', statut: 'annulee', remboursement: 'plus_tard' }]))
  })

  it('depuis la fiche, la réponse part avec les autres champs et la version lue', async () => {
    render(createElement(ReservationsSubTab))
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier la réservation' }))
    const d = await dialogue()
    expect(d.queryByRole('radio')).toBeNull()
    const statut = [...screen.getByRole('dialog').querySelectorAll('select[data-radix]')].at(-1)!
    fireEvent.change(statut, { target: { value: 'annulee' } })
    fireEvent.click(d.getByRole('radio', { name: /À rembourser au client/ }))
    valider(d, 'Enregistrer')
    await waitFor(() => expect(ecritures.map((e) => e.corps)).toEqual([expect.objectContaining({ id: 'r1', statut: 'annulee', acompte: 105.5, montant: 500, remboursement: 'plus_tard', versionLue: 3 })]))
  })
})

it('fermée au clavier, la fenêtre rend la place au bouton de la ligne, sinon au bouton de création', async () => {
  render(createElement(ReservationsSubTab))
  const modifier = await screen.findByRole('button', { name: 'Modifier la réservation' })
  const creer = screen.getByRole('button', { name: 'Nouvelle réservation' })
  for (const [ouvrir, retour] of [[modifier, modifier], [creer, creer]]) {
    fireEvent.click(ouvrir)
    fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(retour))
  }
})

it('sans aucune écriture, l’annulation part tout de suite et le statut reste modifiable', async () => {
  Object.assign(reservation, { acompte: null, recettes: false, montantRecu: 0 })
  await changerDansLaListe('annulee')
  await waitFor(() => expect(ecritures.map((e) => e.corps)).toEqual([{ id: 'r1', statut: 'annulee' }]))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect((document.querySelector('select[data-radix]') as HTMLSelectElement).disabled).toBe(false)
})

it('annulée avec une somme à rendre : close dans la liste, le remboursement s’enregistre à sa date', async () => {
  Object.assign(reservation, { statut: 'annulee', aRembourser: 105.5 })
  render(createElement(ReservationsSubTab))
  fireEvent.click(await screen.findByRole('button', { name: /À rembourser : 105,50\s€/ }))
  expect((document.querySelector('select[data-radix]') as HTMLSelectElement).disabled).toBe(true)
  const d = await dialogue()
  valider(d, 'Enregistrer le remboursement')
  expect(d.getByRole('alert').textContent).toMatch(/comment et quel jour/)
  fireEvent.change(d.getByLabelText('Remboursée par'), { target: { value: 'Espèces' } })
  fireEvent.change(d.getByLabelText('Remboursée le'), { target: { value: '2026-03-01' } })
  valider(d, 'Enregistrer le remboursement')
  await waitFor(() => expect(ecritures.map((e) => e.corps)).toEqual([{ id: 'r1', remboursement: { modeReglement: 'Espèces', date: '2026-03-01' } }]))
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Remboursement enregistré' }))
})

it('une ferme en francs CFP lit ses acomptes et saisit ses prix en francs', async () => {
  ferme.devise = 'XPF'
  Object.assign(reservation, { acompte: 12000, montant: 60000, montantRecu: 12000 })
  render(createElement(ReservationsSubTab))
  await screen.findByText('Client fictif')
  expect(document.body.textContent).toMatch(/12\s000 F d’acomptes.*acompte 12\s000 F/)
  fireEvent.click(screen.getByRole('button', { name: 'Modifier la réservation' }))
  const d = await dialogue()
  expect([d.getByText('Acompte (F)'), d.getByText('Prix (F)')]).toHaveLength(2)
  expect(document.body.textContent).not.toContain('€')
})

it('une suppression refusée dit pourquoi', async () => {
  refus = { status: 409, corps: { error: 'De l’argent a été reçu pour cette réservation : annulez-la au lieu de la supprimer.' } }
  render(createElement(ReservationsSubTab))
  fireEvent.click(await screen.findByRole('button', { name: 'Supprimer la réservation' }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: expect.stringContaining('annulez-la') })))
})
