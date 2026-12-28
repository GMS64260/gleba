import { describe, expect, it } from 'vitest'
import { classerAlertesStock, type ProduitPourAlerteStock } from './alertes-stock'
import { champsStockLie, pasStockLie, respectePasStockLie, quantiteStockLie } from './stock-lie'
import { lignesHorsPasStockLie, pasProduitLie, type EtatStockLie } from './stock-lie-disponible'
import { motifFractionBoutique, quantiteVendableBoutique } from './unites'

describe('un demi-bocal ne se vend pas (signalement du 2026-12-27)', () => {
  it('le compteur garde sa valeur, le client n’en voit que les unités entières', () => {
    expect(quantiteVendableBoutique(0.5, 'bocal')).toBe(0)
    expect(quantiteVendableBoutique(2.5, 'Pièce')).toBe(2)
    expect(quantiteVendableBoutique(2.9999999999, 'bocal')).toBe(3)
    expect(quantiteVendableBoutique(0.5, 'kg')).toBe(0.5)
  })
  it('refuse la fraction dans une unité indivisible, jamais au poids ni en illimité', () => {
    expect(motifFractionBoutique(0.5, 'bocal')).toContain('« bocal » se compte en unités entières')
    expect(motifFractionBoutique(3, 'bocal')).toBeNull()
    expect(motifFractionBoutique(null, 'bocal')).toBeNull()
    expect(motifFractionBoutique(0.5, 'L')).toBeNull()
  })
  it('le tableau de bord dit rupture, comme la vitrine', () => {
    const produit = (id: number, plus: Partial<ProduitPourAlerteStock>): ProduitPourAlerteStock => ({ id, nom: `Produit ${id}`, actif: true, stockDispo: null, unite: 'bocal', categorie: null, stockLieMode: null, ...champsStockLie(null), ...plus })
    const { stockBas, ruptures } = classerAlertesStock([produit(1, { stockDispo: 0.5 }), produit(2, { stockDispo: 2.5 }), produit(3, { stockDispo: 0.5, unite: 'kg' })], null)
    expect(ruptures.map((p) => p.id)).toEqual([1])
    expect(stockBas.map((p) => [p.id, p.stockDispo])).toEqual([[3, 0.5], [2, 2]])
  })
})

describe('pas de vente d’un stock relié (signalement du 2026-12-27)', () => {
  it.each([
    [1, false, 0.001], [0.001, false, 1], [0.5, false, 0.005], [0.333, false, 0.005], [1.425, false, 0.001], [0.05, false, 0.05],
    [12, true, 0.25], [10, true, 0.1], [1, true, 1], [16, true, 0.25],
  ])('%s par unité vendue (à la pièce : %s) : pas de %s', (conditionnement, denombrable, pas) => {
    expect(pasStockLie(conditionnement, denombrable)).toBe(pas)
  })
  it('toute quantité au pas sort au moins un millième du stock, ou un nombre entier de pièces', () => {
    for (let contenu = 1; contenu <= 3000; contenu += 7) {
      const pas = pasStockLie(contenu / 1000, false)
      for (const n of [1, 2, 3, 7]) {
        const quantite = Math.round(n * pas * 1000) / 1000
        expect(respectePasStockLie(quantite, pas)).toBe(true)
        expect(quantiteStockLie(quantite, contenu / 1000)).toBeGreaterThan(0)
      }
    }
    for (let pieces = 1; pieces <= 60; pieces++) {
      const pas = pasStockLie(pieces, true)
      expect(Number.isInteger(quantiteStockLie(pas, pieces))).toBe(true)
    }
  })
  it('0,4 g de pommes tenues en kg : refusé avant la commande, avec le pas à respecter', () => {
    const pommes = { type: 'fruit' as const, ref: 'pommier', conditionnement: 0.001 }
    const etats = new Map<string, EtatStockLie>([['fruit:pommier', { type: 'fruit', ref: 'pommier', nom: 'Fruits : Pommier', unite: 'kg', disponible: 44, retenu: 0, tauxTVA: 5.5 }]])
    expect(pasProduitLie(etats, pommes)).toBe(1)
    const ligne = (quantite: number) => ({ quantite, ...champsStockLie(pommes) })
    expect(lignesHorsPasStockLie(etats, [ligne(0.4)])).toEqual([{ ligne: ligne(0.4), pas: 1 }])
    expect(lignesHorsPasStockLie(etats, [ligne(1.5)])).toHaveLength(1)
    expect(lignesHorsPasStockLie(etats, [ligne(400), { quantite: 0.4, ...champsStockLie(null) }])).toEqual([])
  })
  it('stock vide aujourd’hui : les œufs restent à la pièce entière', () => {
    expect(pasProduitLie(new Map(), { type: 'oeufs', ref: 'stock', conditionnement: 6 })).toBe(0.5)
    expect(pasProduitLie(new Map(), { type: 'ruche', ref: 'miel', conditionnement: 6 })).toBe(0.001)
  })
})
