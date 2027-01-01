import { describe, expect, it } from 'vitest'
import { ecartIdentiteFruit, identiteFruit } from '../identite-fruit'
import { refusRecolteApresRetrait } from '../date-recolte-arbre'
import { effectifConcerneDuJour, exigerStatutBioSaisi } from '../creation-recolte'

describe('identiteFruit : l’étiquette garde ce qui a été pesé', () => {
  // Revue du 2026-12-31 : variété corrigée sur l'arbre après la pesée, l'étiquette de caisse changeait de variété.
  it('lit l’espèce et la variété notées à la pesée, pas celles de l’arbre', () => {
    expect(identiteFruit({ especeSnapshot: 'Pommier', varieteSnapshot: 'Golden' }, { espece: 'Pommier', variete: 'Gala' })).toEqual({ espece: 'Pommier', variete: 'Golden' })
  })

  it('garde « sans variété » quand la pesée n’en notait pas', () => {
    expect(identiteFruit({ especeSnapshot: 'Pommier', varieteSnapshot: null }, { espece: 'Pommier', variete: 'Gala' })).toEqual({ espece: 'Pommier', variete: null })
  })

  it('un lot d’avant ce suivi se lit sur l’arbre', () => {
    expect(identiteFruit({ especeSnapshot: null, varieteSnapshot: null }, { espece: 'Poirier', variete: 'Conférence' })).toEqual({ espece: 'Poirier', variete: 'Conférence' })
    expect(identiteFruit({}, {})).toEqual({ espece: null, variete: null })
  })

  it('ne signale un écart que si la fiche dit autre chose, sans tenir compte de la casse', () => {
    expect(ecartIdentiteFruit({ especeSnapshot: 'Pommier', varieteSnapshot: 'Golden' }, { espece: 'pommier', variete: ' golden ' })).toBeNull()
    expect(ecartIdentiteFruit({ especeSnapshot: null }, { espece: 'Pommier', variete: 'Gala' })).toBeNull()
    expect(ecartIdentiteFruit({ especeSnapshot: 'Pommier', varieteSnapshot: 'Golden' }, { espece: 'Pommier', variete: 'Gala' })).toEqual({
      etiquette: { espece: 'Pommier', variete: 'Golden' }, arbre: { espece: 'Pommier', variete: 'Gala' },
    })
  })
})

describe('refusRecolteApresRetrait : un arbre retiré ne se récolte plus', () => {
  const retrait = new Date('2026-10-15T00:00:00Z')
  it('refuse une récolte datée après le retrait, en nommant les deux jours', () => {
    const refus = refusRecolteApresRetrait(new Date('2026-10-20T00:00:00Z'), retrait)
    expect(refus).toContain('15/10/2026')
    expect(refus).toContain('20/10/2026')
  })
  it('accepte le jour du retrait, les jours d’avant, et un arbre sans date de retrait', () => {
    expect(refusRecolteApresRetrait(new Date('2026-10-15T00:00:00Z'), retrait)).toBeNull()
    expect(refusRecolteApresRetrait(new Date('2026-09-01T00:00:00Z'), retrait)).toBeNull()
    expect(refusRecolteApresRetrait(new Date('2026-12-01T00:00:00Z'), null)).toBeNull()
  })
})

describe('saisie d’une récolte de lot', () => {
  it('juge l’effectif concerné contre l’effectif du jour', () => {
    expect(effectifConcerneDuJour(20, 20)).toBe(20)
    expect(() => effectifConcerneDuJour(21, 20)).toThrow()
  })
  it('refuse le jour où le lot ne comptait aucun arbre, sur le champ de la date', () => {
    expect(() => effectifConcerneDuJour(1, 0)).toThrow(expect.objectContaining({ status: 409, champ: 'date' }))
  })
  it('refuse un statut bio inconnu avec un message, au lieu de l’erreur de la base', () => {
    expect(() => exigerStatutBioSaisi('Bio certifié maison')).toThrow(expect.objectContaining({ status: 400, champ: 'statutBioSnapshot' }))
    expect(() => exigerStatutBioSaisi(42)).toThrow()
    for (const accepte of [undefined, null, '', 'AB']) expect(() => exigerStatutBioSaisi(accepte)).not.toThrow()
  })
})
