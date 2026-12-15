import { describe, expect, it } from 'vitest'
import { FOURNISSEUR_TYPES } from '@/lib/iban'
import { LIBELLES_TYPE_FOURNISSEUR, typeFournisseurCanonique } from './type-fournisseur'

describe('type de fournisseur', () => {
  it('ramène les anciens codes à la nomenclature en service', () => {
    expect(typeFournisseurCanonique('semences')).toBe('Semencier')
    expect(typeFournisseurCanonique('Semencier')).toBe('Semencier')
    expect(typeFournisseurCanonique('aliments')).toBe('Aliment')
    expect(typeFournisseurCanonique('animaux')).toBe('Animal')
    expect(typeFournisseurCanonique('matériel')).toBe('Materiel')
    expect(typeFournisseurCanonique(' mixte ')).toBe('Mixte')
  })

  it('range une valeur absente ou inconnue dans « Mixte »', () => {
    expect(typeFournisseurCanonique(null)).toBe('Mixte')
    expect(typeFournisseurCanonique('')).toBe('Mixte')
    expect(typeFournisseurCanonique('autre chose')).toBe('Mixte')
  })

  it('donne un libellé à chaque type', () => {
    for (const type of FOURNISSEUR_TYPES) {
      expect(typeFournisseurCanonique(type)).toBe(type)
      expect(LIBELLES_TYPE_FOURNISSEUR[type]).toBeTruthy()
    }
  })
})
