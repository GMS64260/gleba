/**
 * Ventilation des revenus par module — ticket cmvflua2x (QA 2026-10-19).
 *
 * Invariant tenu : la somme des modules est le total des revenus (ventes +
 * factures − avoirs), au centime, quelle que soit l'origine des lignes. Le
 * Compte de résultat affichait un écart parce que les modules relisaient les
 * tables métier brutes : une facture saisie sans vente métier n'entrait dans
 * aucun module, un avoir non plus.
 */

import { describe, expect, it } from 'vitest'
import { MODULES_COMPTA } from '../modules'
import {
  moduleDesVentesPortees,
  moduleDeVente,
  partsFacture,
  ventilerRevenus,
  ventilerRevenusParDevise,
  type FactureAVentiler,
  type VenteAVentiler,
} from '../ventilation-revenus'

const somme = (r: Record<string, number>) => Math.round(Object.values(r).reduce((s, v) => s + v, 0) * 100) / 100

describe('moduleDeVente', () => {
  it('suit le module métier de la vente (miroirs et saisies)', () => {
    expect(moduleDeVente({ module: 'elevage', categorie: 'oeufs' })).toBe('elevage')
    expect(moduleDeVente({ module: 'verger', categorie: 'fruits' })).toBe('verger')
    expect(moduleDeVente({ module: 'potager', categorie: 'legumes' })).toBe('potager')
  })

  it('range les légumes sans module métier au maraîchage, le reste en « Autre »', () => {
    expect(moduleDeVente({ module: 'boutique', categorie: 'legumes' })).toBe('potager')
    expect(moduleDeVente({ module: null, categorie: 'legumes' })).toBe('potager')
    expect(moduleDeVente({ module: 'general', categorie: 'service' })).toBe('autre')
    expect(moduleDeVente({ module: null, categorie: null })).toBe('autre')
  })
})

describe('moduleDesVentesPortees', () => {
  it('donne le module de la vente métier portée par la facture', () => {
    expect(moduleDesVentesPortees({ ventesProduits: 1 })).toBe('elevage')
    expect(moduleDesVentesPortees({ abattages: 2 })).toBe('elevage')
    expect(moduleDesVentesPortees({ recoltesArbres: 1 })).toBe('verger')
    expect(moduleDesVentesPortees({ productionsBois: 1 })).toBe('verger')
    expect(moduleDesVentesPortees({ recoltes: 1 })).toBe('potager')
    expect(moduleDesVentesPortees({ commandesBoutique: 1 })).toBe('autre')
  })

  it("rend null pour une facture saisie sans vente métier", () => {
    expect(moduleDesVentesPortees({})).toBeNull()
    expect(moduleDesVentesPortees({ ventesProduits: 0, recoltes: 0 })).toBeNull()
  })
})

describe('partsFacture (FB-T6US3I)', () => {
  const ligne = (atelier: 'potager' | 'verger' | 'elevage' | 'autre', montantTTC: number, tauxTVA = 5.5) => ({ atelier, montantTTC, tauxTVA })
  const lignes = [ligne('verger', 21.1), ligne('potager', 10.55)]

  it('partage la pièce ligne par ligne, sans perdre un centime de son total', () => {
    expect(partsFacture({ type: 'facture', totalTTC: 31.65, lignes: [] }, lignes)).toEqual([{ module: 'potager', montant: 10.55 }, { module: 'verger', montant: 21.1 }])
    // Pied de pièce arrondi un centime plus haut que ses lignes : la plus grosse part le prend.
    expect(partsFacture({ type: 'facture', totalTTC: 31.66, lignes: [] }, lignes)).toEqual([{ module: 'potager', montant: 10.55 }, { module: 'verger', montant: 21.11 }])
  })

  it('un avoir rend sa part à chaque atelier, au même taux que la facture corrigée', () => {
    const origine = [...lignes, ligne('autre', 12, 20)]
    const avoir = (montantTTC: number, tauxTVA: number) => partsFacture({ type: 'avoir', totalTTC: montantTTC, lignes: [{ tauxTVA, montantTTC }] }, origine)
    expect(avoir(12, 20)).toEqual([{ module: 'autre', montant: -12 }])
    expect(avoir(10, 5.5)).toEqual([{ module: 'potager', montant: -3.33 }, { module: 'verger', montant: -6.67 }])
  })

  it('ne partage pas une pièce d’un seul atelier, ni une pièce offerte', () => {
    expect(partsFacture({ type: 'facture', totalTTC: 21.1, lignes: [] }, [ligne('verger', 21.1)])).toEqual([])
    expect(partsFacture({ type: 'facture', totalTTC: 0, lignes: [] }, [ligne('verger', 0), ligne('potager', 0)])).toEqual([])
  })
})

