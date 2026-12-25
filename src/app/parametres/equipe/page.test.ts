// @vitest-environment jsdom
/** Équipe : une liste illisible n'est pas une liste vide, un envoi raté n'est pas un envoi. */
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import EquipePage from './page'

const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-exploitation', () => ({ useExploitation: () => ({ contexte: null }), invaliderContexteExploitation: vi.fn() }))

// Les cases à cocher de Radix mesurent leur taille, jsdom ne sait pas.
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
const vraiFetch = globalThis.fetch

afterEach(() => {
  cleanup()
  toast.mockReset()
  globalThis.fetch = vraiFetch
})

it('panne au chargement : l’écran le dit et propose de réessayer, sans annoncer « Vous êtes seul »', async () => {
  const membre = { id: 'm1', email: 'salariee@example.invalid', nom: null, role: 'MEMBRE', modules: [], etat: 'ACTIVE', accepteLe: null, revoqueLe: null }
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ error: 'Panne' }, { status: 500 }))
    .mockResolvedValueOnce(Response.json({ data: [membre] }))
  globalThis.fetch = fetchMock
  render(createElement(EquipePage))

  const reessayer = await screen.findByRole('button', { name: 'Réessayer' })
  expect(screen.queryByText(/Vous êtes seul/)).toBeNull()
  fireEvent.click(reessayer)
  expect(await screen.findByText('salariee@example.invalid')).toBeTruthy()
})

it('liste vide : « Vous êtes seul »', async () => {
  globalThis.fetch = vi.fn().mockResolvedValue(Response.json({ data: [] }))
  render(createElement(EquipePage))
  expect(await screen.findByText(/Vous êtes seul/)).toBeTruthy()
})

describe('inviter une personne', () => {
  const inviter = async (reponse: () => Promise<Response>) => {
    globalThis.fetch = vi.fn((_: unknown, init?: RequestInit) => (init?.method === 'POST' ? reponse() : Promise.resolve(Response.json({ data: [] })))) as typeof fetch
    render(createElement(EquipePage))
    await screen.findByText(/Vous êtes seul/)
    const champ = document.querySelector<HTMLInputElement>('input[type="email"]')!
    fireEvent.change(champ, { target: { value: 'salariee@example.invalid' } })
    fireEvent.submit(champ.closest('form')!)
    await waitFor(() => expect(toast).toHaveBeenCalled())
    return toast.mock.calls[0][0]
  }

  it('le courriel ne part pas : le titre ne dit pas « Invitation envoyée »', async () => {
    const annonce = await inviter(() => Promise.resolve(Response.json({ data: { id: 'm1', emailEnvoye: false } })))
    expect(annonce).toMatchObject({ title: 'Courriel non envoyé', variant: 'destructive' })
  })

  it('le courriel part : « Invitation envoyée »', async () => {
    const annonce = await inviter(() => Promise.resolve(Response.json({ data: { id: 'm1', emailEnvoye: true } })))
    expect(annonce).toMatchObject({ title: 'Invitation envoyée' })
  })

  it('le réseau coupe : l’écran le dit', async () => {
    const annonce = await inviter(() => Promise.reject(new TypeError('Failed to fetch')))
    expect(annonce).toMatchObject({ title: 'Action non confirmée', variant: 'destructive' })
  })
})
