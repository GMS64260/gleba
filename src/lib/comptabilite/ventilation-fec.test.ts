import { describe, expect, it } from 'vitest'
import { genererFec, ventilationEcritureFec, ventilationSourceBruteFec } from './fec'
import { categorieFecMiroirVente } from './categorie-fec'

describe('ventilation d’une écriture simple, comme le FEC l’écrit', () => {
  it('ventile une source réinjectée au centime', () => {
    expect(ventilationSourceBruteFec(1, 5.5)).toEqual({ ht: 0.95, tva: 0.05 })
    expect(ventilationSourceBruteFec(105.5, 5.5)).toEqual({ ht: 100, tva: 5.5 })
  })
  it('reporte l’écart d’arrondi sur la TVA, vente comme dépense', () => {
    expect(ventilationEcritureFec({ montant: 10, ht: 8.333333, tva: 1.666667 }, 'depense')).toEqual({ htCentimes: 833, tvaCentimes: 167 })
    expect(ventilationEcritureFec({ montant: 1, ht: 0.8333, tva: 0.1667 }, 'vente')).toEqual({ htCentimes: 83, tvaCentimes: 17 })
  })
  it('garde le signe d’une vente négative et l’absence de TVA', () => {
    expect(ventilationEcritureFec({ montant: -12, ht: -10, tva: -2 }, 'vente')).toEqual({ htCentimes: -1000, tvaCentimes: -200 })
    expect(ventilationEcritureFec({ montant: 20, ht: 20, tva: 0 }, 'vente')).toEqual({ htCentimes: 2000, tvaCentimes: 0 })
  })
})

describe('FEC : régime de TVA à la date de l’écriture', () => {
  const vente = (id: number, date: string) => ({ id, date: new Date(date), categorie: 'lait', description: 'Paie du lait', clientNom: null, montant: 527.5, montantHT: 500, montantTVA: 27.5, tauxTVA: 5.5, paye: true, modeReglement: 'Virement', numeroPiece: null })
  const depense = (id: number, date: string) => ({ id, date: new Date(date), categorie: 'autre', description: 'Achat', fournisseurNom: null, montant: 120, montantHT: 100, montantTVA: 20, tauxTVA: 20, paye: true, modeReglement: 'Virement', numeroPiece: null })
  const total = (lignes: ReturnType<typeof genererFec>, prefixe: string, colonne: 'Debit' | 'Credit') =>
    Math.round(lignes.filter((l) => l.CompteNum.startsWith(prefixe)).reduce((n, l) => n + parseFloat(l[colonne].replace(',', '.')), 0) * 100) / 100

  it('une paie de janvier au réel garde sa TVA après un passage en franchise en juillet, et inversement', () => {
    const sansTvaAu = (d: Date) => d >= new Date('2026-07-01T00:00:00+02:00')
    const lignes = genererFec({ ventes: [vente(1, '2026-01-15T10:00:00Z'), vente(2, '2026-09-15T10:00:00Z')] as never, depenses: [depense(1, '2026-03-10T10:00:00Z'), depense(2, '2026-09-10T10:00:00Z')] as never, factures: [], sansTva: true, sansTvaAu, exercice: 2026 })
    // Janvier : 500 de produit et 27,50 de TVA. Septembre, en franchise : 527,50 de produit, pas de TVA.
    expect(total(lignes, '4457', 'Credit')).toBe(27.5)
    expect(total(lignes, '70', 'Credit')).toBe(1027.5)
    // Dépense de mars déductible, celle de septembre toutes taxes en charge.
    expect(total(lignes, '4456', 'Debit')).toBe(20)
  })
  it('sans fonction de date, `sansTva` vaut pour tout l’exercice', () => {
    const lignes = genererFec({ ventes: [vente(1, '2026-01-15T10:00:00Z')] as never, depenses: [], factures: [], sansTva: true, exercice: 2026 })
    expect(total(lignes, '4457', 'Credit')).toBe(0)
    expect(total(lignes, '70', 'Credit')).toBe(527.5)
  })
})

// Revue du 2026-12-19 : 100 L à 500 €/1 000 L et 60 € de pénalité, soit −10 € hors taxe.
describe('FEC : paie du lait négative', () => {
  const paie = (montant: number, montantHT: number, montantTVA: number, modeReglement: string | null) => ({
    id: 1, date: new Date('2026-01-01T10:00:00Z'), categorie: categorieFecMiroirVente('paie_lait', 'lait'), description: 'Paie du lait 01/2026', clientNom: null, montant, montantHT, montantTVA,
    tauxTVA: montantTVA ? 5.5 : 0, paye: true, modeReglement, numeroPiece: null,
  })
  const ecrire = (...v: Parameters<typeof paie>) => genererFec({ ventes: [paie(...v)], depenses: [], factures: [], exercice: 2026 })
    .map((l) => [l.CompteNum, l.Debit, l.Credit])
  it('débite les ventes de lait et la TVA collectée, sans aucun montant négatif', () => {
    expect(ecrire(-10.55, -10, -0.55, 'Virement')).toEqual([['512100', '0,00', '10,55'], ['701500', '10,00', '0,00'], ['445700', '0,55', '0,00']])
    expect(ecrire(-10, -10, 0, null)).toEqual([['411000', '0,00', '10,00'], ['701500', '10,00', '0,00']])
  })
})
