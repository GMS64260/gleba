import { describe, expect, it } from 'vitest'
import { bloquerSchema, hrefLot, leverSchema, lireRefLot, messageBlocage, refusVenteBloquee, repereBlocage } from './blocage'

describe('désigner un lot', () => {
  it('n’accepte qu’un type connu et un identifiant lisible', () => {
    expect(lireRefLot('fruit', '12')).toEqual({ type: 'fruit', id: '12' })
    expect(lireRefLot('lait', 'cmexemple0001traite0fictif')).toEqual({ type: 'lait', id: 'cmexemple0001traite0fictif' })
    for (const [type, id] of [['fruit', '0'], ['fruit', '99999999999'], ['fruit', '1 or 1=1'], ['lait', '12'], ['fromage', '../x'], ['client', '1'], [null, '1'], ['fruit', null]]) expect(lireRefLot(type, id)).toBeNull()
    expect(hrefLot({ type: 'fruit', id: '12' })).toBe('/tracabilite/lot?type=fruit&id=12')
  })
})

describe('bloquer et lever', () => {
  const demande = { type: 'fruit', id: '12', date: '2026-12-28', motif: 'Doute sur un traitement' }
  it('demande une date réelle et un motif, et retient les produits issus du lot par défaut', () => {
    expect(bloquerSchema.parse(demande).avecDerives).toBe(true)
    expect(bloquerSchema.safeParse({ ...demande, motif: '  ' }).error?.issues[0].message).toBe('Indiquez ce qui rend ce lot suspect.')
    expect(bloquerSchema.safeParse({ ...demande, date: '2026-02-31' }).success).toBe(false)
    expect(leverSchema.safeParse({ date: '2026-12-28' }).error?.issues[0].message).toBe('Indiquez pourquoi le lot peut repartir.')
  })
  it('dit depuis quand, pourquoi, et ce qui reste possible', () => {
    expect(messageBlocage({ date: '2026-12-28', motif: 'Doute sur un traitement.' })).toBe('Lot bloqué depuis le 28/12/2026 : Doute sur un traitement. Il ne peut sortir que pour une perte ou une destruction, tant que le blocage n’est pas levé. Une sortie faite avant ce jour se note à sa date.')
  })
  it('laisse noter la vente faite avant, refuse le jour même et après', () => {
    const b = { date: '2026-12-28', motif: 'Doute sur un traitement.' }
    expect(refusVenteBloquee(b, '2026-12-27')).toBeNull()
    expect([refusVenteBloquee(b, '2026-12-28'), refusVenteBloquee(b, '2026-12-29')]).toEqual([messageBlocage(b), messageBlocage(b)])
    expect(refusVenteBloquee(null, '2026-12-29')).toBeNull()
    expect(repereBlocage(b)).toBe('Lot bloqué depuis le 28/12/2026 : Doute sur un traitement')
  })
})
