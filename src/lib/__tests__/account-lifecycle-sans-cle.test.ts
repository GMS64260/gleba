import { describe, expect, it, vi } from 'vitest'

import { supprimerDonneesSansCleEtrangere } from '@/lib/account-lifecycle'

/**
 * Revue du 2026-11-04 — neuf tables d'élevage et les aliments privés portent
 * le compte sans clé étrangère : la cascade de `users` ne les atteint pas.
 */
describe('supprimerDonneesSansCleEtrangere', () => {
  it('vide les neuf tables par user_id, et les aliments privés que rien ne référence', async () => {
    const modeles = [
      'pesee', 'reservationElevage', 'testSanteElevage', 'pedigreeElevage', 'planRation',
      'prophylaxieElevage', 'realisationTacheElevage', 'tacheTerrainElevage', 'historiqueLotAnimal',
    ]
    const tx: Record<string, { deleteMany: ReturnType<typeof vi.fn> }> = {}
    for (const m of [...modeles, 'aliment', 'genericCache']) tx[m] = { deleteMany: vi.fn(async () => ({ count: 1 })) }
    // Purge des journaux de stock (sans effet dans le dépôt public, fonction SQL sur gleba.fr).
    const executeRaw = vi.fn(async () => 0)
    Object.assign(tx, { $executeRaw: executeRaw })

    const total = await supprimerDonneesSansCleEtrangere(tx as never, 'compte-a')

    for (const m of modeles) expect(tx[m].deleteMany).toHaveBeenCalledWith({ where: { userId: 'compte-a' } })
    expect(tx.aliment.deleteMany).toHaveBeenCalledWith({
      where: { ownerUserId: 'compte-a', consommations: { none: {} } },
    })
    // Les réponses de création gardées un jour citent ses données ; elles ne se comptent pas comme telles.
    expect(tx.genericCache.deleteMany).toHaveBeenCalledWith({ where: { key: { startsWith: 'creation:compte-a:' } } })
    expect(total).toBe(10)
  })
})
