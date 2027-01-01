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
  })

  it('la fiche a changé : le code postal et la ville sont ceux que l’adresse du document contient', () => {
    expect(lieuDeLAdresseFigee('2 rue fictive, 64000, Essai', brest)).toEqual({ clientCodePostal: '64000', clientVille: 'Essai', clientPays: null })
    expect(lieuDeLAdresseFigee('Bât. B, 2 rue fictive, 64000, Essai-sur-Gave', brest)).toEqual({ clientCodePostal: '64000', clientVille: 'Essai-sur-Gave', clientPays: null })
    // Sans rue : code postal et ville seuls.
    expect(lieuDeLAdresseFigee('97400, Saint-Fictif', brest)).toEqual({ clientCodePostal: '97400', clientVille: 'Saint-Fictif', clientPays: null })
  })

  it('adresse du document illisible : ni le code postal ni la ville de la fiche du jour ne lui sont prêtés', () => {
    for (const adresse of ['2 rue fictive', '2 rue fictive, Essai', 'SW1A 1AA, Ville fictive', '2 rue fictive, 6400, Essai']) {
      expect(lieuDeLAdresseFigee(adresse, brest), adresse).toEqual({ clientCodePostal: null, clientVille: null, clientPays: null })
    }
  })
})
