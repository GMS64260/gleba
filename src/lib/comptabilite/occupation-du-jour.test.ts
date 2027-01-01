import { describe, expect, it } from 'vitest'
import { culturesDuJour, culturesDuTravail, plantesRestees } from './occupation-du-jour'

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

// Fiche du 2027-01-01 et sa contre-relecture : les frais d'une vivace lui restent sans pesée, sans qu'une vieille
// annuelle jamais close, ou les anciennes fiches de la même plante, en prennent une part.
describe('plantes restées d’une année sur l’autre', () => {
  const vivace = (id: number, annee: number, plus = {}) => culture(id, `${annee}-04-10`, `${annee}-09-30`, { annee, especeId: 'artichaut', espece: { vivace: true }, ...plus })
  const le = d('2027-01-15')
  it('une vivace ouverte ou « continue » est là ; close avant ce jour, non ; close après, encore', () => {
    expect(plantesRestees([vivace(1, 2025)], le)).toEqual([1])
    expect(plantesRestees([vivace(1, 2025, { terminee: 'v' })], le)).toEqual([1])
    expect(plantesRestees([vivace(1, 2025, { terminee: 'x', termineeLe: d('2026-11-02') })], le)).toEqual([])
    expect(plantesRestees([vivace(1, 2025, { terminee: 'x', termineeLe: d('2027-03-01') })], le)).toEqual([1])
    expect(plantesRestees([vivace(1, 2025, { terminee: 'x' }), vivace(2, 2025, { terminee: 'NS' })], le)).toEqual([])
  })
  it('une annuelle sans date de récolte, même jamais close, n’en est pas', () => {
    expect(plantesRestees([culture(1, '2025-03-01', null, { annee: 2025, especeId: 'salade' })], le)).toEqual([])
  })
  it('une fiche par campagne : la plus récente présente porte la plante, pas celle encore à venir', () => {
    expect(plantesRestees([vivace(1, 2024), vivace(2, 2025, { terminee: 'v' }), vivace(3, 2026)], le)).toEqual([3])
    expect(plantesRestees([vivace(3, 2026), vivace(4, 2027)], le)).toEqual([3])
  })
  it('avec elle, la planche n’est pas nue : le travail ne va pas à la culture suivante', () => {
    const tomate = culture(9, '2027-05-01', '2027-09-30', { annee: 2027, especeId: 'tomate' }), continue_ = vivace(1, 2025, { terminee: 'v' })
    expect(culturesDuTravail([continue_, tomate], le)).toEqual([1])
    expect(culturesDuTravail([continue_, tomate], d('2027-06-01'))).toEqual([1, 9])
    expect(culturesDuTravail([tomate], le)).toEqual([9])
  })
})
