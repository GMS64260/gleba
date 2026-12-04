import { describe, expect, it } from 'vitest'
import { CATEGORIE_FACTURES_SANS_VENTE, partsFacturesSansVente } from './parts-factures-sans-vente'

const f = (type: string, totalTTC: number, moduleSource: string | null, stockSansVente: string | null = null) =>
  ({ type, totalTTC, moduleSource, stockSansVente })
const couleur = (cle: string) => cle

describe('partsFacturesSansVente (D395)', () => {
  it('compte une facture saisie sans vente, et son avoir en négatif', () => {
    const parts = partsFacturesSansVente([f('facture', 31.65, null), f('avoir', 10, null)], () => 'EUR', couleur)
    expect(parts).toEqual([
      { categorie: CATEGORIE_FACTURES_SANS_VENTE, montant: 31.65, couleur: 'service', monnaie: 'EUR' },
      { categorie: CATEGORIE_FACTURES_SANS_VENTE, montant: -10, couleur: 'service', monnaie: 'EUR' },
    ])
  })
  it('laisse de côté les factures qui portent une vente d’atelier, déjà comptées dans leur catégorie', () => {
    expect(partsFacturesSansVente([f('facture', 50, 'elevage'), f('avoir', 5, 'verger'), f('facture', 0, null)], () => 'EUR', couleur)).toEqual([])
  })
  it('range une facture à ligne de stock sans vente portée dans la catégorie de son produit, avoir compris', () => {
    const parts = partsFacturesSansVente(
      [f('facture', 40, 'potager', 'recolte'), f('avoir', 8, 'potager', 'recolte'), f('facture', 12, 'elevage', 'oeufs')],
      () => 'EUR', couleur,
    )
    expect(parts).toEqual([
      { categorie: 'Légumes (récoltes)', montant: 40, couleur: 'legumes', monnaie: 'EUR' },
      { categorie: 'Légumes (récoltes)', montant: -8, couleur: 'legumes', monnaie: 'EUR' },
      { categorie: 'Oeufs', montant: 12, couleur: 'oeufs', monnaie: 'EUR' },
    ])
  })
  it('garde dans les factures sans vente liée celle qui mêle plusieurs types de stock', () => {
    expect(partsFacturesSansVente([f('facture', 20, 'autre', 'mixte')], () => 'EUR', couleur)).toEqual([
      { categorie: CATEGORIE_FACTURES_SANS_VENTE, montant: 20, couleur: 'service', monnaie: 'EUR' },
    ])
  })
})
