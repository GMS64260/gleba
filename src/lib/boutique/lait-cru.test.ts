import { describe, expect, it } from 'vitest'
import { ErreurStockLie } from './stock-lie'
import { litresLaitCruLigne, validerLaitCruLitres } from './lait-cru'

describe('lait cru vendu par la boutique', () => {
  it('accepte un volume au millilitre et retire la déclaration sur null', () => {
    expect(validerLaitCruLitres(1)).toBe(1)
    expect(validerLaitCruLitres(0.75)).toBe(0.75)
    expect(validerLaitCruLitres(null)).toBeNull()
  })
  it('refuse zéro, un négatif, un texte, un volume trop précis ou démesuré', () => {
    for (const brut of [0, -1, '1', undefined, Number.NaN, 0.0005, 1001]) expect(() => validerLaitCruLitres(brut)).toThrow(ErreurStockLie)
  })
  it('convertit une ligne en litres, sans dérive binaire', () => {
    expect(litresLaitCruLigne({ quantite: 4, laitCruLitres: 0.75 })).toBe(3)
    expect(litresLaitCruLigne({ quantite: 3, laitCruLitres: 0.1 })).toBe(0.3)
    expect(litresLaitCruLigne({ quantite: 3, laitCruLitres: null })).toBe(0)
  })
})
