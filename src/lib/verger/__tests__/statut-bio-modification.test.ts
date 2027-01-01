import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/prisma', () => ({ default: {} }))

import { statutBioApresModification } from '../creation-recolte'

describe('statut bio d’une récolte de fruits modifiée', () => {
  const calculer = vi.fn(async () => 'conventionnel')

  it('recalcule depuis la nouvelle origine quand le statut renvoyé est celui déjà stocké', async () => {
    calculer.mockClear()
    expect(await statutBioApresModification({ saisi: 'bio', stocke: 'bio', origineChangee: true, calculer })).toBe('conventionnel')
    expect(await statutBioApresModification({ saisi: undefined, stocke: 'bio', origineChangee: true, calculer })).toBe('conventionnel')
    expect(calculer).toHaveBeenCalledTimes(2)
  })

  it('un statut ressaisi gagne, même si l’origine change', async () => {
    calculer.mockClear()
    expect(await statutBioApresModification({ saisi: 'conversion', stocke: 'bio', origineChangee: true, calculer })).toBe('conversion')
    expect(calculer).not.toHaveBeenCalled()
  })

  it('ne touche à rien quand ni l’origine ni le statut ne changent', async () => {
    calculer.mockClear()
    expect(await statutBioApresModification({ saisi: 'bio', stocke: 'bio', origineChangee: false, calculer })).toBeUndefined()
    expect(await statutBioApresModification({ saisi: undefined, stocke: 'bio', origineChangee: false, calculer })).toBeUndefined()
    expect(calculer).not.toHaveBeenCalled()
  })

  it('un statut vidé explicitement est retiré', async () => {
    expect(await statutBioApresModification({ saisi: '', stocke: 'bio', origineChangee: false, calculer })).toBeNull()
    expect(await statutBioApresModification({ saisi: null, stocke: null, origineChangee: false, calculer })).toBeUndefined()
  })

  // Revue du 2026-12-31 : un lot déclassé à la main remontait en AB dès qu'on corrigeait sa date.
  describe('lot déclassé à la main (STATUT)', () => {
    const origine = (statut: string | null) => vi.fn(async () => statut)

    it('garde le déclassement quand la nouvelle origine donne mieux ou autant', async () => {
      expect(await statutBioApresModification({ saisi: 'Conventionnel', stocke: 'Conventionnel', origineChangee: true, calculer: origine('AB'), calculerAncien: origine('AB') })).toBeUndefined()
      expect(await statutBioApresModification({ saisi: undefined, stocke: 'C2', origineChangee: true, calculer: origine('AB'), calculerAncien: origine('AB') })).toBeUndefined()
    })

    it('suit la nouvelle origine quand elle donne plus bas que le déclassement', async () => {
      expect(await statutBioApresModification({ saisi: 'C2', stocke: 'C2', origineChangee: true, calculer: origine('Conventionnel'), calculerAncien: origine('AB') })).toBe('Conventionnel')
    })

    it('garde le déclassement quand la nouvelle origine n’a pas de parcelle', async () => {
      expect(await statutBioApresModification({ saisi: undefined, stocke: 'Conventionnel', origineChangee: true, calculer: origine(null), calculerAncien: origine('AB') })).toBeUndefined()
    })

    it('un statut qui était celui de l’origine suit toujours la nouvelle', async () => {
      expect(await statutBioApresModification({ saisi: 'AB', stocke: 'AB', origineChangee: true, calculer: origine('Conventionnel'), calculerAncien: origine('AB') })).toBe('Conventionnel')
      expect(await statutBioApresModification({ saisi: 'Conventionnel', stocke: 'Conventionnel', origineChangee: true, calculer: origine('AB'), calculerAncien: origine('Conventionnel') })).toBe('AB')
    })

    it('choisir AB dans le formulaire remonte le lot', async () => {
      const ancien = origine('AB')
      expect(await statutBioApresModification({ saisi: 'AB', stocke: 'Conventionnel', origineChangee: true, calculer: origine('AB'), calculerAncien: ancien })).toBe('AB')
      expect(ancien).not.toHaveBeenCalled()
    })

    it('sans changement d’origine, l’ancienne origine n’est pas relue', async () => {
      const ancien = origine('AB')
      expect(await statutBioApresModification({ saisi: 'Conventionnel', stocke: 'Conventionnel', origineChangee: false, calculer: origine('AB'), calculerAncien: ancien })).toBeUndefined()
      expect(ancien).not.toHaveBeenCalled()
    })
  })
})
