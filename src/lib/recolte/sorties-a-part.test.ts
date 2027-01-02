import { describe, expect, it } from 'vitest'
import { LIBELLES_SORTIE_A_PART, sortiesAPart } from './sorties-a-part'

// Fiche du 2026-12-31 : 10,5 kg récoltés, livrés par un bon, absents du registre.
describe('sortiesAPart : un lot soldé par un bon reste visible', () => {
  it('montre la part livrée d’un lot dont le reste est nul', () => {
    const lot = { id: 1, statut: 'en_stock', unite: 'kg', quantite: 10.5, stockDisponibleCommercial: 0, sorties: { livraison: 10.5 } }
    expect(sortiesAPart([lot])).toEqual([{ lot, poste: 'livré', unite: 'kg', quantite: 10.5 }])
    expect(LIBELLES_SORTIE_A_PART['livré']).toBe('Livré ou facturé')
  })

  it('sépare la perte et le don notés au journal de ce qui a été livré', () => {
    const lot = { id: 2, statut: 'en_stock', unite: 'kg', quantite: 10, stockDisponibleCommercial: 2, sorties: { livraison: 5, perte: 2, don: 1 } }
    expect(sortiesAPart([lot]).map((s) => [s.poste, s.quantite]).sort()).toEqual([['don', 1], ['livré', 5], ['perte', 2]])
  })

  it('sans détail du journal, toute la part sortie est dite livrée', () => {
    expect(sortiesAPart([{ id: 3, unite: null, quantite: 4, stockDisponibleCommercial: 1 }]).map((s) => [s.poste, s.unite, s.quantite])).toEqual([['livré', 'kg', 3]])
  })

  it('ne dit rien d’un lot libre, d’un lot entier, d’un lot en boutique ni d’un lot déjà sorti', () => {
    expect(sortiesAPart([
      { id: 4, statut: 'en_stock', unite: 'kg', quantite: 5 },
      { id: 5, statut: 'en_stock', unite: 'kg', quantite: 5, stockDisponibleCommercial: 5 },
      { id: 6, statut: 'en_stock', unite: 'kg', quantite: 5, stockDisponibleCommercial: 0, horsStock: true },
      { id: 7, statut: 'vendu', unite: 'kg', quantite: 5, stockDisponibleCommercial: 0 },
    ])).toEqual([])
  })

  // Fiche du 2026-12-31 : confier 4,375 kg à la boutique les disait « livrés ou facturés » avant toute commande.
  it('la part confiée à la boutique et pas encore vendue n’est pas une sortie ; ce qu’elle a vendu en est une', () => {
    const lot = { id: 8, statut: 'en_stock', unite: 'kg', quantite: 10.5, stockDisponibleCommercial: 6.125 }
    expect(sortiesAPart([{ ...lot, stockBoutique: 4.375 }])).toEqual([])
    expect(sortiesAPart([{ ...lot, stockBoutique: 3.375 }]).map((s) => [s.poste, s.quantite])).toEqual([['livré', 1]])
    // Confié en entier, rien de vendu : rien n'est sorti.
    expect(sortiesAPart([{ ...lot, stockDisponibleCommercial: 0, stockBoutique: 10.5 }])).toEqual([])
  })
})
