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
    expect(lieuDeLAdresseFigee('Rue fictive 2, 1000, Ville fictive', { ...brest, pays: 'Belgique' })).toEqual({ clientCodePostal: '1000', clientVille: 'Ville fictive' })
    expect(lieuDeLAdresseFigee('2 Fictive Street, SW1A 1AA, Ville fictive', { ...brest, pays: 'Royaume-Uni' })).toEqual({ clientCodePostal: 'SW1A 1AA', clientVille: 'Ville fictive' })
    // Pour une fiche de France, quatre chiffres suivis d'une virgule sont un numéro de rue, jamais un code postal.
    for (const pays of [undefined, null, 'France', 'FR']) {
      expect(lieuDeLAdresseFigee('Rue fictive 2, 1000, Ville fictive', { ...brest, pays }), String(pays)).toEqual({ clientCodePostal: null, clientVille: null })
    }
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

  // Contre-relecture du 2027-01-01 : « 125, avenue de la Gare » était lu comme le code postal 125 et la ville « avenue de la Gare ».
  it('un numéro de rue suivi d’une virgule n’est pas un code postal', () => {
    const completee = { adresse: '125, avenue de la Gare', codePostal: '64000', ville: 'Essai' }
    // Le bon ne portait que la rue ; la fiche s'est complétée depuis : ses colonnes restent.
    expect(lieuDeLAdresseFigee('125, avenue de la Gare', completee)).toBeNull()
    // Rue changée depuis : rien n'est prêté, ni à la fiche du jour ni au numéro de rue.
    for (const adresse of ['125, avenue de la Gare', '1200, route de Pau', '1200, allées de Morlaàs', '1200, ancienne route de Pau', '1200, ZI Nord', '1200, RD 817', 'LOT 12, Essai', 'BAT 12, Essai', '12, Essai']) {
      expect(lieuDeLAdresseFigee(adresse, brest), adresse).toEqual({ clientCodePostal: null, clientVille: null })
    }
    // Une commune qui porte un nom de voie reste une commune.
    expect(lieuDeLAdresseFigee('3 place fictive, 80120, Rue', brest)).toEqual({ clientCodePostal: '80120', clientVille: 'Rue' })
    expect(lieuDeLAdresseFigee('3 place fictive, 42470, Cours', brest)).toEqual({ clientCodePostal: '42470', clientVille: 'Cours' })
    expect(lieuDeLAdresseFigee('3 place fictive, 42470, Cours la Ville', brest)).toEqual({ clientCodePostal: '42470', clientVille: 'Cours la Ville' })
    // Hors de France, une voie après quatre chiffres n'est pas une commune non plus.
    expect(lieuDeLAdresseFigee('1200, route fictive', { ...brest, pays: 'Suisse' })).toEqual({ clientCodePostal: null, clientVille: null })
  })

  it('la fiche s’est complétée d’un code postal ou d’une ville seulement : ses colonnes restent', () => {
    const fiche = { adresse: '2 rue fictive', codePostal: '64000', ville: 'Essai' }
    for (const avant of ['2 rue fictive', '2 rue fictive, Essai', '2 rue fictive, 64000', '2 rue fictive, 64000, Essai']) {
      expect(lieuDeLAdresseFigee(avant, fiche), avant).toBeNull()
    }
    // Fiche sans rue, complétée depuis : le code postal et la ville du bon sont ceux de la fiche.
    expect(lieuDeLAdresseFigee('64000, Essai', fiche)).toEqual({ clientCodePostal: '64000', clientVille: 'Essai' })
  })
})
