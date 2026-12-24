/**
 * DELETE /api/admin/users/[id] — même garde que `DELETE /api/account` (revue du
 * 2026-12-22) : la suppression est répétée à blanc avant d'arrêter l'abonnement
 * chez Stripe, qui ne se rétablit pas.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userDelete: vi.fn(),
  transaction: vi.fn(),
  txExecuteRaw: vi.fn(),
  arreterPaiements: vi.fn(),
  reprendre: vi.fn(),
  photos: vi.fn(),
  sansCle: vi.fn(),
  fichiers: vi.fn(),
}))

vi.mock('@/lib/auth-utils', () => ({
  requireAdminApi: async () => ({
    error: null,
    session: { user: { id: 'admin-1', acteurId: 'admin-1', role: 'ADMIN', email: 'admin@example.com' } },
  }),
  hashPassword: async (p: string) => `hash:${p}`,
}))
vi.mock('@/lib/prisma', () => ({
  default: { user: { findUnique: m.userFindUnique }, $transaction: m.transaction },
}))
vi.mock('@/lib/abonnement/stripe', () => ({ arreterAvantSuppression: m.arreterPaiements }))
vi.mock('@/lib/account-lifecycle', () => ({
  COMMUNAUTE_USER_ID: 'communaute',
  reprendreReferentielCommunaute: m.reprendre,
  retirerPhotosReferentiel: m.photos,
  supprimerDonneesSansCleEtrangere: m.sansCle,
  supprimerFichiersUtilisateur: m.fichiers,
}))
vi.mock('@/lib/caisse/conservation', () => ({
  purgerCaisseEntrainementTx: vi.fn(),
  refusConservationCaisse: vi.fn(async () => null),
}))

import { DELETE } from './route'

const supprimer = (id: string) =>
  DELETE(new NextRequest(`http://local.test/api/admin/users/${id}`, { method: 'DELETE' }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.clearAllMocks()
  m.userFindUnique.mockResolvedValue({ id: 'u2', email: 'membre@example.com', role: 'USER' })
  m.transaction.mockImplementation((callback: (tx: unknown) => unknown) =>
    callback({ user: { delete: m.userDelete }, $executeRaw: m.txExecuteRaw })
  )
  m.reprendre.mockResolvedValue({ reprises: 3 })
  m.photos.mockResolvedValue(['/uploads/referentiel/membre/x-1200.jpg'])
  m.fichiers.mockResolvedValue({ dossiersSupprimes: 4, echecs: [] })
})

describe('DELETE /api/admin/users/[id] — répétition à blanc', () => {
  it('répète la suppression, arrête l’abonnement, puis supprime', async () => {
    const res = await supprimer('u2')

    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ success: true, referentielReprisParCommunaute: 3, fichiersSupprimes: 4 })
    const [repetition, suppression] = m.userDelete.mock.invocationCallOrder
    const [arret] = m.arreterPaiements.mock.invocationCallOrder
    expect(repetition).toBeLessThan(arret)
    expect(arret).toBeLessThan(suppression)
    await expect(m.transaction.mock.results[0].value).rejects.toThrow()
    expect(m.fichiers).toHaveBeenCalledWith('u2', ['/uploads/referentiel/membre/x-1200.jpg'])
  })

  it('n’arrête pas l’abonnement et ne touche à aucun fichier quand la base refuse', async () => {
    m.userDelete.mockRejectedValueOnce(new Error('clé étrangère'))
    const journal = vi.spyOn(console, 'error').mockImplementation(() => {})

    const res = await supprimer('u2')

    expect(res.status).toBe(500)
    expect((await res.json()).error)
      .toBe('La suppression n’a pas pu aboutir. Rien n’a été effacé et l’abonnement n’a pas changé. La cause est dans le journal du serveur.')
    expect(journal).toHaveBeenCalled()
    journal.mockRestore()
    expect(m.arreterPaiements).not.toHaveBeenCalled()
    expect(m.transaction).toHaveBeenCalledTimes(1)
    expect(m.fichiers).not.toHaveBeenCalled()
  })

  it.each([
    ['à l’arrêt des paiements', () => m.arreterPaiements.mockRejectedValueOnce(new Error('Prestataire indisponible')), 'Le compte n’est pas supprimé : l’arrêt de l’abonnement n’a pas été confirmé.'],
    ['après l’arrêt', () => m.userDelete.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('base indisponible')), 'Le compte n’est pas encore supprimé, mais les prélèvements éventuels sont arrêtés.'],
  ])('un échec %s renvoie au journal du serveur, pas au support', async (_, echouer, constat) => {
    echouer()
    const journal = vi.spyOn(console, 'error').mockImplementation(() => {})

    const res = await supprimer('u2')

    journal.mockRestore()
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe(`${constat} Recommencez dans un instant ; la cause est dans le journal du serveur.`)
    expect(m.fichiers).not.toHaveBeenCalled()
  })
})
