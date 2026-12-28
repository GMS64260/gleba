import { describe, expect, it } from 'vitest'
import { culturesDuJour } from './occupation-du-jour'

const d = (s: string) => new Date(`${s}T00:00:00Z`)
const culture = (id: number, debut: string | null, fin: string | null, plus = {}) => ({ id, datePlantation: debut ? d(debut) : null, dateRecolte: fin ? d(fin) : null, ...plus })
const laitue = culture(1, '2026-03-01', '2026-06-20'), poireau = culture(2, '2026-08-01', '2026-11-30')

describe('cultures concernées par un travail de planche', () => {
  it('un travail de juillet revient à la suivante, pas à celle finie en juin', () => {
    expect(['2026-02-10', '2026-06-20', '2026-07-10', '2026-08-01', '2026-12-05'].map((j) => culturesDuJour([laitue, poireau], d(j)))).toEqual([[1], [1], [2], [2], [2]])
  })
  it('deux cultures en place ensemble le partagent ; une vivace reste en place', () => {
    const fraisier = culture(3, '2023-09-01', '2024-06-30', { espece: { vivace: true } })
    expect(culturesDuJour([laitue, poireau, fraisier], d('2026-04-01'))).toEqual([1, 3])
    expect(culturesDuJour([laitue, poireau, fraisier], d('2026-07-10'))).toEqual([3])
    expect(culturesDuJour([poireau, { ...fraisier, terminee: 'x' }], d('2026-07-10'))).toEqual([2])
  })
  it('sans date de mise en place, aucune n’est désignée ; sans fin connue, elle est encore là', () => {
    expect(culturesDuJour([culture(4, null, '2026-06-01')], d('2026-05-01'))).toEqual([])
    expect(culturesDuJour([culture(5, '2026-03-01', null)], d('2026-10-01'))).toEqual([5])
  })
})
