import { describe, expect, it } from 'vitest'
import { CATEGORIE_FACTURES_SANS_VENTE, partsFacturesSansVente } from './parts-factures-sans-vente'

const f = (type: string, totalTTC: number, moduleSource: string | null) => ({ type, totalTTC, moduleSource })

describe('partsFacturesSansVente (D395)', () => {
  it('compte une facture saisie sans vente, et son avoir en négatif', () => {
    const parts = partsFacturesSansVente([f('facture', 31.65, null), f('avoir', 10, null)], () => 'EUR', '#000')
    expect(parts).toEqual([
      { categorie: CATEGORIE_FACTURES_SANS_VENTE, montant: 31.65, couleur: '#000', monnaie: 'EUR' },
      { categorie: CATEGORIE_FACTURES_SANS_VENTE, montant: -10, couleur: '#000', monnaie: 'EUR' },
    ])
  })
  it('laisse de côté les factures qui portent une vente d’atelier, déjà comptées dans leur catégorie', () => {
    expect(partsFacturesSansVente([f('facture', 50, 'elevage'), f('avoir', 5, 'verger'), f('facture', 0, null)], () => 'EUR', '#000')).toEqual([])
  })
})
