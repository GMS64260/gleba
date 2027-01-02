import { describe, expect, it } from 'vitest'
import { versementQuiSolde } from '../versement-qui-solde'

const v = (jour: string, montantCentimes: number, modeReglement = 'Virement') => ({ date: new Date(jour), montantCentimes: BigInt(montantCentimes), modeReglement })
const jour = (versements: ReturnType<typeof v>[], du: number) => versementQuiSolde(versements, du)?.date.toISOString().slice(0, 10) ?? null

describe('versement qui solde une pièce (FB-D8GC95)', () => {
  it('le jour est celui où le cumul atteint le montant dû, quel que soit l’ordre de saisie', () => {
    const saisies = [v('2026-06-20', 1476), v('2026-06-01', 1476, 'Espèces')]
    expect([jour(saisies, 2952), jour([...saisies].reverse(), 2952)]).toEqual(['2026-06-20', '2026-06-20'])
    expect(versementQuiSolde(saisies, 2952)?.modeReglement).toBe('Virement')
    // Un avoir baisse le montant dû : le premier versement suffisait.
    expect(jour(saisies, 1476)).toBe('2026-06-01')
  })
  it('rien n’est soldé tant qu’il manque un centime, ni sans versement', () => {
    expect([jour([v('2026-06-01', 2951)], 2952), jour([], 2952), jour([], 0)]).toEqual([null, null, null])
  })
  it('rendre un trop-perçu ne change pas le jour ; rouvrir la créance le reporte au versement qui la referme', () => {
    expect(jour([v('2026-06-01', 2952), v('2026-06-10', -1476)], 1476)).toBe('2026-06-01')
    expect(jour([v('2026-06-01', 2952), v('2026-06-10', -1476)], 2952)).toBeNull()
    expect(jour([v('2026-06-01', 2952), v('2026-06-10', -1476), v('2026-06-20', 1476)], 2952)).toBe('2026-06-20')
  })
  // Fiche du 2026-12-31 : 7,20 € payés en deux fois (3,17 € puis 4,03 €), puis crédités et remboursés en entier.
  it('ramenée à zéro par ses avoirs, la pièce garde le jour où elle avait été payée en entier, pas celui de son premier acompte', () => {
    const payee = [v('2026-12-31', 317), v('2027-01-01', 403, 'Espèces')]
    const remboursee = [...payee, v('2027-01-01', -360, 'Espèces'), v('2027-01-01', -360)]
    expect(versementQuiSolde(remboursee, 0, 720)).toMatchObject({ modeReglement: 'Espèces', montantCentimes: BigInt(403) })
    expect(jour(payee, 720)).toBe('2027-01-01')
    // Jamais payée en entier avant son avoir : le jour de la dernière somme reçue ; sans versement, rien.
    expect(versementQuiSolde([v('2026-12-31', 317), v('2027-01-05', -317)], 0, 720)?.date.toISOString().slice(0, 10)).toBe('2026-12-31')
    expect([versementQuiSolde([], 0, 720), versementQuiSolde([], 0)]).toEqual([null, null])
  })
  // Contre-relecture du 2027-01-01 : payée le 1er, remboursée le 5, repayée le 20, puis créditée en entier.
  it('ramenée à zéro après un remboursement suivi d’un nouveau paiement, la pièce garde le jour du paiement qui l’avait refermée', () => {
    const versements = [v('2026-06-01', 720), v('2026-06-05', -720), v('2026-06-20', 720, 'Chèque'), v('2026-07-02', -720)]
    expect(versementQuiSolde(versements, 0, 720)).toMatchObject({ modeReglement: 'Chèque' })
    expect(versementQuiSolde(versements, 0, 720)?.date.toISOString().slice(0, 10)).toBe('2026-06-20')
  })
  it('deux versements du même jour : celui saisi en dernier solde', () => {
    expect(versementQuiSolde([v('2026-06-01', 1476, 'Espèces'), v('2026-06-01', 1476, 'CB')], 2952)?.modeReglement).toBe('CB')
  })
})
