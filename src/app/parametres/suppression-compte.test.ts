// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ParametresPage from './page'

const { toast, seDeconnecter } = vi.hoisted(() => ({ toast: vi.fn(), seDeconnecter: vi.fn(async () => {}) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/lib/deconnexion', () => ({ seDeconnecter }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('rubrique=securite') }))
vi.mock('next-auth/react', () => ({ signOut: vi.fn() }))
vi.mock('@/components/shell/AppHeader', () => ({ AppHeader: () => null }))
vi.mock('@/components/abonnement/AbonnementSection', () => ({ AbonnementSection: () => null }))
vi.mock('@/components/meteo', () => ({ StationMeteoConfig: () => null }))
vi.mock('@/hooks/use-modules', () => ({ useModules: () => ({ modules: [], save: vi.fn(), loading: false, isActif: () => false }) }))
vi.mock('@/hooks/use-elevage-modes', () => ({ useElevageModes: () => ({ modes: [], save: vi.fn(), loading: false }) }))
vi.mock('@/hooks/use-is-demo', () => ({ useIsDemoAccount: () => false }))

let repondre: () => Response

beforeEach(() => {
  vi.clearAllMocks()
  window.history.replaceState(null, '', '/parametres?rubrique=securite')
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/account') return init?.method === 'DELETE' ? repondre() : Response.json({ hasPassword: false })
    return Response.json({})
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
})

async function supprimer() {
  render(createElement(ParametresPage))
  fireEvent.click(screen.getByRole('button', { name: 'Supprimer mon compte' }))
  const dialogue = within(await screen.findByRole('dialog'))
  fireEvent.change(dialogue.getByLabelText('Tapez SUPPRIMER pour confirmer'), { target: { value: 'SUPPRIMER' } })
  const bouton = dialogue.getByRole('button', { name: 'Supprimer mon compte' }) as HTMLButtonElement
  await waitFor(() => expect(bouton.disabled).toBe(false))
  fireEvent.click(bouton)
  await waitFor(() => expect(toast).toHaveBeenCalled())
}

describe('Paramètres : réponse à la suppression du compte', () => {
  it.each([
    ['supprimé', () => Response.json({ success: true }), 'Vos données ont été effacées. Un email de confirmation vous a été envoyé.'],
    // L'administration n'envoie pas de courriel : ne pas en annoncer un.
    ['supprimé au même moment par une autre demande', () => Response.json({ error: 'Ce compte est déjà supprimé.' }, { status: 404 }), 'Vos données ont été effacées.'],
  ])('compte %s : l’annonce, puis ferme la session', async (_, rendre, description) => {
    repondre = rendre
    await supprimer()
    expect(toast).toHaveBeenCalledWith({ title: 'Compte supprimé', description, duration: 20000 })
    await waitFor(() => expect(seDeconnecter).toHaveBeenCalledWith({ callbackUrl: '/' }))
  })

  it.each([
    ['un refus du serveur', () => Response.json({ error: 'Rien n’a été effacé.' }, { status: 500 }), 'Rien n’a été effacé.'],
    ['une page d’erreur du proxy', () => new Response('Bad Gateway', { status: 502 }), 'HTTP 502: Bad Gateway'],
  ])('%s se lit, le temps de le lire, sans fermer la session', async (_, rendre, description) => {
    repondre = rendre
    await supprimer()
    expect(toast).toHaveBeenCalledWith({ variant: 'destructive', title: 'Erreur', description, duration: 20000 })
    expect(seDeconnecter).not.toHaveBeenCalled()
  })

  it('réseau coupé pendant la déconnexion : l’annonce reste, sans dire de recommencer', async () => {
    repondre = () => Response.json({ success: true })
    seDeconnecter.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await supprimer()
    await waitFor(() => expect(seDeconnecter).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByText('Suppression...')).toBeNull())
    expect(toast.mock.calls.map(([message]) => message.title)).toEqual(['Compte supprimé'])
  })

  it('sans réponse, dit comment savoir si le compte est supprimé', async () => {
    repondre = () => { throw new TypeError('Failed to fetch') }
    await supprimer()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Erreur', description: expect.stringMatching(/pas arrivée\. Si vous recevez l’email/) }))
    expect(seDeconnecter).not.toHaveBeenCalled()
  })
})
