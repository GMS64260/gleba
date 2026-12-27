/**
 * Ventes, abattages et arrivées de lot : ils changent le stock ou l'effectif dès
 * leur enregistrement, donc ne se datent plus loin dans l'avenir (décision du
 * 2026-12-26). Une vente garde la veille : elle se prépare le soir pour le lendemain.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demainLocalISO, todayLocalISO } from '@/lib/format-utils'
import {
  apresDemain, MESSAGE_ABATTAGE_FUTUR, MESSAGE_DECES_FUTUR, MESSAGE_VENTE_FUTURE, refusSortieAnimalFuture, venteTropEnAvance,
} from './date-realisee'

const jour = (d: string) => new Date(`${d}T00:00:00.000Z`)

describe('dates à venir', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T20:30:00.000Z') }) })
  afterEach(() => { vi.useRealTimers() })

  // Le serveur garde un jour de marge pour l'Outre-mer de l'Est, où demain a déjà commencé.
  it.each([
    ['2026-12-30', false, false], ['2026-12-31', false, false], ['2027-01-01', true, false], ['2027-01-02', true, true],
  ])('%s, saisi le 30 décembre au soir : fait refusé %s, vente refusée %s', (date, fait, vente) => {
    expect(apresDemain(jour(date))).toBe(fait)
    expect(venteTropEnAvance(jour(date))).toBe(vente)
  })

  it("une sortie posée sur la fiche suit la règle du geste qu'elle remplace", () => {
    expect(refusSortieAnimalFuture('mort', jour('2027-01-01'))).toBe(MESSAGE_DECES_FUTUR)
    expect(refusSortieAnimalFuture('abattu', jour('2027-01-01'))).toBe(MESSAGE_ABATTAGE_FUTUR)
    expect(refusSortieAnimalFuture('vendu', jour('2027-01-01'))).toBeNull()
    expect(refusSortieAnimalFuture('vendu', jour('2027-01-02'))).toBe(MESSAGE_VENTE_FUTURE)
    expect(refusSortieAnimalFuture('actif', jour('2027-06-01'))).toBeNull()
  })

  it("l'écran propose demain, même la veille d'un changement de mois ou d'année", () => {
    vi.setSystemTime(new Date('2026-12-31T20:30:00.000Z'))
    expect([todayLocalISO(), demainLocalISO()]).toEqual(['2026-12-31', '2027-01-01'])
    vi.setSystemTime(new Date('2028-02-28T10:00:00.000Z'))
    expect(demainLocalISO()).toBe('2028-02-29')
  })
})
