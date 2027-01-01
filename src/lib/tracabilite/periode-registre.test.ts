import { describe, expect, it } from 'vitest'
import { periodeDesChronologies } from './periode-registre'

const fiche = (...dates: Array<string | null>) => ({ chronologie: dates.map((date) => ({ date })) })

// Fiche du 2026-12-31 : anémone (semée le 15 mars) rangée avant la carotte (semée le 5 janvier).
describe('période d’un registre de culture', () => {
  it('prend la première et la dernière date de toutes les fiches, quel que soit leur ordre', () => {
    const registre = [fiche('2026-03-15', '2026-06-20'), fiche('2026-01-05', '2026-04-30', '2026-09-12'), fiche('2026-02-01')]
    expect(periodeDesChronologies(registre)).toEqual({ debut: '2026-01-05', fin: '2026-09-12' })
    expect(periodeDesChronologies([...registre].reverse())).toEqual({ debut: '2026-01-05', fin: '2026-09-12' })
  })

  it('ignore les chronologies vides et les dates absentes, même en première ou dernière fiche', () => {
    expect(periodeDesChronologies([fiche(), fiche('2026-03-15', null), fiche()])).toEqual({ debut: '2026-03-15', fin: '2026-03-15' })
    expect(periodeDesChronologies([fiche(), fiche(null)])).toEqual({ debut: null, fin: null })
    expect(periodeDesChronologies([])).toEqual({ debut: null, fin: null })
  })
})
