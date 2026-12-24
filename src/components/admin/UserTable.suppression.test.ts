// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { toast, refresh } = vi.hoisted(() => ({ toast: vi.fn(), refresh: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
vi.mock('@/lib/global-dialog', () => ({ confirmDialog: vi.fn(async () => true) }))

import { UserTable } from './UserTable'

const membre = {
  id: 'u2', email: 'membre@example.com', name: 'Membre', role: 'USER', active: true, emailVerified: true,
  createdAt: new Date('2026-12-01'), updatedAt: new Date('2026-12-01'), _count: { cultures: 0, planches: 0, recoltes: 0 },
}

beforeEach(() => vi.clearAllMocks())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function supprimer(reponse: Response) {
  vi.stubGlobal('fetch', vi.fn(async () => reponse))
  render(createElement(UserTable, { users: [membre] }))
  fireEvent.keyDown(screen.getAllByRole('button').at(-1)!, { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Supprimer' }))
  await waitFor(() => expect(toast).toHaveBeenCalled())
}

describe('Administration : réponse à la suppression d’un compte', () => {
  it.each([
    ['supprimé', () => Response.json({ success: true }), 'Utilisateur supprimé'],
    ['déjà supprimé', () => Response.json({ error: 'Ce compte est déjà supprimé.' }, { status: 404 }), 'Compte déjà supprimé'],
  ])('compte %s : l’annonce et relit la liste', async (_, rendre, title) => {
    await supprimer(rendre())
    expect(toast).toHaveBeenCalledWith({ title })
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('un refus garde le compte dans la liste et en dit la raison', async () => {
    await supprimer(Response.json({ error: 'Rien n’a été effacé.' }, { status: 500 }))
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Compte non supprimé', description: 'Rien n’a été effacé.', duration: 20000 }))
    expect(refresh).not.toHaveBeenCalled()
  })
})
