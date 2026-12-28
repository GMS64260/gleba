import { describe, expect, it } from 'vitest'
import { CATEGORIE_FACTURES_SANS_VENTE, partsFactures, rangementEcriture } from './parts-factures-sans-vente'

let id = 0
const f = (type: string, totalTTC: number, plus: { stockSansVente?: string; categorieGardee?: string; factureOrigineId?: number; id?: number } = {}) =>
  ({ id: ++id, type, totalTTC, factureOrigineId: null, stockSansVente: null, categorieGardee: null, ...plus })
const couleur = (cle: string) => cle
const lire = (factures: ReturnType<typeof f>[], vendues = new Map<number, string>()) =>
  partsFactures(factures, vendues, () => 'EUR', couleur).map((p) => [p.categorie, p.montant])

describe('parts des factures dans les revenus par catégorie', () => {
  it('compte une facture saisie sans vente, et son avoir en négatif (D395)', () => {
    expect(partsFactures([f('facture', 31.65)], new Map(), () => 'EUR', couleur)).toEqual([{ categorie: CATEGORIE_FACTURES_SANS_VENTE, montant: 31.65, couleur: 'service', monnaie: 'EUR' }])
    expect(lire([f('avoir', 10), f('facture', 0)])).toEqual([[CATEGORIE_FACTURES_SANS_VENTE, -10]])
  })
  it('range une vente d’atelier facturée dans sa catégorie, et son avoir avec elle (C12)', () => {
    const vendues = new Map([[901, 'viande'], [902, 'recolte'], [903, 'bois']])
    expect(lire([f('facture', 105.5, { id: 901 }), f('avoir', 20, { factureOrigineId: 901 }), f('facture', 40, { id: 902 }), f('avoir', 5, { factureOrigineId: 903 })], vendues))
      .toEqual([['Viande', 105.5], ['Viande', -20], ['Légumes (récoltes)', 40], ['Bois', -5]])
  })
  it('range une facture à ligne de stock par son produit, celle qui en mêle plusieurs à part', () => {
    expect(lire([f('facture', 40, { stockSansVente: 'recolte' }), f('facture', 12, { stockSansVente: 'oeufs' }), f('facture', 20, { stockSansVente: 'mixte' })]))
      .toEqual([['Légumes (récoltes)', 40], ['Oeufs', 12], [CATEGORIE_FACTURES_SANS_VENTE, 20]])
  })
  it('garde la catégorie figée d’une facture dont la vente a été annulée', () => {
    expect(lire([f('facture', 100, { categorieGardee: 'viande' }), f('avoir', 100, { categorieGardee: 'viande' })])).toEqual([['Viande', 100], ['Viande', -100]])
  })
  it('range une écriture d’atelier comme la vente facturée', () => {
    const auto = (sourceType: string, categorie: string, type?: string) => rangementEcriture({ auto: true, sourceType, categorie }, type).categorie
    expect([auto('recolte', 'legumes'), auto('recolte_arbre', 'fruits'), auto('production_bois', 'bois'), auto('abattage', 'viande'), auto('vente_produit', 'produits_ruche', 'miel'), auto('vente_produit', 'viande', 'viande')])
      .toEqual(['Légumes (récoltes)', 'Fruits', 'Bois', 'Viande', 'Miel', 'Viande'])
    expect(rangementEcriture({ categorie: 'legumes' }).categorie).toBe('Légumes')
  })
})
