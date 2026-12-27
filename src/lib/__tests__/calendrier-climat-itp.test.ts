import { describe, expect, it } from 'vitest'

import {
  appliquerDecalageItp,
  decalageItpPourZone,
  itpApplicableAZone,
} from '@/lib/calendrier-climat'
import { datesDepuisItp } from '@/lib/cultures/dates-itp'

describe('calage climatique des ITP', () => {
  it('affiche les références génériques et régionales dans les zones métropolitaines', () => {
    expect(itpApplicableAZone(null, 'oceanique')).toBe(true)
    expect(itpApplicableAZone('oceanique', 'mediterraneen')).toBe(true)
    expect(itpApplicableAZone('tropical_antilles', 'oceanique')).toBe(false)
  })

  it('réserve les calendriers tropicaux à leur zone exacte', () => {
    expect(itpApplicableAZone('tropical_antilles', 'tropical_antilles')).toBe(true)
    expect(itpApplicableAZone('equatorial', 'tropical_antilles')).toBe(false)
    expect(itpApplicableAZone(null, 'tropical_antilles')).toBe(false)
  })

  it('convertit le climat source vers le climat cible', () => {
    expect(decalageItpPourZone(null, 'semi_continental')).toBe(1)
    expect(decalageItpPourZone('oceanique', 'oceanique')).toBe(0)
    expect(decalageItpPourZone('oceanique', 'semi_continental')).toBe(2)
    expect(decalageItpPourZone('oceanique', 'mediterraneen')).toBe(-1)
    expect(decalageItpPourZone('tropical_antilles', 'tropical_antilles')).toBe(0)
  })

  it('décale ensemble les repères et les bornes des fenêtres', () => {
    expect(
      appliquerDecalageItp(
        {
          semaineSemis: 48,
          semainePlantation: null,
          semaineRecolte: 5,
          semaineImplantationDebut: 48,
          semaineImplantationFin: 51,
          semaineRecolteFin: 8,
        },
        2
      )
    ).toEqual({
      semaineSemis: 50,
      semainePlantation: null,
      semaineRecolte: 7,
      semaineImplantationDebut: 50,
      semaineImplantationFin: 1,
      semaineRecolteFin: 10,
    })
  })

  // Laitue sous abri du référentiel, calée « océanique » : plantation S1, récolte S12.
  it('une plantation de début janvier reste en janvier pour une ferme plus précoce', () => {
    const laitue = { semainePlantation: 1, semaineRecolte: 12, semaineImplantationDebut: 1, semaineImplantationFin: 3 }
    const decalee = appliquerDecalageItp(laitue, decalageItpPourZone('oceanique', 'mediterraneen'))
    const { datePlantation, dateRecolte } = datesDepuisItp(2027, decalee)

    expect(datePlantation?.toLocaleDateString('fr-FR')).toBe('04/01/2027')
    expect(dateRecolte?.getFullYear()).toBe(2027)
    expect(decalee.semaineImplantationFin).toBe(3)
  })

  // Radis sous abri du référentiel : semis S52, récolte S10 de l'année suivante.
  it('un semis de fin décembre reste en décembre pour une ferme plus tardive', () => {
    const radis = { semaineSemis: 52, semaineRecolte: 10 }
    const decale = appliquerDecalageItp(radis, decalageItpPourZone('oceanique', 'semi_continental'))
    const { dateSemis, dateRecolte } = datesDepuisItp(2027, decale)

    expect(dateSemis?.toLocaleDateString('fr-FR')).toBe('27/12/2027')
    expect(dateRecolte?.getFullYear()).toBe(2028)
  })

  it('un décalage en partie possible va jusqu’au bord de l’année, durée du cycle gardée', () => {
    expect(appliquerDecalageItp({ semaineSemis: 2, semainePlantation: 10, semaineRecolte: 25 }, -2))
      .toMatchObject({ semaineSemis: 1, semainePlantation: 9, semaineRecolte: 24 })
  })
})
