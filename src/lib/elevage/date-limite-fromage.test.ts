import { describe, expect, it } from 'vitest'
import {
  champsDateLimite,
  correctionDateLimite,
  dateLimiteDuLot,
  dluoMasquee,
  erreurSaisieDateLimite,
  libelleDateLimite,
  refusDateLimiteFromage,
  refusDatesLimitesFabrication,
} from './date-limite-fromage'

const lot = { dateFabrication: new Date('2026-11-20T00:00:00Z'), dlc: null, dluo: new Date('2026-11-10T00:00:00Z') }

describe('date limite d’un lot de fromage à la modification (D247)', () => {
  it('refuse une DLC antérieure à la fabrication', () => {
    expect(refusDateLimiteFromage(lot, { dlc: new Date('2026-11-19T00:00:00Z') })).toEqual({ champ: 'dlc', error: 'DLC du 19/11/2026 : cette date précède la fabrication du 20/11/2026. Corrigez la date.' })
  })
  it('accepte une date limite le jour de la fabrication ou après', () => {
    expect(refusDateLimiteFromage(lot, { dlc: new Date('2026-11-20T00:00:00Z'), dluo: new Date('2026-12-20T00:00:00Z') })).toBeNull()
  })
  it('ne contrôle pas une date inchangée, même déjà incohérente, ni un retrait', () => {
    expect(refusDateLimiteFromage(lot, { dluo: new Date('2026-11-10T00:00:00Z') })).toBeNull()
    expect(refusDateLimiteFromage(lot, { dluo: null })).toBeNull()
    expect(refusDateLimiteFromage(lot, {})).toBeNull()
  })
})

// Revue du 2026-12-19 : la DLC n'était saisissable nulle part.
describe('date limite d’un lot de fromage à la fabrication', () => {
  const fabrication = new Date('2026-11-01T00:00:00Z')
  it('refuse une DLC ou une DLUO antérieure, DLC d’abord', () => {
    expect(refusDatesLimitesFabrication(fabrication, { dlc: new Date('2026-10-31T00:00:00Z') }))
      .toEqual({ champ: 'dlc', error: "DLC du 31/10/2026 : cette date précède la fabrication du 01/11/2026. Corrigez l'une des deux dates." })
    expect(refusDatesLimitesFabrication(fabrication, { dluo: new Date('2026-10-31T00:00:00Z') }))
      .toEqual({ champ: 'dluo', error: "DLUO du 31/10/2026 : cette date précède la fabrication du 01/11/2026. Corrigez l'une des deux dates." })
    expect(refusDatesLimitesFabrication(fabrication, { dlc: new Date('2026-10-30T00:00:00Z'), dluo: new Date('2026-10-31T00:00:00Z') })?.champ).toBe('dlc')
  })
  it('accepte le jour même, l’absence de date et une date nulle', () => {
    expect(refusDatesLimitesFabrication(fabrication, { dlc: new Date('2026-11-01T00:00:00Z') })).toBeNull()
    expect(refusDatesLimitesFabrication(fabrication, { dlc: null, dluo: null })).toBeNull()
    expect(refusDatesLimitesFabrication(fabrication, {})).toBeNull()
  })
})

describe('date limite d’un lot de fromage à l’écran', () => {
  it('la DLC prime, une date à heure se lit au jour de Paris', () => {
    expect(dateLimiteDuLot({ dlc: '2026-12-24T00:00:00.000Z', dluo: '2027-03-15T00:00:00.000Z' })).toEqual({ type: 'dlc', jour: '2026-12-24' })
    expect(dateLimiteDuLot({ dlc: null, dluo: new Date('2027-03-15T00:00:00Z') })).toEqual({ type: 'dluo', jour: '2027-03-15' })
    expect(dateLimiteDuLot({ dlc: '2026-12-24T07:00:00.000Z' })).toEqual({ type: 'dlc', jour: '2026-12-24' })
    // 23:30 UTC le 24 : déjà le 25 à Paris, quel que soit le fuseau du navigateur.
    expect(dateLimiteDuLot({ dlc: '2026-12-24T23:30:00.000Z' })).toEqual({ type: 'dlc', jour: '2026-12-25' })
    expect(dateLimiteDuLot({})).toBeNull()
    expect([libelleDateLimite({ dlc: '2026-12-24T00:00:00.000Z' }), libelleDateLimite({ dluo: '2027-03-15T00:00:00.000Z' }), libelleDateLimite({})])
      .toEqual(['DLC 24/12/2026', 'DLUO 15/03/2027', null])
  })
  it('n’envoie que la colonne de la nature choisie, rien pour une saisie incomplète', () => {
    expect(champsDateLimite('dlc', '2026-12-24')).toEqual({ dlc: '2026-12-24', dluo: null })
    expect(champsDateLimite('dluo', '2027-03-15')).toEqual({ dlc: null, dluo: '2027-03-15' })
    expect(champsDateLimite('dlc', '')).toEqual({ dlc: null, dluo: null })
    expect(champsDateLimite('', '2026-12-24')).toBeNull()
  })
  it('une correction n’envoie que le changement', () => {
    const affine = { dluo: '2027-03-15T00:00:00.000Z' }
    expect(correctionDateLimite(affine, 'dluo', '2027-03-15')).toBeNull()
    expect(correctionDateLimite(affine, 'dlc', '2027-03-15')).toEqual({ dlc: '2027-03-15', dluo: null })
    expect(correctionDateLimite({ dlc: '2026-12-24T07:00:00.000Z' }, 'dlc', '2026-12-24')).toBeNull()
    expect(correctionDateLimite({ dlc: '2026-12-24T00:00:00.000Z' }, 'dlc', '')).toEqual({ dlc: null, dluo: null })
    expect(correctionDateLimite({}, '', '')).toBeNull()
    expect(correctionDateLimite({}, '', '2026-12-24')).toBeNull()
    // Les deux dates : la DLUO cachée derrière la DLC est signalée puis retirée.
    const deux = { dlc: '2026-12-24T00:00:00.000Z', dluo: '2027-03-15T00:00:00.000Z' }
    expect(dluoMasquee(deux)).toBe('2027-03-15')
    expect(dluoMasquee(affine)).toBeNull()
    expect(correctionDateLimite(deux, 'dlc', '2026-12-24')).toEqual({ dlc: '2026-12-24', dluo: null })
    expect(correctionDateLimite(deux, 'dlc', '2026-12-26')).toEqual({ dlc: '2026-12-26', dluo: null })
  })
  it('explique une saisie incomplète ou antérieure à la fabrication', () => {
    expect(erreurSaisieDateLimite('', '2026-12-24', '2026-12-10')).toBe('Précisez s’il s’agit d’une DLC ou d’une DLUO.')
    expect(erreurSaisieDateLimite('dlc', '2026-12-09', '2026-12-10')).toBe('La date limite précède la date de fabrication.')
    expect(erreurSaisieDateLimite('dlc', '2026-12-10', '2026-12-10')).toBeNull()
    expect(erreurSaisieDateLimite('', '', '2026-12-10')).toBeNull()
    expect(erreurSaisieDateLimite('dlc', '2026-12-09', null)).toBeNull()
  })
})
