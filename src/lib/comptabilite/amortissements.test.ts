import { describe, expect, it } from 'vitest'
import { amortiAu, amortiTheorique, dotation, finAmortissement, immobilisationSchema, jours360, plafonnerSurAchat, planAmortissement, presentAu, resultatSortie, type BienDurable } from './amortissements'

const bien = (plus: Partial<BienDurable> = {}): BienDurable => ({ base: 600_000, miseEnService: '2026-01-01', dureeMois: 60, reprise: null, cedeLe: null, ...plus })

describe('amortissement linéaire', () => {
  it('répartit 6 000 € sur cinq années pleines : 1 200 € par an, 4 800 € après la première', () => {
    expect(planAmortissement(bien())).toEqual([
      { annee: 2026, dotation: 120_000, amorti: 120_000, net: 480_000 },
      { annee: 2027, dotation: 120_000, amorti: 240_000, net: 360_000 },
      { annee: 2028, dotation: 120_000, amorti: 360_000, net: 240_000 },
      { annee: 2029, dotation: 120_000, amorti: 480_000, net: 120_000 },
      { annee: 2030, dotation: 120_000, amorti: 600_000, net: 0 },
    ])
  })

  it('compte la première année au prorata, et le reste la dernière', () => {
    const plan = planAmortissement(bien({ miseEnService: '2026-07-01' }))
    expect(plan.map((a) => a.dotation)).toEqual([60_000, 120_000, 120_000, 120_000, 120_000, 60_000])
    expect(finAmortissement({ miseEnService: '2026-07-01', dureeMois: 60 })).toBe('2031-06-30')
  })

  it.each([[100_001, '2026-03-17', 36], [333_333, '2024-02-29', 84], [99, '2026-12-31', 7], [1_234_567, '2025-08-31', 60]])('retrouve la base au centime (%i, %s, %i mois)', (base, miseEnService, dureeMois) => {
    const plan = planAmortissement(bien({ base, miseEnService, dureeMois }))
    expect(plan.reduce((s, a) => s + a.dotation, 0)).toBe(base)
    expect(plan.at(-1)!.net).toBe(0)
    expect(plan.every((a) => a.dotation >= 0)).toBe(true)
  })

  it('compte des mois de 30 jours', () => {
    expect([jours360('2026-01-01', '2026-12-31'), jours360('2026-02-01', '2026-02-28'), jours360('2024-02-01', '2024-02-29'), jours360('2026-01-31', '2026-01-31'), jours360('2026-02-02', '2026-02-01')]).toEqual([360, 30, 30, 1, 0])
  })

  it('reprend un bien antérieur : le reste se répartit sur les années qui restent', () => {
    const repris = bien({ miseEnService: '2024-01-01', reprise: { au: '2025-12-31', amorti: 300_000 } })
    expect(planAmortissement(repris).map((a) => [a.annee, a.dotation, a.net])).toEqual([[2026, 100_000, 200_000], [2027, 100_000, 100_000], [2028, 100_000, 0]])
    // Les années d'avant sont dans les comptes d'alors, pas dans ceux de Gleba.
    expect([dotation(repris, 2025), amortiAu(repris, '2025-12-31'), amortiTheorique(repris, '2025-12-31')]).toEqual([0, 300_000, 240_000])
  })

  it('arrête la dotation au jour de la sortie, et compare le prix à ce qu’il valait encore', () => {
    const vendu = bien({ cedeLe: '2027-06-30' })
    expect(planAmortissement(vendu).map((a) => a.dotation)).toEqual([120_000, 60_000])
    expect(resultatSortie(vendu, 500_000)).toEqual({ net: 420_000, ecart: 80_000 })
    expect([dotation(vendu, 2028), presentAu({ ...vendu, acquisLe: '2026-01-01' }, '2027-06-29'), presentAu({ ...vendu, acquisLe: '2026-01-01' }, '2027-06-30')]).toEqual([0, true, false])
  })

  it('n’amortit pas un terrain, ni un bien avant sa mise en service', () => {
    expect([planAmortissement(bien({ dureeMois: null })), amortiAu(bien({ dureeMois: null }), '2030-01-01'), amortiAu(bien(), '2025-12-31')]).toEqual([[], 0, 0])
  })

  it('ne compte que jusqu’à la date des comptes en cours', () => {
    expect(dotation(bien(), 2026, '2026-06-30')).toBe(60_000)
  })
})

describe('biens d’un même achat', () => {
  const b = (base: number, depenseId: number | null = 1) => ({ base, depenseId })
  it('garde les montants tant que l’achat les couvre, et les biens sans achat toujours', () => {
    expect(plafonnerSurAchat([b(300), b(200), b(900, null), b(50, 2)], new Map([[1, 500]])).map((x) => x.base)).toEqual([300, 200, 900, 50])
  })
  it('partage au centime ce que vaut encore l’achat quand sa TVA devient récupérable', () => {
    const plafonnes = plafonnerSurAchat([b(100_000), b(100_000), b(100_000), b(70_000, 2)], new Map([[1, 250_000], [2, 70_000]])).map((x) => x.base)
    expect(plafonnes.slice(0, 3).reduce((s, n) => s + n, 0)).toBe(250_000)
    expect(plafonnes).toEqual([83_333, 83_334, 83_333, 70_000])
    expect(plafonnerSurAchat([b(100)], new Map([[1, 0]]))[0].base).toBe(0)
  })
})

describe('fiche d’un bien', () => {
  const fiche = { libelle: 'Chambre froide', nature: 'materiel', depenseId: null, montant: 6000, dateAcquisition: '2026-01-01', miseEnService: '2026-01-01', dureeMois: 60, reprise: null, ateliers: [{ atelier: 'potager', part: 100 }], notes: null }
  const refus = (plus: object) => immobilisationSchema.safeParse({ ...fiche, ...plus }).error?.issues[0].message
  it('refuse une fiche incohérente', () => {
    expect(immobilisationSchema.safeParse(fiche).success).toBe(true)
    expect(refus({ miseEnService: '2025-12-31' })).toContain('précéder l’achat')
    expect(refus({ dureeMois: null })).toContain('combien de mois')
    expect(refus({ nature: 'terrain' })).toContain('ne s’amortit pas')
    expect(refus({ reprise: { au: '2026-06-30', amorti: 7000 } })).toContain('dépasse le prix')
    expect(refus({ reprise: { au: '2031-06-30', amorti: 3000 } })).toContain('la durée est écoulée')
    expect(refus({ ateliers: [{ atelier: 'potager', part: 60 }] })).toContain('100 %')
    expect(refus({ dateAcquisition: '2026-02-30' })).toBe('Date invalide.')
  })
})
