import { describe, expect, it } from 'vitest'
import { repartirAvoirSurOrigine } from '../repartition-avoir'

// Revue du 2026-12-19 : part d'un avoir saisi par taux sur les lignes de sa
// facture d'origine (revenus par culture).
describe('répartition d’un avoir sur sa facture d’origine', () => {
  const origine = [{ tauxTVA: 5.5, montantTTC: 12.66 }, { tauxTVA: 5.5, montantTTC: 8.44 }, { tauxTVA: 20, montantTTC: 2.4 }]

  it('un avoir total retrouve chaque ligne', () => {
    expect(repartirAvoirSurOrigine({ totalTTC: 21.1, lignes: [{ tauxTVA: 5.5, montantTTC: 12.66 }, { tauxTVA: 5.5, montantTTC: 8.44 }] }, origine)).toEqual([12.66, 8.44, 0])
  })
  it('un avoir partiel se répartit au prorata du TTC des lignes du même taux', () => {
    expect(repartirAvoirSurOrigine({ totalTTC: 11.75, lignes: [{ tauxTVA: 5.5, montantTTC: 10.55 }, { tauxTVA: 20, montantTTC: 1.2 }] }, origine)).toEqual([6.33, 4.22, 1.2])
  })
  it('taux absent, montant supérieur au taux ou avoir sans ligne : toute la facture', () => {
    expect(repartirAvoirSurOrigine({ totalTTC: 10, lignes: [{ tauxTVA: 20, montantTTC: 10 }] }, [{ tauxTVA: 5.5, montantTTC: 12 }, { tauxTVA: 5.5, montantTTC: 8 }])).toEqual([6, 4])
    expect(repartirAvoirSurOrigine({ totalTTC: 20, lignes: [{ tauxTVA: 5.5, montantTTC: 20 }] }, [{ tauxTVA: 5.5, montantTTC: 10 }, { tauxTVA: 20, montantTTC: 10 }])).toEqual([10, 10])
    expect(repartirAvoirSurOrigine({ totalTTC: 10, lignes: [] }, [{ tauxTVA: 5.5, montantTTC: 12 }, { tauxTVA: 20, montantTTC: 8 }])).toEqual([6, 4])
  })
  it('une origine sans montant ne reçoit rien ; un taux lu au millième près', () => {
    expect(repartirAvoirSurOrigine({ totalTTC: 5, lignes: [{ tauxTVA: 5.5, montantTTC: 5 }] }, [{ tauxTVA: 5.5, montantTTC: 0 }, { tauxTVA: 5.5, montantTTC: 0 }])).toEqual([0, 0])
    expect(repartirAvoirSurOrigine({ totalTTC: 5, lignes: [{ tauxTVA: 5.500000001, montantTTC: 5 }] }, [{ tauxTVA: 5.5, montantTTC: 10 }, { tauxTVA: 20, montantTTC: 10 }])).toEqual([5, 0])
  })
  it('dix centimes sur vingt lignes : dix parts d’un centime, aucune de signe opposé (FB-VSHR71)', () => {
    const vingt = Array.from({ length: 20 }, () => ({ tauxTVA: 5.5, montantTTC: 2.11 }))
    const avoir = (ttc: number) => repartirAvoirSurOrigine({ totalTTC: ttc, lignes: [{ tauxTVA: 5.5, montantTTC: ttc }] }, vingt)
    expect(avoir(0.1)).toEqual([...Array(10).fill(0.01), ...Array(10).fill(0)])
    expect(avoir(42.2)).toEqual(Array(20).fill(2.11))
  })
})
