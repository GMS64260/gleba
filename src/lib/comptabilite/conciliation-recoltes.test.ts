import { describe, expect, it } from 'vitest'
import { concilierRecoltes } from './conciliation-recoltes'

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
