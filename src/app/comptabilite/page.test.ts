// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ session: { data: { user: { id: 'compte-fictif' } }, status: 'authenticated' } }))
vi.mock('next-auth/react', () => ({ useSession: () => m.session }))
vi.mock('next/navigation', () => ({ useRouter: () => ({}), usePathname: () => '/comptabilite', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/hooks/use-devise', () => ({ useDevise: () => 'EUR' }))
vi.mock('@/components/shell/AppHeader', () => ({ AppHeader: () => null }))
vi.mock('@/components/tours/tour-comptabilite', () => ({ TourComptabilite: () => null }))
vi.mock('@/components/premiers-pas-banner', () => ({ PremiersPasBanner: () => null }))
import Page from './page'
import { ContexteDroitEcriture } from '@/components/exploitation/ZoneSaisie'

beforeEach(() => { window.localStorage.clear(); vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'Panne fictive' }, { status: 500 }))) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('dit que les chiffres n’ont pas pu être lus, au lieu d’un tableau de bord sans total', async () => {
  render(createElement(Page))
  expect((await screen.findByRole('alert')).textContent).toBe(`Impossible de charger les chiffres de ${new Date().getFullYear()}. Actualisez la page.`)
})

it('« Nouvelle transaction » ne s’offre qu’à qui peut enregistrer (FB-MEN7W7)', async () => {
  const { unmount } = render(createElement(Page))
  expect((await screen.findByRole('link', { name: 'Nouvelle transaction' })).getAttribute('href')).toBe('/comptabilite/transactions?tab=saisie')
  unmount()
  render(createElement(ContexteDroitEcriture.Provider, { value: false }, createElement(Page)))
  await screen.findByRole('alert')
  expect(screen.queryByRole('link', { name: 'Nouvelle transaction' })).toBeNull()
})
