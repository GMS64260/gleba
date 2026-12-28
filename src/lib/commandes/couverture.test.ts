import { describe, expect, it } from 'vitest'
import { anneeIso, etalerRecolte, lundiDe, lundiDeSemaineIso, type Apport } from './couverture'

const S1 = '2027-05-03', S2 = '2027-05-10', S3 = '2027-05-17'
const recolte = (lundi: string, quantite: number, plus: Partial<Apport> = {}): Apport => ({ especeId: 'Carotte', unite: 'kg', lundi, quantite, ...plus })

describe('semaines', () => {
  it('range chaque jour sous son lundi, dimanche compris', () => {
    expect(['2027-05-03', '2027-05-09', '2027-05-10'].map(lundiDe)).toEqual([S1, S1, S2])
  })
  it('suit l’année ISO autour du Nouvel An et de la semaine 53', () => {
    expect(lundiDeSemaineIso(2027, 1)).toBe('2027-01-04')
    expect(lundiDeSemaineIso(2026, 53)).toBe('2026-12-28')
    expect(anneeIso('2026-12-28')).toBe(2026)
    expect(anneeIso(lundiDe('2027-01-03'))).toBe(2026)
    expect(anneeIso('2024-12-30')).toBe(2025)
  })
})

describe('récolte étalée', () => {
  it('une récolte de trois semaines ne promet pas tout la première', () => {
    expect(etalerRecolte(recolte(S1, 30), '2027-05-23').map((a) => [a.lundi, a.quantite])).toEqual([[S1, 10], [S2, 10], [S3, 10]])
  })
  it('sans fin, finie la même semaine ou avant son début, elle reste entière', () => {
    for (const fin of [null, '2027-05-09', '2027-04-01']) expect(etalerRecolte(recolte(S1, 30), fin)).toEqual([recolte(S1, 30)])
  })
})
