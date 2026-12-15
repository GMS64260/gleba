/**
 * Affichage en lecture seule du stock d'une variété : graines comptées et/ou
 * poids, jamais de conversion de l'un vers l'autre.
 */
import { describe, expect, it } from 'vitest'
import { formaterStockGrainesVariete } from '../affichage-stock-variete'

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
