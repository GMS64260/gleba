import { describe, expect, it } from 'vitest'
import { construireImpayees } from '../impayees'

// Vente d'élevage n° 1 à crédit, telle que la comptabilité en garde la copie.
const copie = {
  id: 2, date: '2026-10-27', description: 'Œufs fictifs', categorie: 'oeufs', montant: 12, montantRegle: 5,
  auto: true, sourceType: 'vente_produit', sourceId: 1,
}

describe('créance d’une vente d’élevage, pour un membre à qui l’élevage est fermé', () => {
  it('la copie comptable porte la créance, sous l’identité de la vente', () => {
    const { items, total } = construireImpayees({ ventes: null, ventesManuelles: [copie] })
    expect(total).toBe(7)
    expect(items).toMatchObject([{ id: 1, source: 'VenteProduit', montant: 7 }])
  })
  it('la copie reste écartée quand les ventes d’élevage ont été lues', () => {
    expect(construireImpayees({ ventes: [], ventesManuelles: [copie] }).items).toEqual([])
    expect(construireImpayees({ ventesManuelles: [copie] }).items).toEqual([])
  })
})
