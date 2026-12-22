import { describe, expect, it } from 'vitest'
import { MODES_REGLEMENT, modePaiementDepuisReglement, reglementDepuisModePaiement } from '../reglement'

describe('reglementDepuisModePaiement', () => {
  it('relit le mode porté par une facture, sauf « À crédit »', () => {
    for (const mode of MODES_REGLEMENT) {
      expect(reglementDepuisModePaiement(modePaiementDepuisReglement(mode))).toBe(mode === 'À crédit' ? null : mode)
    }
  })
  it.each([['Espèces', 'Espèces'], [' Carte bancaire ', 'CB'], ['PRELEVEMENT', 'Prélèvement'], ['troc', null], ['constructor', null], ['', null], [null, null], [undefined, null]])('%s → %s', (mode, attendu) => {
    expect(reglementDepuisModePaiement(mode)).toBe(attendu)
  })
})
