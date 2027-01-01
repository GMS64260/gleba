import { describe, expect, it } from 'vitest'
import { lieuDeLAdresseFigee } from '../rattachement-client'

// Fiche du 2026-12-31 : la facture d'un bon gardait la rue du bon avec le code postal et la ville de la fiche du jour.
describe('code postal et ville figés avec l’adresse d’un document', () => {
  const brest = { adresse: '9 quai fictif', codePostal: '29200', ville: 'Autre-Essai' }

  it('la fiche porte encore l’adresse du document : rien à changer', () => {
    expect(lieuDeLAdresseFigee('9 quai fictif, 29200, Autre-Essai', brest)).toBeNull()
    expect(lieuDeLAdresseFigee(' 9 quai fictif, 29200, Autre-Essai ', brest)).toBeNull()
    expect(lieuDeLAdresseFigee(null, brest)).toBeNull()
    expect(lieuDeLAdresseFigee('', brest)).toBeNull()
    expect(lieuDeLAdresseFigee('2 rue fictive, 64000, Essai', null)).toBeNull()
  })

  it('la fiche a changé : le code postal et la ville sont ceux que l’adresse du document contient, le pays reste celui de la fiche', () => {
    expect(lieuDeLAdresseFigee('2 rue fictive, 64000, Essai', brest)).toEqual({ clientCodePostal: '64000', clientVille: 'Essai' })
    expect(lieuDeLAdresseFigee('Bât. B, 2 rue fictive, 64000, Essai-sur-Gave', brest)).toEqual({ clientCodePostal: '64000', clientVille: 'Essai-sur-Gave' })
    // Sans rue : code postal et ville seuls.
    expect(lieuDeLAdresseFigee('97400, Saint-Fictif', brest)).toEqual({ clientCodePostal: '97400', clientVille: 'Saint-Fictif' })
    // Hors de France : quatre chiffres, ou lettres et chiffres.
    expect(lieuDeLAdresseFigee('Rue fictive 2, 1000, Ville fictive', brest)).toEqual({ clientCodePostal: '1000', clientVille: 'Ville fictive' })
    expect(lieuDeLAdresseFigee('2 Fictive Street, SW1A 1AA, Ville fictive', brest)).toEqual({ clientCodePostal: 'SW1A 1AA', clientVille: 'Ville fictive' })
    // Contre-relecture du 2027-01-01 : le pays n'est pas effacé (un client d'Allemagne ne devient pas « FR »).
    expect(lieuDeLAdresseFigee('Fiktivstrasse 2, 10115, Ville fictive', { adresse: 'Fiktivstrasse 3', codePostal: '10115', ville: 'Ville fictive' })).not.toHaveProperty('clientPays')
  })

  it('la fiche s’est seulement complétée (même rue, code postal et ville ajoutés depuis) : ses colonnes restent', () => {
    expect(lieuDeLAdresseFigee('2 rue fictive', { adresse: '2 rue fictive', codePostal: '64000', ville: 'Essai' })).toBeNull()
  })

  it('adresse du document illisible et rue changée : ni le code postal ni la ville de la fiche du jour ne lui sont prêtés', () => {
    for (const adresse of ['2 rue fictive', '2 rue fictive, Essai', 'Lieu-dit fictif, Essai']) {
      expect(lieuDeLAdresseFigee(adresse, brest), adresse).toEqual({ clientCodePostal: null, clientVille: null })
    }
  })
})
