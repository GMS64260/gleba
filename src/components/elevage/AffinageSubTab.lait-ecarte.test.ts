// @vitest-environment jsdom
/**
 * FB-2IIGEK (2026-12-24) : l'alerte d'un lait écarté fermée, la cave garde la
 * liste complète de ce qui est parti du lot, et dit qu'un lot masqué est
 * concerné.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('lucide-react', () => import('@/lib/phosphor-icons'))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
import { AffinageSubTab } from './AffinageSubTab'

const lot = (surcharge: object) => ({
  id: 'l1', numeroLot: 'L-1', typeFromage: 'Tomme', dateFabrication: '2026-12-01', etat: 'pret', echeanceType: null, joursRestants: null, dlc: null, dluo: null,
  nbPiecesInitial: 7, stockPieces: 0, stockKg: 0, prixConstate: null, unitePrixConstate: null, valorisation: null, ...surcharge,
})
const stats = { nbLots: 0, nbLotsMasques: 2, nbLotsMasquesLaitEcarte: 1, stockPiecesTotal: 0, stockKgTotal: 0, valorisationTotale: 0, nbAlerteDlc: 0 }
const sortiesLaitEcarte = Array.from({ length: 7 }, (_, i) => ({ origine: `boutique:${i}`, libelle: `commande CMD-${i + 1} de la boutique`, pieces: 1, kg: 0 }))

beforeEach(() => vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => url.endsWith('=1')
  ? { data: [lot({ avertissementLait: 'Fabriqué avec une traite écartée (10 L).', sortiesLaitEcarte }), lot({ id: 'l2', numeroLot: 'L-2', sortiesLaitEcarte: [] })], stats: { ...stats, nbLotsMasques: 0, nbLotsMasquesLaitEcarte: 0 } }
  : { data: [], stats } }))))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('signale le lot masqué, puis liste ses sept sorties', async () => {
  render(createElement(AffinageSubTab))
  await waitFor(() => expect(screen.getByTestId('lots-masques').textContent).toBe('2 lot(s) écoulé(s) ou épuisé(s) masqué(s), dont 1 au lait écarté'))
  fireEvent.click(screen.getByLabelText('Inclure les lots écoulés'))
  const titre = await screen.findByText('Déjà sorti de la cave (7)')
  expect([...titre.closest('details')!.querySelectorAll('li')].map((l) => l.textContent)).toEqual(sortiesLaitEcarte.map((s) => `1 pièce (${s.libelle})`))
  expect(screen.getAllByText(/Déjà sorti de la cave/)).toHaveLength(1)
})
