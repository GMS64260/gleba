import { describe, expect, it } from 'vitest'
import { chargerTauxEcritsFruits, tauxFruitsVerger } from '../tva-vente'

type Db = Parameters<typeof chargerTauxEcritsFruits>[0]
const base = (ecritures: object[]) => ({ venteManuelle: { findMany: async () => ecritures } }) as unknown as Db

// Revue du 2026-12-31 (TVA) : le taux des fruits suit le territoire pour une vente qui s'enregistre,
// et l'écriture pour une vente déjà enregistrée.
describe('taux des fruits du verger', () => {
  it('suit le territoire de la ferme pour une nouvelle vente', async () => {
    const ferme = (territoire: string | null) => ({ exploitation: { findUnique: async () => (territoire ? { territoire } : null) } }) as unknown as Parameters<typeof tauxFruitsVerger>[0]
    expect(await tauxFruitsVerger(ferme('GUADELOUPE'), 'u1')).toBe(2.1)
    expect(await tauxFruitsVerger(ferme('METROPOLE'), 'u1')).toBe(5.5)
    expect(await tauxFruitsVerger(ferme(null), 'u1')).toBe(5.5)
  })

  it('une vente déjà écrite garde le taux de son écriture', async () => {
    const taux = await chargerTauxEcritsFruits(base([
      { sourceType: 'recolte_arbre', sourceId: 4, tauxTVA: 5.5 },
      // Franchise ou client exonéré : ces cas ont leur propre règle, l'écriture à 0 % ne s'impose pas.
      { sourceType: 'recolte_arbre', sourceId: 5, tauxTVA: 0 },
      // Une doublure qui rend d'autres écritures ne trompe pas la lecture.
      { sourceType: 'recolte', sourceId: 6, tauxTVA: 20 },
    ]), 'u1', [4, 5, 6])
    expect([...taux]).toEqual([[4, 5.5]])
  })

  it('sans vente, ne lit rien', async () => {
    const db = { venteManuelle: { findMany: async () => { throw new Error('lecture inutile') } } } as unknown as Db
    expect((await chargerTauxEcritsFruits(db, 'u1', [])).size).toBe(0)
  })
})
