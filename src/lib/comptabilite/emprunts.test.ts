import { describe, expect, it } from 'vitest'
import { capitalRestant, empruntSchema, lireEcheancierColle, plusMois, proposerEcheancier, totalEcheance, type DemandeEcheancier } from './emprunts'

const demande: DemandeEcheancier = { capital: 1_000_000, taux: 3, nombre: 60, premiere: '2026-02-28', periodicite: 1, mode: 'constante', assurance: 300 }
const somme = (l: { capital: number }[]) => l.reduce((s, e) => s + e.capital, 0)

describe('échéancier proposé', () => {
  it('rend une échéance constante et tout le capital, au centime', () => {
    const e = proposerEcheancier(demande)
    expect(e[0]).toEqual({ date: '2026-02-28', capital: 15_469, interets: 2_500, assurance: 300 })
    expect(new Set(e.slice(0, -1).map(totalEcheance))).toEqual(new Set([18_269]))
    expect(somme(e)).toBe(1_000_000)
    expect(Math.abs(totalEcheance(e.at(-1)!) - 18_269)).toBeLessThan(60)
  })

  it.each([[7, 0, 'constante'], [84, 1.95, 'constante'], [13, 4.2, 'capital'], [1, 5, 'constante']] as const)('retrouve le capital sur %i échéances à %f %% (%s)', (nombre, taux, mode) => {
    const e = proposerEcheancier({ ...demande, capital: 333_334, nombre, taux, mode })
    expect(somme(e)).toBe(333_334)
    expect(e.every((x) => x.capital >= 0 && x.interets >= 0)).toBe(true)
  })

  it('baisse la somme quand le capital est constant', () => {
    const e = proposerEcheancier({ ...demande, capital: 120_000, nombre: 4, taux: 4, periodicite: 12, mode: 'capital', assurance: 0 })
    expect(e.map((x) => [x.date, x.capital, x.interets])).toEqual([['2026-02-28', 30_000, 4_800], ['2027-02-28', 30_000, 3_600], ['2028-02-28', 30_000, 2_400], ['2029-02-28', 30_000, 1_200]])
  })

  it('garde le dernier jour du mois', () => {
    expect([plusMois('2026-01-31', 1), plusMois('2026-01-31', 2), plusMois('2024-11-30', 3)]).toEqual(['2026-02-28', '2026-03-31', '2025-02-28'])
  })
})

describe('tableau de la banque collé', () => {
  it('lit une date française, des milliers et une assurance absente', () => {
    expect(lireEcheancierColle('Date;Capital;Intérêts;Assurance\n05/02/2026;1 200,50;20,00 €;3\n05/01/2026;200;20')).toEqual({
      erreur: null, echeances: [{ date: '2026-01-05', capital: 20_000, interets: 2_000, assurance: 0 }, { date: '2026-02-05', capital: 120_050, interets: 2_000, assurance: 300 }],
    })
    expect(lireEcheancierColle('2026-01-05\t200\t20\t0').echeances).toHaveLength(1)
  })
  it('nomme la ligne qu’il ne lit pas, sans garder les autres', () => {
    expect(lireEcheancierColle('05/01/2026;200;20\n31/02/2026;200;20')).toMatchObject({ echeances: [], erreur: expect.stringContaining('Ligne 2') })
    expect(lireEcheancierColle('05/01/2026;200;beaucoup').erreur).toContain('Ligne 1')
    expect(lireEcheancierColle('  ').erreur).toContain('Aucune échéance')
  })
})

describe('dette', () => {
  const pret = { capital: 1_000_000, debloqueLe: '2026-01-10', reprise: null }
  it('ne baisse que du capital payé : 200 € sur une échéance de 220 €', () => {
    const payees = [{ capital: 20_000, payeLe: '2026-02-10' }]
    expect(['2026-01-09', '2026-01-10', '2026-02-09', '2026-02-10'].map((j) => capitalRestant(pret, payees, j))).toEqual([0, 1_000_000, 1_000_000, 980_000])
  })
  it('part du capital restant pour un prêt repris', () => {
    expect(capitalRestant({ ...pret, reprise: { au: '2026-12-31', restant: 700_000 } }, [{ capital: 20_000, payeLe: '2027-01-10' }], '2027-01-31')).toBe(680_000)
  })
})

describe('fiche d’un emprunt', () => {
  const fiche = { libelle: 'Prêt tunnel', preteur: null, capital: 400, dateDeblocage: '2026-01-10', tauxAnnuel: 3, reprise: null, immobilisationId: null, ateliers: [{ atelier: 'autre', part: 100 }], notes: null,
    echeances: [{ id: null, date: '2026-02-10', capital: 200, interets: 20, assurance: 0 }, { id: null, date: '2026-03-10', capital: 200, interets: 19.1, assurance: 0 }] }
  const refus = (plus: object) => empruntSchema.safeParse({ ...fiche, ...plus }).error?.issues[0].message
  it('exige des échéances qui rendent tout le capital', () => {
    expect(empruntSchema.safeParse(fiche).success).toBe(true)
    expect(refus({ capital: 500 })).toBe('Le capital des échéances fait 400,00, il doit faire 500,00.')
    expect(refus({ reprise: { au: '2026-02-20', restant: 400 } })).toContain('précède la reprise')
    expect(refus({ dateDeblocage: '2026-02-20' })).toContain('précède le versement')
    expect(refus({ echeances: [] })).toContain('au moins une échéance')
  })
})
