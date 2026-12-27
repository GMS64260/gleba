// @vitest-environment jsdom
/**
 * FB-KY5BSB (vérifié en service le 2026-12-26) : hors d'un formulaire, `max` ne
 * retient rien. Une perte datée du lendemain partait, le serveur l'acceptait
 * (un jour de marge pour l'Outre-mer) et la cave baissait dès le jour même.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
import { AffinageSubTab } from './AffinageSubTab'
import { ContexteDroitEcriture } from '@/components/exploitation/ZoneSaisie'
import { MESSAGE_SORTIE_STOCK_FUTURE, MESSAGE_VENTE_FUTURE } from '@/lib/interventions/date-realisee'
import { jourLocalISO } from '@/lib/accueil/classement'

const lot = {
  id: 'l1', numeroLot: 'L-1', typeFromage: 'Tomme', dateFabrication: '2026-12-01', etat: 'pret', echeanceType: null, joursRestants: null, dlc: null, dluo: null,
  nbPiecesInitial: 7, stockPieces: 5, stockKg: 5, prixConstate: null, unitePrixConstate: null, valorisation: null, sortiesLaitEcarte: [],
}
const stats = { nbLots: 1, nbLotsMasques: 0, nbLotsMasquesLaitEcarte: 0, stockPiecesTotal: 5, stockKgTotal: 5, valorisationTotale: 0, nbAlerteDlc: 0 }
const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => Response.json(init?.method === 'POST' ? { data: {} } : { data: [lot], stats }))
const envois = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST').map(([url, init]) => [url, JSON.parse(String(init!.body))])
const jour = (decalage: number) => { const d = new Date(); d.setDate(d.getDate() + decalage); return jourLocalISO(d) }

beforeEach(() => { fetchMock.mockClear(); toast.mockClear(); vi.stubGlobal('fetch', fetchMock) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

async function sortir(type: string, date: string, prix?: string) {
  render(createElement(AffinageSubTab))
  fireEvent.click(await screen.findByRole('button', { name: 'Sortie' }))
  fireEvent.change(screen.getByLabelText('Type'), { target: { value: type } })
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: date } })
  fireEvent.change(screen.getByLabelText('Pièces'), { target: { value: '1' } })
  if (prix) fireEvent.change(screen.getByLabelText(/^Prix/), { target: { value: prix } })
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
}

it("une perte datée de demain ne part pas, et l'écran dit pourquoi", async () => {
  await sortir('sortie_perte', jour(1))
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: MESSAGE_SORTIE_STOCK_FUTURE }))
  expect(envois()).toEqual([])
})

it("une perte datée d'aujourd'hui part", async () => {
  await sortir('sortie_perte', jour(0))
  await waitFor(() => expect(envois()).toEqual([['/api/elevage/mouvements-fromage', expect.objectContaining({ date: jour(0), nbPieces: 1 })]]))
})

it('une vente se prépare la veille, pas plus tôt', async () => {
  await sortir('sortie_vente', jour(2), '6')
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: MESSAGE_VENTE_FUTURE }))
  expect(envois()).toEqual([])
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: jour(1) } })
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(envois()).toEqual([['/api/elevage/ventes', expect.objectContaining({ date: jour(1), quantite: 1 })]]))
})

it("en consultation, l'état du lot se lit sans pouvoir le changer (FB-MEN7W7)", async () => {
  render(createElement(ContexteDroitEcriture.Provider, { value: false }, createElement(AffinageSubTab)))
  expect((await screen.findByLabelText<HTMLSelectElement>('État du lot L-1')).disabled).toBe(true)
})