describe('ventilerRevenus', () => {
  const ventes: VenteAVentiler[] = [
    { montant: 300, module: 'potager', categorie: 'legumes' },
    { montant: 120.5, module: 'elevage', categorie: 'oeufs' },
    { montant: 80, module: 'boutique', categorie: 'legumes' },
    { montant: 45.25, module: 'autre', categorie: 'service' },
  ]

  it('la somme des modules est le total des revenus, facture sans vente et avoirs compris', () => {
    const factures: FactureAVentiler[] = [
      { type: 'facture', totalTTC: 211.1, moduleSource: 'elevage' },
      // Facture saisie dans Factures, sans vente métier : elle n'était
      // comptée que dans le total, d'où l'écart du Compte de résultat.
      { type: 'facture', totalTTC: 165.5, moduleSource: null },
      // Avoir sur la facture d'élevage : déduit de l'élevage.
      { type: 'avoir', totalTTC: 37.4, moduleSource: 'elevage' },
    ]
    const v = ventilerRevenus(ventes, factures)

    const attendu = 300 + 120.5 + 80 + 45.25 + 211.1 + 165.5 - 37.4
    expect(v.total).toBe(Math.round(attendu * 100) / 100)
    expect(somme(v.parModule)).toBe(v.total)
    expect(somme(v.composition as unknown as Record<string, number>)).toBe(v.total)

    expect(v.parModule).toEqual({ potager: 380, verger: 0, elevage: 294.2, autre: 210.75 })
    expect(v.composition).toEqual({ ventes: 545.75, facturesRattachees: 211.1, facturesSansVente: 165.5, avoirs: -37.4 })
  })

  it('un avoir sur une facture sans vente se déduit de « Autre »', () => {
    const v = ventilerRevenus([], [
      { type: 'facture', totalTTC: 100, moduleSource: null },
      { type: 'avoir', totalTTC: 30, moduleSource: null },
    ])
    expect(v.parModule.autre).toBe(70)
    expect(v.total).toBe(70)
  })

  it('reporte le reste d’arrondi : les cellules affichées somment au total, même avec des montants au millième', () => {
    // Miroirs quantité × prix : des montants au millième existent en base.
    const v = ventilerRevenus(
      [
        { montant: 8.3325, module: 'potager', categorie: 'legumes' },
        { montant: 4.4425, module: 'verger', categorie: 'fruits' },
        { montant: 1.0025, module: 'elevage', categorie: 'oeufs' },
      ],
      [],
    )
    expect(v.total).toBe(13.78)
    expect(somme(v.parModule)).toBe(13.78)
    for (const m of MODULES_COMPTA) {
      expect(Math.round(v.parModule[m] * 100) / 100).toBe(v.parModule[m])
    }
  })

  it('ne produit aucun NaN sur un montant absent', () => {
    const v = ventilerRevenus([{ montant: Number.NaN, module: 'potager' }], [{ type: 'facture', totalTTC: Number.NaN, moduleSource: null }])
    expect(v.total).toBe(0)
    expect(somme(v.parModule)).toBe(0)
  })
})

describe('ventilerRevenusParDevise', () => {
  type V = VenteAVentiler & { monnaie: 'EUR' | 'XPF' | null }
  type F = FactureAVentiler & { monnaie: 'EUR' | 'XPF' | null }
  const parDevise = (ventes: V[], factures: F[], vide: 'EUR' | 'XPF' | null = 'XPF') =>
    ventilerRevenusParDevise(ventes, factures, v => v.monnaie, f => f.monnaie, vide)

  it('facture EUR puis avoir EUR sur ferme XPF : un seul total EUR', () => {
    const r = parDevise([], [
      { type: 'facture', totalTTC: 105.5, moduleSource: null, monnaie: 'EUR' },
      { type: 'avoir', totalTTC: 52.75, moduleSource: null, monnaie: 'EUR' },
    ])
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ monnaie: 'EUR', count: 2, total: 52.75 })
    expect(r[0].parModule.autre).toBe(52.75)
  })

  it('ne somme jamais deux devises ; ordre EUR, XPF, inconnue ; Σ parModule = total par devise', () => {
    const r = parDevise(
      [{ montant: 5000, module: 'elevage', monnaie: 'XPF' }, { montant: 10.1, module: 'verger', monnaie: 'EUR' }],
      [{ type: 'facture', totalTTC: 30, moduleSource: 'elevage', monnaie: null }, { type: 'facture', totalTTC: 0.2, moduleSource: 'potager', monnaie: 'EUR' }],
    )
    expect(r.map(g => [g.monnaie, g.total])).toEqual([['EUR', 10.3], ['XPF', 5000], [null, 30]])
    for (const g of r) expect(somme(g.parModule)).toBe(g.total)
  })

  it('sans écriture : un seul groupe à zéro dans la devise courante', () => {
    expect(parDevise([], [])).toEqual([expect.objectContaining({ monnaie: 'XPF', count: 0, total: 0 })])
  })
})
