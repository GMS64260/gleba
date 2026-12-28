import { describe, expect, it } from 'vitest'
import { lireHistoriqueOption, noterChangementOption, optionDebitsAu } from './option-debits'

const maintenant = new Date('2026-12-28T09:00:00Z')

describe('option pour la TVA d’après les débits, datée (revue du 2026-12-28)', () => {
  it('sans changement noté, vaut depuis l’origine ce que dit la fiche', () => {
    expect(optionDebitsAu([], '2020-01-01', true)).toBe(true)
    expect(optionDebitsAu([], '2020-01-01', null)).toBe(false)
  })
  it('garde l’ancienne règle avant le changement', () => {
    const h = noterChangementOption([], true, '2026-06-01', maintenant)
    expect([optionDebitsAu(h, '2026-05-31', true), optionDebitsAu(h, '2026-06-01', true)]).toEqual([false, true])
    const arretee = noterChangementOption(h, false, undefined, maintenant)
    expect(['2026-05-31', '2026-12-27', '2026-12-28'].map((j) => optionDebitsAu(arretee, j, false))).toEqual([false, true, false])
  })
  it('deux changements le même jour s’annulent', () => {
    const h = noterChangementOption([], true, '2026-12-28', maintenant)
    expect(noterChangementOption(h, false, '2026-12-28', maintenant)).toEqual([])
  })
  it('refuse une date à venir, illisible, ou d’avant le dernier changement', () => {
    const h = [{ du: '2026-06-01', option: true }]
    expect(() => noterChangementOption(h, false, '2026-12-29', maintenant)).toThrow(/futur/)
    expect(() => noterChangementOption(h, false, '2026-02-30', maintenant)).toThrow(/invalide/)
    expect(() => noterChangementOption(h, false, '2026-05-31', maintenant)).toThrow(/01\/06\/2026/)
  })
  it('ignore un historique abîmé au lieu de s’arrêter', () => {
    expect(lireHistoriqueOption('x')).toEqual([])
    expect(lireHistoriqueOption([null, { du: 'hier', option: true }, { du: '2026-06-01', option: 'oui' }, { du: '2026-07-01', option: true, autre: 1 }])).toEqual([{ du: '2026-07-01', option: true }])
  })
})
