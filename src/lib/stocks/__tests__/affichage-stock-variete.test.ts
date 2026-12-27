/**
 * Affichage en lecture seule du stock d'une variété : graines comptées et/ou
 * poids, jamais de conversion de l'un vers l'autre.
 */
import { describe, expect, it } from 'vitest'
import { accorderGraines, estEnStockSemences, formaterStockGrainesVariete } from '../affichage-stock-variete'

describe('formaterStockGrainesVariete', () => {
  it('affiche le nombre de graines seul', () => {
    expect(formaterStockGrainesVariete(null, 15)).toBe('15 graines')
  })

  it('accorde le singulier', () => {
    expect(formaterStockGrainesVariete(null, 1)).toBe('1 graine')
  })

  it('affiche le poids seul avec la virgule française', () => {
    expect(formaterStockGrainesVariete(0.12, null)).toBe('0,12 g')
  })

  it('affiche les deux quand les deux sont renseignés', () => {
    expect(formaterStockGrainesVariete(0.12, 15)).toBe('15 graines · 0,12 g')
  })

  it('traite 0 comme renseigné', () => {
    expect(formaterStockGrainesVariete(0, null)).toBe('0 g')
    expect(formaterStockGrainesVariete(null, 0)).toBe('0 graine')
  })

  it('renvoie un tiret quand rien n\'est renseigné', () => {
    expect(formaterStockGrainesVariete(null, null)).toBe('-')
    expect(formaterStockGrainesVariete(undefined, undefined)).toBe('-')
  })
})

describe('estEnStockSemences', () => {
  it('compte une variété qui n\'a que des graines comptées', () => {
    expect(estEnStockSemences({ stockGraines: null, stockNbGraines: 30 })).toBe(true)
  })

  it('compte une variété qui n\'a qu\'un poids', () => {
    expect(estEnStockSemences({ stockGraines: 2.5, stockNbGraines: null })).toBe(true)
  })

  it('ne compte pas une variété vide, nulle ou à zéro', () => {
    expect(estEnStockSemences({ stockGraines: null, stockNbGraines: null })).toBe(false)
    expect(estEnStockSemences({ stockGraines: 0, stockNbGraines: 0 })).toBe(false)
    expect(estEnStockSemences({})).toBe(false)
  })
})

describe('accorderGraines', () => {
  it('singulier pour 0 et 1, pluriel au-delà', () => {
    expect([0, 1, 2].map(accorderGraines)).toEqual(['graine', 'graine', 'graines'])
  })
})
