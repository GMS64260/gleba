import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/prisma', () => ({ default: {} }))

import { normalizeReferentielKey } from '@/lib/normalize'
import { ensureFournisseurForUser } from '../ensure-fournisseur'

type Fiche = { id: string; nom: string; userId: string | null }

/**
 * Le filtre d'accès (`whereFournisseurAccessible`) est éprouvé sur une vraie
 * base par `fournisseurs-par-ferme.integration.test.ts` ; ici, la base rend déjà
 * des fiches accessibles.
 */
function base(fiches: Fiche[]) {
  return {
    fournisseur: {
      findMany: vi.fn(async ({ where }: { where: { nomNormalise: string } }) =>
        fiches.filter((f) => normalizeReferentielKey(f.nom) === where.nomNormalise)),
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) => fiches.find((f) => f.id === where.id) ?? null),
      create: vi.fn(),
    },
  }
}
const kokopelli: Fiche = { id: 'Kokopelli', nom: 'Kokopelli', userId: null }

describe('ensureFournisseurForUser', () => {
  it('rattache un nom à la fiche existante, sans tenir compte de la casse ni des accents', async () => {
    const db = base([kokopelli, { id: 'cuid-1', nom: 'La Pépinière de Sainte Marthe', userId: null }])
    expect(await ensureFournisseurForUser('compte-a', { nom: '  la pepiniere de sainte marthe ' }, db as never)).toBe('cuid-1')
    expect(db.fournisseur.create).not.toHaveBeenCalled()
  })

  it('préfère la fiche de la ferme à celle du catalogue qui porte le même nom', async () => {
    const db = base([kokopelli, { id: 'cuid-2', nom: 'KOKOPELLI', userId: 'compte-a' }])
    expect(await ensureFournisseurForUser('compte-a', { nom: 'Kokopelli' }, db as never)).toBe('cuid-2')
  })

  it('ne crée jamais de fiche pour un nom inconnu : la dépense garde le nom saisi', async () => {
    const db = base([kokopelli])
    expect(await ensureFournisseurForUser('compte-a', { nom: 'Jean Martin (voisin, foin)' }, db as never)).toBeNull()
    expect(await ensureFournisseurForUser('compte-a', { nom: '   ' }, db as never)).toBeNull()
    expect(db.fournisseur.create).not.toHaveBeenCalled()
  })

  it("respecte un identifiant choisi s'il est accessible, et l'ignore sinon", async () => {
    const db = base([kokopelli])
    expect(await ensureFournisseurForUser('compte-a', { fournisseurId: 'Kokopelli' }, db as never)).toBe('Kokopelli')
    expect(await ensureFournisseurForUser('compte-a', { fournisseurId: 'Inconnu' }, db as never)).toBeNull()
  })
})
