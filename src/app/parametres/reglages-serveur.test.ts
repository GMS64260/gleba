// @vitest-environment jsdom
/**
 * Paramètres : l'écran ne dit pas « fait » quand le serveur a refusé, et ne
 * montre pas des réglages par défaut à la place de ceux qu'il n'a pas pu lire.
 */
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ParametresPage from './page'

const { toast, confirmDialog, adresse } = vi.hoisted(() => ({ toast: vi.fn(), confirmDialog: vi.fn(async () => true), adresse: { rubrique: '' } }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/lib/global-dialog', () => ({ confirmDialog }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(`rubrique=${adresse.rubrique}`) }))
vi.mock('next-auth/react', () => ({ signOut: vi.fn() }))
vi.mock('@/components/shell/AppHeader', () => ({ AppHeader: () => null }))
vi.mock('@/components/abonnement/AbonnementSection', () => ({ AbonnementSection: () => null }))
vi.mock('@/components/meteo', () => ({ StationMeteoConfig: () => null }))
vi.mock('@/hooks/use-modules', () => ({ useModules: () => ({ modules: [], save: vi.fn(), loading: false, isActif: () => false }) }))
vi.mock('@/hooks/use-elevage-modes', () => ({ useElevageModes: () => ({ modes: [], save: vi.fn(), loading: false }) }))
vi.mock('@/hooks/use-is-demo', () => ({ useIsDemoAccount: () => false }))

let preferences: Record<string, unknown>
let repondre: (url: string, init?: RequestInit) => Response | undefined

function ouvrir(rubrique: string) {
  adresse.rubrique = rubrique
  window.history.replaceState(null, '', `/parametres?rubrique=${rubrique}`)
  return render(createElement(ParametresPage))
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  preferences = {}
  repondre = () => undefined
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const reponse = repondre(url, init)
    if (reponse) return reponse
    if (url === '/api/user/preferences') {
      if (init?.method === 'PUT') Object.assign(preferences, JSON.parse(String(init.body)))
      return Response.json(preferences)
    }
    if (url === '/api/user/applications') return Response.json({
      adresse: 'https://gleba.test/mcp', comprise: true, actions: [],
      applications: [{ id: 'a1', genre: 'accord', nom: 'Claude', hote: 'claude.ai', hoteRetour: 'claude.ai', ecriture: true, jetonApercu: null, connecteeLe: '2026-12-25T10:00:00.000Z', derniereUtilisation: null }],
    })
    return Response.json({})
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
})

describe('Paramètres : plan du jardin', () => {
  it('« Réinitialiser » vaut encore après un rechargement', async () => {
    preferences = { gardenSettings: { planWidth: 120, planHeight: 80 } }
    ouvrir('jardin')
    await waitFor(() => expect((screen.getByLabelText('Hauteur (m)') as HTMLInputElement).value).toBe('80'))
    fireEvent.click(screen.getByRole('button', { name: 'Réinitialiser' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Paramètres réinitialisés' })))
    cleanup()

    ouvrir('jardin')
    await screen.findByText(/À jour avec votre compte/)
    expect((screen.getByLabelText('Hauteur (m)') as HTMLInputElement).value).toBe('30')
  })

  it('« Réinitialiser » refusé par le serveur : les réglages restent, et l’échec est dit', async () => {
    preferences = { gardenSettings: { planWidth: 120, planHeight: 80 } }
    repondre = (_, init) => (init?.method === 'PUT' ? Response.json({ error: 'Panne' }, { status: 500 }) : undefined)
    ouvrir('jardin')
    await waitFor(() => expect((screen.getByLabelText('Hauteur (m)') as HTMLInputElement).value).toBe('80'))
    fireEvent.click(screen.getByRole('button', { name: 'Réinitialiser' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    expect((screen.getByLabelText('Hauteur (m)') as HTMLInputElement).value).toBe('80')
  })

  const couleur = () => document.querySelector<HTMLInputElement>('input[name="plancheColor"]')!
  const garde = () => JSON.parse(localStorage.getItem('gleba_settings') ?? '{}').plancheColor

  it.each([
    ['hors connexion', () => { throw new TypeError('Failed to fetch') }, 'Pas de réponse du serveur. Vérifiez la connexion, puis enregistrez de nouveau.'],
    ['refus du serveur', () => Response.json({ error: 'Panne' }, { status: 500 }), 'Panne'],
  ])('« Enregistrer » %s : rien n’est dit enregistré, et la saisie reste à l’écran (FB-PXDTUH)', async (_, panne, description) => {
    preferences = { gardenSettings: { plancheColor: '#111111' } }
    ouvrir('jardin')
    await screen.findByText(/À jour avec votre compte/)
    fireEvent.change(couleur(), { target: { value: '#00aa00' } })
    repondre = (_url, init) => (init?.method === 'PUT' ? panne() : undefined)
    const enregistrer = () => fireEvent.click(screen.getAllByRole('button', { name: 'Enregistrer' }).find((b) => b.parentElement!.textContent!.includes('Réinitialiser'))!)
    enregistrer()
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ variant: 'destructive', title: 'Réglages non enregistrés', description }))
    expect(screen.getByText(/pas encore enregistrés/)).toBeTruthy()
    expect(couleur().value).toBe('#00aa00')
    // Gardée ici, la couleur aurait été effacée par celle du compte à la visite suivante.
    expect(garde()).toBe('#111111')

    repondre = () => undefined
    enregistrer()
    await waitFor(() => expect(garde()).toBe('#00aa00'))
    expect(preferences).toMatchObject({ gardenSettings: { plancheColor: '#00aa00' } })
    expect(screen.queryByText(/pas encore enregistrés/)).toBeNull()
  })

  it('un texte qui n’est pas une couleur n’est pas enregistré, et l’écran dit lequel', async () => {
    ouvrir('jardin')
    fireEvent.change(screen.getByLabelText('Planches, code de la couleur'), { target: { value: 'vert' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Enregistrer' }).find((b) => b.parentElement!.textContent!.includes('Réinitialiser'))!)
    expect(toast).toHaveBeenCalledWith({
      variant: 'destructive', title: 'Réglages non enregistrés',
      description: 'La couleur des planches n’est pas reconnue. Choisissez-la dans la pastille, ou écrivez un code comme #8B5A2B.',
    })
    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'PUT')).toEqual([])
  })

  it.each(['couleur des planches', 'la couleur d’une planche', 'Image de fond'])('la recherche « %s » mène au plan du jardin', (saisie) => {
    ouvrir('carnet')
    fireEvent.change(screen.getByLabelText('Rechercher un réglage'), { target: { value: saisie } })
    expect(screen.queryByText(/Aucun réglage trouvé/)).toBeNull()
    expect(screen.getByRole('navigation', { name: 'Rubriques des paramètres' }).textContent).toBe('Plan du jardin')
  })

  it('une couleur choisie avant la réponse du serveur n’est pas effacée par elle', async () => {
    let arriver = () => {}
    const attente = new Promise<void>((r) => { arriver = r })
    const lecture = () => attente.then(() => Response.json({ gardenSettings: { plancheColor: '#333333', gridColor: '#444444' } }))
    repondre = (url) => (url === '/api/user/preferences' ? lecture() as unknown as Response : undefined)
    ouvrir('jardin')
    fireEvent.change(couleur(), { target: { value: '#00aa00' } })
    arriver()
    await waitFor(() => expect(document.querySelector<HTMLInputElement>('input[name="gridColor"]')!.value).toBe('#444444'))
    expect(couleur().value).toBe('#00aa00')
  })
})

describe('Paramètres : connexions', () => {
  it('déconnexion refusée par le serveur : l’application reste affichée, et le refus est dit', async () => {
    repondre = (_, init) => (init?.method === 'DELETE' ? Response.json({ error: 'Panne' }, { status: 500 }) : undefined)
    ouvrir('connexions')
    fireEvent.click(await screen.findByRole('button', { name: 'Déconnecter « Claude »' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Panne')
    expect(screen.getByRole('button', { name: 'Déconnecter « Claude »' })).toBeTruthy()
  })
})

describe('Paramètres : notifications', () => {
  it('réglages illisibles : aucune case, donc rien à écraser', async () => {
    repondre = (url) => (url === '/api/user/preferences' ? Response.json({ error: 'Panne' }, { status: 500 }) : undefined)
    ouvrir('notifications')
    expect(await screen.findByText(/réglages n’ont pas pu être lus/)).toBeTruthy()
    expect(screen.queryByTestId('notif-toggle-meteo')).toBeNull()
  })

  it('réglages lus : les cases reprennent les choix enregistrés', async () => {
    preferences = { notifPrefs: { meteo: true } }
    ouvrir('notifications')
    expect((await screen.findByTestId('notif-toggle-meteo')).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByTestId('notif-toggle-resume').getAttribute('aria-checked')).toBe('false')
  })
})
