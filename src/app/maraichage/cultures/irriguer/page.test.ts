// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ContexteDroitEcriture } from '@/components/exploitation/ZoneSaisie'
import Irriguer from './page'

vi.mock('@/components/shell/AppHeader', () => ({ AppHeader: () => null, PageToolbar: () => null }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }))
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/lib/notifications-ecran', () => ({ notifierEnregistrement: vi.fn() }))

const ecritures: unknown[] = []
let urgence: 'haute' | 'aucune'
beforeEach(() => {
  ecritures.length = 0
  urgence = 'aucune'
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      ecritures.push(JSON.parse(String(init.body)))
      return Response.json({ success: true, interventionId: 7 })
    }
    return Response.json({ data: [{
      id: 8, plancheId: 'p', especeId: 'radis', espece: { nom: 'Radis' },
      planche: { id: 'p', nom: 'Planche 1', surface: 10 },
      urgence, aIrriguer: true, ageJours: 10, consommationEauSemaine: 35, reserve: null,
    }] })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('la pluie ne masque pas la saisie des litres réellement versés', async () => {
  render(createElement(Irriguer))
  await screen.findByText('Tout OK')
  expect(screen.queryByRole('button', { name: 'Tout arroser' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /Noter l.arrosage de Radis/ }))
  fireEvent.change(document.getElementById('arrosage-litres')!, { target: { value: '12,5' } })
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
  await waitFor(() => expect(ecritures).toEqual([{ marquerArrosage: true, notes: null, litres: 12.5, cultureIds: [8], planchesVues: { 8: 'p' } }]))
})

it('un lecteur ne peut pas ouvrir la saisie, même en urgence haute', async () => {
  urgence = 'haute'
  render(createElement(ContexteDroitEcriture.Provider, { value: false }, createElement(Irriguer)))
  await screen.findByText('Radis')
  expect(screen.queryByRole('button', { name: /Noter l.arrosage/ })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Tout arroser' })).toBeNull()
  expect(ecritures).toEqual([])
})
