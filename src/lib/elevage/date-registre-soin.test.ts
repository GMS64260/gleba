import { describe, expect, it } from 'vitest'
import { dateRegistreSoin, filtrePeriodeRegistreSoins, trierSoinsRegistre } from './date-registre-soin'

const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

describe('date d’un soin au registre', () => {
  it('un soin à faire reporté se lit à sa nouvelle échéance', () => {
    expect(dateRegistreSoin({ fait: false, date: jour('2026-12-09'), datePrevue: jour('2026-12-12') })).toEqual(jour('2026-12-12'))
  })

  it('un soin fait se lit au jour de sa réalisation, un soin sans rappel à sa date', () => {
    expect(dateRegistreSoin({ fait: true, date: jour('2026-12-09'), datePrevue: jour('2026-12-12') })).toEqual(jour('2026-12-09'))
    expect(dateRegistreSoin({ fait: false, date: jour('2026-12-09'), datePrevue: null })).toEqual(jour('2026-12-09'))
  })

  it('range les soins par date de registre, et un report vers l’année suivante sort de la période', () => {
    const reporte = { id: 1, fait: false, date: jour('2026-12-09'), datePrevue: jour('2026-12-20') }
    const fait = { id: 2, fait: true, date: jour('2026-12-10'), datePrevue: null }
    expect(trierSoinsRegistre([reporte, fait]).map((s) => s.id)).toEqual([2, 1])
    const periode = { gte: jour('2026-01-01'), lt: jour('2027-01-01') }
    expect(filtrePeriodeRegistreSoins(periode)).toEqual({
      OR: [
        { fait: true, date: periode },
        { fait: false, datePrevue: periode },
        { fait: false, datePrevue: null, date: periode },
      ],
    })
  })
})
