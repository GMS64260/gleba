import { expect, it } from 'vitest'
import { atelierProduitBoutique } from './ventes-en-ligne'

it.each([
  ['des fruits du verger, même sans catégorie', { stockLieType: 'fruit', categorie: null }, 'verger'],
  ['des œufs reliés au stock', { stockLieType: 'oeufs', categorie: 'fruits' }, 'elevage'],
  ['du lait cru déclaré', { laitCruLitres: 1, categorie: 'autre' }, 'elevage'],
  ['des fraises publiées depuis le maraîchage', { recolteId: 7, categorie: 'fruits' }, 'potager'],
  ['un produit sans lien, par sa catégorie', { categorie: 'fruits' }, 'verger'],
] as const)('range %s dans leur atelier', (_, produit, atelier) => {
  expect(atelierProduitBoutique(produit)).toBe(atelier)
})
