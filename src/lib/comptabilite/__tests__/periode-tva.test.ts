import { describe, expect, it } from 'vitest'
import { bornesPeriodeTva } from '../periode-tva'

/** Bornes attendues à l'heure de Paris, écrites en temps universel. */
const bornes = (annee: number, trimestre: number | null) => {
  const { debut, fin } = bornesPeriodeTva(annee, trimestre)
  return [debut.toISOString(), fin.toISOString()]
}

describe('bornes d’une période de TVA (FB-ZBE3R7)', () => {
  it('va du premier au dernier instant du trimestre, heure d’été comprise', () => {
    expect(bornes(2026, 1)).toEqual(['2025-12-31T23:00:00.000Z', '2026-03-31T21:59:59.999Z'])
    expect(bornes(2026, 2)).toEqual(['2026-03-31T22:00:00.000Z', '2026-06-30T21:59:59.999Z'])
    expect(bornes(2026, 3)).toEqual(['2026-06-30T22:00:00.000Z', '2026-09-30T21:59:59.999Z'])
    expect(bornes(2026, 4)).toEqual(['2026-09-30T22:00:00.000Z', '2026-12-31T22:59:59.999Z'])
  })

  it('couvre l’année sans trou ni recouvrement', () => {
    expect(bornes(2026, null)).toEqual([bornes(2026, 1)[0], bornes(2026, 4)[1]])
    const trimestres = [2027, 2028].flatMap((annee) => [1, 2, 3, 4].map((t) => bornesPeriodeTva(annee, t)))
    for (let i = 1; i < trimestres.length; i++) expect(trimestres[i].debut.getTime() - trimestres[i - 1].fin.getTime()).toBe(1)
  })
})
