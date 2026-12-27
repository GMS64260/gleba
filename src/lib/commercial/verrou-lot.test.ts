import { describe, expect, it } from 'vitest'
import { raisonLotRetenu } from './verrou-lot'

describe('raisonLotRetenu : la vraie raison d’abord', () => {
  const libre = { reserve: false, enBoutique: false }
  it.each([
    ['libre', { stockDisponibleCommercial: null }, libre, null],
    // En boutique, le lot porte aussi un stock commercial : ce n'est pas un bon de livraison qu'il faut chercher.
    ['en vente', { stockDisponibleCommercial: 4 }, { ...libre, enBoutique: true }, /suivie dans votre boutique/],
    ['livré', { stockDisponibleCommercial: 4 }, libre, /lié à un document commercial ou à votre boutique/],
    ['au marché', { stockDisponibleCommercial: 4 }, { reserve: true, enBoutique: true }, /réservée à un marché/],
  ])('%s', (_, lot, etat, raison) => {
    const rendu = raisonLotRetenu(lot, etat)
    if (raison) expect(rendu).toMatch(raison)
    else expect(rendu).toBeNull()
  })
})
