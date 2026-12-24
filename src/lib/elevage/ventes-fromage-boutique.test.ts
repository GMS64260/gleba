import { describe, expect, it } from 'vitest'
import { projeterVentesFromage } from './economie-lait-ventes'
import { projeterVentesBoutiqueFromage, type MouvementBoutiqueFromage } from './ventes-fromage-boutique'

const recette = new Date('2026-12-31T10:00:00Z')
const m = (o: Partial<MouvementBoutiqueFromage>): MouvementBoutiqueFromage =>
  ({ lotFromageId: 'A', date: new Date('2027-01-02T10:00:00Z'), quantite: 1, unite: 'pièce', poidsKg: 0.3, commandeId: 7, ligneId: 70, totalLigne: 20, recette, ...o })
const somme = (r: ReturnType<typeof projeterVentesBoutiqueFromage>, lot: string) => ({
  quantite: r.filter(x => x.lotFromageId === lot).reduce((n, x) => n + x.quantite, 0),
  montant: r.filter(x => x.lotFromageId === lot).reduce((n, x) => n + x.montant, 0),
})

describe('fromages vendus par la boutique en ligne', () => {
  it('répartit la ligne entre les lots servis, montant à la date de la recette', () => {
    const r = projeterVentesBoutiqueFromage([m({}), m({ lotFromageId: 'B' })])
    expect(somme(r, 'A')).toEqual({ quantite: 1, montant: 10 })
    expect(somme(r, 'B')).toEqual({ quantite: 1, montant: 10 })
    expect(r.filter(x => x.montant !== 0).every(x => x.date === recette)).toBe(true)
    expect(r.every(x => x.source === 'boutique:7')).toBe(true)
  })
  it('donne le reste des centimes au dernier lot', () => {
    const r = projeterVentesBoutiqueFromage([m({ totalLigne: 10, quantite: 1 }), m({ totalLigne: 10, quantite: 2, lotFromageId: 'B' })])
    expect(somme(r, 'A').montant + somme(r, 'B').montant).toBe(10)
    expect(somme(r, 'A').montant).toBe(3.33)
  })
  it('ne compte ni montant ni quantité pour une commande annulée et rendue', () => {
    const r = projeterVentesBoutiqueFromage([m({ recette: null }), m({ recette: null, quantite: -1, poidsKg: -0.3 })])
    expect(somme(r, 'A')).toEqual({ quantite: 0, montant: 0 })
  })
  it('entre dans le bilan par lot sans toucher les autres sources', () => {
    const lots = [{ id: 'A', typeFromage: 'Tomme', nbPieces: 4, poidsTotalKg: 1.2 }]
    const ventes = projeterVentesFromage({ lots, atelier: [], factures: [], mouvements: [], directes: projeterVentesBoutiqueFromage([m({ quantite: 2, date: recette })]) }, 'EUR')
    expect(ventes).toEqual([expect.objectContaining({ lotFromageId: 'A', quantite: 2, unite: 'pièce', prixTotal: 20 })])
  })
  it('sépare recette et sortie quand elles tombent sur deux exercices', () => {
    const lots = [{ id: 'A', typeFromage: 'Tomme', nbPieces: 4, poidsTotalKg: 1.2 }]
    const directes = projeterVentesBoutiqueFromage([m({ quantite: 2 })])
    const en2026 = projeterVentesFromage({ lots, atelier: [], factures: [], mouvements: [], directes }, 'EUR', { debut: new Date('2026-01-01T00:00:00Z'), fin: new Date('2026-12-31T23:59:59Z') })
    const en2027 = projeterVentesFromage({ lots, atelier: [], factures: [], mouvements: [], directes }, 'EUR', { debut: new Date('2027-01-01T00:00:00Z'), fin: new Date('2027-12-31T23:59:59Z') })
    expect(en2026[0]).toMatchObject({ prixTotal: 20, quantite: 0 })
    expect(en2027[0]).toMatchObject({ prixTotal: 0, quantite: 2 })
  })
})
