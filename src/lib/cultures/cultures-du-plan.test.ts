import { describe, expect, it } from 'vitest'
import { estCultureDuPlan, whereCulturesDuPlan } from './cultures-du-plan'

const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const culture = (c: Partial<Parameters<typeof estCultureDuPlan>[0]>) => ({
  annee: 2026, dateSemis: null, datePlantation: null, dateRecolte: null, finRecolte: null, itp: null, espece: { vivace: false }, ...c,
})

describe('cultures du plan au passage de l’année', () => {
  it('garde l’ail planté en octobre jusqu’à sa récolte de l’année suivante', () => {
    const ail = culture({ datePlantation: jour('2026-10-20'), dateRecolte: jour('2027-06-20') })
    expect(estCultureDuPlan(ail, 2026)).toBe(true)
    expect(estCultureDuPlan(ail, 2027)).toBe(true)
  })

  it('garde un semis direct d’automne récolté tout l’hiver', () => {
    expect(estCultureDuPlan(culture({ dateSemis: jour('2026-09-10'), dateRecolte: jour('2026-11-15'), finRecolte: jour('2027-02-28') }), 2027)).toBe(true)
  })

  it('écarte la courge récoltée en octobre et jamais close', () => {
    expect(estCultureDuPlan(culture({ datePlantation: jour('2026-05-15'), dateRecolte: jour('2026-09-15'), finRecolte: jour('2026-10-10') }), 2027)).toBe(false)
  })

  it('sans aucune date, une culture de l’année passée n’est pas supposée en terre', () => {
    expect(estCultureDuPlan(culture({}), 2027)).toBe(false)
    expect(estCultureDuPlan(culture({}), 2026)).toBe(true)
  })

  it('garde une culture de la saison 2026 plantée en février 2027, et toute vivace', () => {
    expect(estCultureDuPlan(culture({ datePlantation: jour('2027-02-10') }), 2027)).toBe(true)
    expect(estCultureDuPlan(culture({ datePlantation: jour('2023-04-01'), dateRecolte: jour('2023-05-05'), annee: 2023, espece: { vivace: true } }), 2027)).toBe(true)
  })

  it('ne lit que les cultures non closes du compte', () => {
    expect(whereCulturesDuPlan('u1', 2027)).toEqual({
      userId: 'u1', terminee: null, OR: [{ annee: 2027 }, { annee: 2026 }, { espece: { vivace: true } }],
    })
  })
})
