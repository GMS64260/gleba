import { describe, expect, it } from 'vitest'
import { anneeSuivante, gesteEcheanceSchema, prochaineEcheance } from './echeances-administratives'

describe('échéance administrative', () => {
  it('propose le même jour un an après, le 28 pour un 29 février', () => {
    expect(['2027-05-15', '2026-12-31', '2028-02-29', '2027-02-28'].map((j) => anneeSuivante(j))).toEqual(['2028-05-15', '2027-12-31', '2029-02-28', '2028-02-28'])
  })
  it('close avec des années de retard, propose une date à venir', () => {
    expect(['2027-05-15', '2026-12-31', '2024-03-01', '2024-02-29', '2026-12-28'].map((j) => prochaineEcheance(j, '2026-12-28'))).toEqual(['2028-05-15', '2027-12-31', '2027-03-01', '2027-02-28', '2027-12-28'])
  })
  it('une pièce reçue après coup se joint sans motif, mais pas sans fichier', () => {
    const lire = (plus: object) => gesteEcheanceSchema.safeParse({ geste: 'piece', date: '2026-12-20', ...plus })
    expect(lire({}).error?.issues[0].message).toBe('Choisissez le justificatif.')
    expect(lire({ fichierUrl: 'https://example.com/piece.pdf' }).success).toBe(false)
  })
  it('exige un motif pour reporter, annuler ou rouvrir, pas pour dire que c’est fait', () => {
    const lire = (geste: string, plus: object = {}) => gesteEcheanceSchema.safeParse({ geste, date: '2026-12-20', nouvelleDate: '2027-01-10', ...plus })
    expect(lire('faite').success).toBe(true)
    for (const geste of ['reportee', 'annulee', 'rouverte']) {
      expect(lire(geste, { motif: '  ' }).error?.issues[0]).toMatchObject({ path: ['motif'], message: expect.stringContaining('Indiquez pourquoi') })
      expect(lire(geste, { motif: 'Dossier incomplet' }).success).toBe(true)
    }
    expect(lire('faite', { date: '2026-02-30' }).success).toBe(false)
    expect(lire('faite', { fichierUrl: 'https://example.com/piece.pdf' }).success).toBe(false)
  })
})
