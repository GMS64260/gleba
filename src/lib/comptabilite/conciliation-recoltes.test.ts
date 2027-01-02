import { describe, expect, it } from 'vitest'
import { concilierRecoltes, resteAvecBoutique, stockBoutiqueDuLot } from './conciliation-recoltes'

describe('concilierRecoltes (D388)', () => {
  it('retire du stock la part livrée d’un lot resté « en stock », sans toucher au total récolté', () => {
    const { parStatut, total } = concilierRecoltes([
      { statut: 'en_stock', unite: 'kg', quantite: 20, stockDisponibleCommercial: 17.5 },
      { statut: 'en_stock', unite: 'kg', quantite: 6.5, stockDisponibleCommercial: null },
    ])
    expect(total).toEqual({ kg: 26.5 })
    expect(parStatut).toEqual({ en_stock: { kg: 24 }, 'livré': { kg: 2.5 } })
  })

  it('rend tout le lot au stock après un retour, et ne crée pas de poste livré vide', () => {
    const { parStatut } = concilierRecoltes([{ statut: 'en_stock', unite: 'kg', quantite: 0.3, stockDisponibleCommercial: 0.3 }])
    expect(parStatut).toEqual({ en_stock: { kg: 0.3 } })
  })

  it('garde les autres statuts et les unités tels quels', () => {
    const { parStatut, total } = concilierRecoltes([
      { statut: 'vendu', unite: 'kg', quantite: 4, stockDisponibleCommercial: 0 },
      { statut: 'en_stock', unite: 'botte', quantite: 10, stockDisponibleCommercial: 0 },
      { statut: 'perdu', unite: null, quantite: 1 },
    ])
    expect(total).toEqual({ kg: 5, botte: 10 })
    expect(parStatut).toEqual({ vendu: { kg: 4 }, 'livré': { botte: 10 }, perdu: { kg: 1 } })
  })

  it('range au bon poste la perte et le don d’un lot lié, le reste de la part sortie restant « livré »', () => {
    const { parStatut, total } = concilierRecoltes([
      {
        statut: 'en_stock', unite: 'kg', quantite: 20, stockDisponibleCommercial: 16,
        sorties: { livraison: 2.5, perte: 1, don: 0.5 },
      },
    ])
    expect(total).toEqual({ kg: 20 })
    expect(parStatut).toEqual({ en_stock: { kg: 16 }, perte: { kg: 1 }, don: { kg: 0.5 }, 'livré': { kg: 2.5 } })
  })

  it('range les sorties de caisse avec les mêmes postes et ignore une nature annulée ou inconnue', () => {
    const { parStatut } = concilierRecoltes([
      {
        statut: 'en_stock', unite: 'kg', quantite: 10, stockDisponibleCommercial: 6,
        sorties: { caisse_perte: 1, caisse_personnel: 0.5, caisse_transformation: 0.25, perte: 0, don: -1, autre: 2 },
      },
    ])
    expect(parStatut).toEqual({ en_stock: { kg: 6 }, perte: { kg: 1 }, consomme: { kg: 0.5 }, 'transformé': { kg: 0.25 }, 'livré': { kg: 2.25 } })
  })

  it('ne sort jamais plus d’un poste que ce qui manque au lot', () => {
    const { parStatut } = concilierRecoltes([
      { statut: 'en_stock', unite: 'kg', quantite: 5, stockDisponibleCommercial: 4, sorties: { perte: 3 } },
    ])
    expect(parStatut).toEqual({ en_stock: { kg: 4 }, perte: { kg: 1 } })
  })
})

// Fiches du 2026-12-31 : la conciliation et la traçabilité ne savaient pas ce que la boutique tient d'un lot.
describe('lot dont une part est en boutique', () => {
  it('stock tenu par la boutique : son reste est celui de la boutique, la vente sort une seule fois', () => {
    // 10 kg confiés en entier, 1 kg vendu en boutique : 9 kg en stock, 1 kg sorti.
    const { parStatut, total } = concilierRecoltes([{ statut: 'en_stock', unite: 'kg', quantite: 10, stockDisponibleCommercial: null, stockBoutique: 9, horsStock: true }])
    expect(total).toEqual({ kg: 10 })
    expect(parStatut).toEqual({ en_stock: { kg: 9 }, 'livré': { kg: 1 } })
  })

  it('part seulement confiée : ce qui reste à la ferme et ce que la boutique a encore sont tous deux en stock', () => {
    // 10,5 kg : 6,125 kg libres à la ferme, 4,375 kg en boutique, rien de vendu.
    const lot = { statut: 'en_stock', unite: 'kg', quantite: 10.5, stockDisponibleCommercial: 6.125 }
    expect(concilierRecoltes([{ ...lot, stockBoutique: 4.375, horsStock: false }]).parStatut).toEqual({ en_stock: { kg: 10.5 } })
    // Un kilo vendu en boutique : il sort, une fois.
    expect(concilierRecoltes([{ ...lot, stockBoutique: 3.375, horsStock: false }]).parStatut).toEqual({ en_stock: { kg: 9.5 }, 'livré': { kg: 1 } })
    // Sans la boutique (ancien calcul), les 4,375 kg confiés étaient dits livrés.
    expect(concilierRecoltes([lot]).parStatut).toEqual({ en_stock: { kg: 6.125 }, 'livré': { kg: 4.375 } })
  })

  it('le reste ne dépasse jamais le poids récolté, et un produit sans stock suivi ne change rien', () => {
    expect(resteAvecBoutique({ quantite: 10, stockDisponibleCommercial: 8 }, 5, false)).toBe(10)
    expect(resteAvecBoutique({ quantite: 10, stockDisponibleCommercial: null }, 25, true)).toBe(10)
    expect(resteAvecBoutique({ quantite: 10, stockDisponibleCommercial: 8 }, null, true)).toBe(8)
    expect(resteAvecBoutique({ quantite: 10, stockDisponibleCommercial: 8 }, undefined, false)).toBe(8)
    expect(resteAvecBoutique({ quantite: 10, stockDisponibleCommercial: 0 }, -2, true)).toBe(0)
  })

  it('la boutique ne dit rien d’un lot quand son produit est illimité ou vendu dans une autre unité', () => {
    expect(stockBoutiqueDuLot('kg', [{ stockDispo: 3.375, unite: 'kg' }, { stockDispo: 1, unite: 'KG' }])).toBe(4.375)
    expect(stockBoutiqueDuLot('piece', [{ stockDispo: 4, unite: 'pièce' }])).toBe(4)
    expect(stockBoutiqueDuLot(null, [{ stockDispo: 0, unite: 'kg' }])).toBe(0)
    expect(stockBoutiqueDuLot('kg', [{ stockDispo: null, unite: 'kg' }])).toBeNull()
    expect(stockBoutiqueDuLot('kg', [{ stockDispo: 3, unite: 'botte' }, { stockDispo: 2, unite: 'kg' }])).toBeNull()
    expect(stockBoutiqueDuLot('kg', [])).toBeNull()
    expect(stockBoutiqueDuLot('kg', undefined)).toBeNull()
  })
})
