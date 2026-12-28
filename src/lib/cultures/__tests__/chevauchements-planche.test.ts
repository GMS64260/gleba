import { describe, expect, it } from 'vitest'
import { chevauchementsPlanche, periodeOccupee, type Occupation } from '../chevauchements-planche'

const jour = (j: string) => new Date(`${j}T00:00:00Z`)
const o = (id: string, du: string, au: string | null, longueur: number | null = null): Occupation =>
  ({ id, especeId: id, nom: id, saison: null, du: jour(du), au: au ? jour(au) : null, longueur })
const genantes = (occupations: Occupation[], longueur: number | null = 12.75) =>
  Object.fromEntries([...chevauchementsPlanche(occupations, longueur)].map(([id, v]) => [id, v.map((x) => x.id)]))

describe('cultures qui se disputent une planche', () => {
  it("un ail d'automne gêne le haricot du printemps suivant (QA cmy7tbq7l)", () => {
    expect(genantes([o('ail', '2026-11-09', '2027-09-06', 9.75), o('haricot', '2027-04-26', '2027-07-05', 12.75)])).toEqual({ ail: ['haricot'], haricot: ['ail'] })
  })

  it('tolère un relais de moins de deux semaines, pas davantage', () => {
    expect(genantes([o('fève', '2027-02-22', '2027-05-17'), o('haricot', '2027-05-04', '2027-07-26')])).toEqual({})
    expect(genantes([o('fève', '2027-02-22', '2027-05-17'), o('haricot', '2027-05-03', '2027-07-26')])).toEqual({ fève: ['haricot'], haricot: ['fève'] })
  })

  it('deux cultures qui se partagent la longueur ne se gênent pas, une troisième de trop si', () => {
    const deux = [o('a', '2027-03-01', '2027-07-01', 6), o('b', '2027-03-15', '2027-07-15', 6)]
    expect(genantes(deux)).toEqual({})
    expect(genantes([...deux, o('c', '2027-04-01', '2027-06-30', 6)])).toEqual({ a: ['b', 'c'], b: ['a', 'c'], c: ['a', 'b'] })
    // Sans longueur de planche connue, on ne peut pas dire qu'elles tiennent côte à côte.
    expect(genantes(deux, null)).toEqual({ a: ['b'], b: ['a'] })
  })

  it('une vivace en place occupe sa planche sans fin', () => {
    expect(genantes([o('fraisier', '2024-09-01', null), o('laitue', '2027-04-01', '2027-06-01')])).toEqual({ fraisier: ['laitue'], laitue: ['fraisier'] })
  })

  it('la planche se compte de la plantation à la fin de la récolte', () => {
    expect(periodeOccupee({ dateSemis: jour('2027-06-21'), datePlantation: jour('2027-09-13'), dateRecolte: jour('2027-11-01'), finRecolte: jour('2027-12-20') }))
      .toEqual({ du: jour('2027-09-13'), au: jour('2027-12-20') })
    expect(periodeOccupee({ dateSemis: jour('2027-06-21') })).toBeNull()
    expect(periodeOccupee({ dateRecolte: jour('2027-06-21') })).toBeNull()
  })
})
