import { describe, expect, it } from 'vitest'
import { ventilerTvaParTaux } from '@/lib/facture-tva-par-taux'

const l = (netAmount: number, vatRate: number) => ({ netAmount, vatRate })
const somme = (v: { tva: number }[]) => Math.round(v.reduce((s, t) => s + t.tva, 0) * 100) / 100

describe('ventilation de la TVA par taux des factures structurées', () => {
  it('retrouve une TVA arrondie par taux', () => {
    const ventilation = ventilerTvaParTaux([l(100, 5.5), l(50, 20), l(25, 20)], 20.5)
    expect(ventilation).toEqual([{ taux: 5.5, base: 100, tva: 5.5 }, { taux: 20, base: 75, tva: 15 }])
  })

  it('retrouve une TVA arrondie ligne par ligne, que la somme globale refusait', () => {
    // Trois lignes à 1,00 € et 5,5 % : 0,06 chacune, soit 0,18 ; la base
    // sommée donne 0,165, soit 0,17.
    const lignes = [l(1, 5.5), l(1, 5.5), l(1, 5.5)]
    const parLigne = ventilerTvaParTaux(lignes, 0.18)
    expect(parLigne).toEqual([{ taux: 5.5, base: 3, tva: 0.18 }])
    expect(ventilerTvaParTaux(lignes, 0.17)).toEqual([{ taux: 5.5, base: 3, tva: 0.17 }])
  })

  it('à deux taux, les montants par taux somment toujours au total enregistré', () => {
    const lignes = [l(10.05, 5.5), l(3.33, 5.5), l(10.05, 20), l(0.99, 20)]
    for (const total of [2.95, 2.94]) {
      const ventilation = ventilerTvaParTaux(lignes, total)
      if (ventilation) expect(somme(ventilation)).toBe(total)
    }
    expect(ventilerTvaParTaux(lignes, 2.95)).not.toBeNull()
  })

  it('arrondit en décimal : 23 € à 5,5 % font 1,27 € de TVA, comme à la création de la pièce (D341)', () => {
    // 23 × 5,5 / 100 = 1,265 : l'arrondi binaire rendait 1,26 et aucune
    // ventilation ne retrouvait le total 3,37, d'où un refus de l'export.
    expect(ventilerTvaParTaux([l(23, 5.5), l(100, 2.1)], 3.37)).toEqual([
      { taux: 2.1, base: 100, tva: 2.1 },
      { taux: 5.5, base: 23, tva: 1.27 },
    ])
  })

  it('refuse un total qu’aucun arrondi ne retrouve', () => {
    expect(ventilerTvaParTaux([l(100, 20)], 19)).toBeNull()
    expect(ventilerTvaParTaux([l(1, 5.5), l(1, 5.5), l(1, 5.5)], 0.2)).toBeNull()
  })

  it('garde par taux la TVA enregistrée des lignes, quand elle est donnée (avoir)', () => {
    const lignes = [{ netAmount: 14.01, vatRate: 5.5, vatAmount: 0.75 }, { netAmount: 5.2, vatRate: 20, vatAmount: 1.06 }]
    expect(ventilerTvaParTaux(lignes, 1.81)).toEqual([{ taux: 5.5, base: 14.01, tva: 0.75 }, { taux: 20, base: 5.2, tva: 1.06 }])
    expect(ventilerTvaParTaux(lignes, 1.9)).toBeNull()
  })

  it('franchise : taux nul, TVA nulle', () => {
    expect(ventilerTvaParTaux([l(40, 0), l(2.5, 0)], 0)).toEqual([{ taux: 0, base: 42.5, tva: 0 }])
  })

  // Une pièce enregistrée avant D341 a été arrondie en binaire (1,005 → 1,00) :
  // son total doit rester retrouvé, sinon son export serait refusé après coup.
  it("retrouve encore le total d'une pièce arrondie en binaire avant D341", () => {
    const lignes = [{ netAmount: 20.1, vatRate: 5 }] // TVA 1,005 : 1,01 en décimal, 1,00 en binaire
    expect(Math.round(20.1 * 5 / 100 * 100)).toBe(100)
    expect(ventilerTvaParTaux(lignes, 1.0)).toEqual([{ taux: 5, base: 20.1, tva: 1 }])
    expect(ventilerTvaParTaux(lignes, 1.01)).toEqual([{ taux: 5, base: 20.1, tva: 1.01 }])
  })
})
