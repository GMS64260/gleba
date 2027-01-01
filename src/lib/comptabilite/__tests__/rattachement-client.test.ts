/**
 * Rattachement d'une facture à une fiche client — ticket cmvfljaru (QA
 * 2026-10-19). Règles partagées par la route de création et le formulaire.
 */

import { describe, expect, it } from 'vitest'
import { acheteurDeFacture, adresseApresChoix, adresseDeFiche, clientChoisi, clientDesigneParNom, identiteAcheteur, instantaneAcheteur, nomDePlusieursFiches, normaliserNomClient, optionsClients } from '../rattachement-client'

describe('normaliserNomClient', () => {
  it('ignore casse, accents et espaces superflus', () => {
    expect(normaliserNomClient('  Épicerie   du  Marché ')).toBe('epicerie du marche')
    expect(normaliserNomClient('EPICERIE DU MARCHE')).toBe('epicerie du marche')
  })
})

describe('clientDesigneParNom', () => {
  const fiches = [
    { id: 9, nom: 'Restaurant du Port' },
    { id: 10, nom: 'Épicerie du Marché' },
  ]

  it('désigne la seule fiche de même nom normalisé', () => {
    expect(clientDesigneParNom(fiches, 'restaurant du  port')?.id).toBe(9)
    expect(clientDesigneParNom(fiches, 'Epicerie du Marche')?.id).toBe(10)
  })

  it('ne désigne rien pour un nom partiel, vide ou inconnu', () => {
    expect(clientDesigneParNom(fiches, 'Restaurant')).toBeNull()
    expect(clientDesigneParNom(fiches, '   ')).toBeNull()
    expect(clientDesigneParNom(fiches, null)).toBeNull()
    expect(clientDesigneParNom(fiches, 'Client de passage')).toBeNull()
  })

  it('ne choisit pas entre deux homonymes', () => {
    expect(clientDesigneParNom([...fiches, { id: 11, nom: 'RESTAURANT DU PORT' }], 'Restaurant du Port')).toBeNull()
  })
})

// Revue du 2026-12-19 : deux clients du même nom (Pau, Lyon) étaient
// indiscernables dans « Vendre cette récolte », et choisir le second facturait
// le premier.
describe('optionsClients', () => {
  const pau = { id: 901, nom: 'Camille Martin', ville: 'Pau', email: 'camille@pau.test' }
  const lyon = { id: 902, nom: 'Camille Martin', ville: 'Lyon', email: 'camille@lyon.test' }
  const seule = { id: 903, nom: 'Épicerie du Marché', ville: 'Pau', email: null }

  it('distingue deux homonymes et rend la fiche choisie, pas la première du nom', () => {
    const options = optionsClients([pau, seule, lyon])
    expect(options.map((o) => o.label)).toEqual(['Camille Martin · Pau · camille@pau.test', 'Épicerie du Marché', 'Camille Martin · Lyon · camille@lyon.test'])
    expect(clientChoisi(options, options[2].value)).toBe(lyon)
    expect(clientChoisi(options, options[0].value)).toBe(pau)
  })

  it('laisse un nom unique tel quel, choisi ou saisi en entier', () => {
    const options = optionsClients([pau, seule, lyon])
    expect(clientChoisi(options, 'Épicerie du Marché')).toBe(seule)
    expect(clientChoisi(options, 'Client de passage')).toBeNull()
    expect(nomDePlusieursFiches([pau, seule, lyon], 'Épicerie du Marché')).toBe(false)
  })

  it('ne devine pas entre deux homonymes quand le nom est saisi à la main', () => {
    const fiches = [pau, seule, lyon]
    expect(clientChoisi(optionsClients(fiches), 'Camille Martin')).toBeNull()
    expect(nomDePlusieursFiches(fiches, ' camille  MARTIN ')).toBe(true)
    expect(nomDePlusieursFiches(fiches, '')).toBe(false)
  })

  it('un repère de la liste retouché n’est pas pris pour un nom : il faut choisir', () => {
    const fiches = [pau, seule, lyon]
    const retouche = 'Camille Martin · Lyon · camille@lyon.tes'
    expect(clientChoisi(optionsClients(fiches), retouche)).toBeNull()
    expect(nomDePlusieursFiches(fiches, retouche)).toBe(true)
  })

  it('termine par le numéro de fiche quand rien d’autre ne les distingue', () => {
    const labels = (fiches: Parameters<typeof optionsClients>[0]) => optionsClients(fiches).map((o) => o.label)
    expect(labels([{ id: 1, nom: 'Dupont' }, { id: 2, nom: 'DUPONT ' }])).toEqual(['Dupont · fiche n° 1', 'DUPONT · fiche n° 2'])
    expect(labels([{ id: 1, nom: 'Dupont', ville: 'Pau' }, { id: 2, nom: 'Dupont', ville: 'pau' }])).toEqual(['Dupont · Pau · fiche n° 1', 'Dupont · pau · fiche n° 2'])
    // Le seul des deux sans repère ne garde pas le nom nu.
    expect(labels([{ id: 1, nom: 'Dupont' }, { id: 2, nom: 'Dupont', telephone: '05 00 00 00 00' }])).toEqual(['Dupont · fiche n° 1', 'Dupont · 05 00 00 00 00'])
  })
})

describe('identiteAcheteur', () => {
  it('fige SIRET, SIREN dérivé du SIRET et TVA intracommunautaire', () => {
    expect(identiteAcheteur({ siret: '73282932000074', siren: null, tvaIntra: 'FR44732829320' })).toEqual({
      clientSiret: '73282932000074',
      clientSiren: '732829320',
      clientTvaIntra: 'FR44732829320',
    })
  })

  it('garde le SIREN saisi et rend null ce qui manque', () => {
    expect(identiteAcheteur({ siret: null, siren: '732829320', tvaIntra: ' ' })).toEqual({
      clientSiret: null,
      clientSiren: '732829320',
      clientTvaIntra: null,
    })
  })
})

describe('adresseDeFiche', () => {
  it('joint voie, code postal et ville présents', () => {
    expect(adresseDeFiche({ adresse: '2 quai des Pêcheurs', codePostal: '64500', ville: 'Ciboure' })).toBe('2 quai des Pêcheurs, 64500, Ciboure')
    expect(adresseDeFiche({ adresse: null, codePostal: '', ville: 'Ciboure' })).toBe('Ciboure')
    expect(adresseDeFiche({})).toBe('')
  })
})

// BX03 (2026-11-16) : identité complète de l'acheteur figée à l'émission.
describe('acheteur figé', () => {
  const ficheParticulier = { nom: 'Camille Fictive', type: 'particulier', email: 'camille@example.invalid', adresse: '3 chemin fictif', codePostal: '64000', ville: 'Pau', pays: 'France' }
  const fichePro = { nom: 'Fictive SARL', type: 'professionnel', email: 'achats@example.invalid', adresse: '9 quai fictif', codePostal: '64100', ville: 'Bayonne', pays: 'France', siret: '12345678900017', siren: '123456789', tvaIntra: 'FR00123456789' }

  it('instantaneAcheteur fige toute l’identité de la fiche', () => {
    expect(instantaneAcheteur(ficheParticulier)).toEqual({
      clientNom: 'Camille Fictive', clientAdresse: '3 chemin fictif, 64000, Pau', clientEmail: 'camille@example.invalid',
      clientCodePostal: '64000', clientVille: 'Pau', clientPays: 'France', clientType: 'particulier',
      clientSiret: null, clientSiren: null, clientTvaIntra: null,
    })
    expect(instantaneAcheteur({ nom: 'Sans adresse' }, 'Adresse saisie').clientAdresse).toBe('Adresse saisie')
  })

  it('facture figée : la fiche modifiée n’est jamais relue', () => {
    const facture = { ...instantaneAcheteur(ficheParticulier), acheteurFigeLe: new Date('2026-11-16'), client: fichePro }
    expect(acheteurDeFacture(facture)).toEqual({
      nom: 'Camille Fictive', adresse: '3 chemin fictif, 64000, Pau', siret: null, siren: null, tvaIntra: null,
      email: 'camille@example.invalid', codePostal: '64000', ville: 'Pau', pays: 'France', type: 'particulier', fige: true,
    })
  })

  it('facture antérieure non figée : champs absents conservés, sans repli courant', () => {
    const ancienne = {
      clientNom: 'Camille Fictive', clientAdresse: '3 chemin fictif', clientSiret: null, clientSiren: null, clientTvaIntra: null,
      clientEmail: null, clientCodePostal: null, clientVille: null, clientPays: null, clientType: null, acheteurFigeLe: null, client: fichePro,
    }
    expect(acheteurDeFacture(ancienne)).toEqual({
      nom: 'Camille Fictive', adresse: '3 chemin fictif', siret: null, siren: null, tvaIntra: null,
      email: null, codePostal: null, ville: null, pays: null, type: null, fige: false,
    })
    expect(acheteurDeFacture({ ...ancienne, client: null }).fige).toBe(false)
  })
})

describe('adresseApresChoix (FB-T3HXAO)', () => {
  const sansAdresse = { id: 2, adresse: null, codePostal: null, ville: ' ' }
  it('prend l’adresse de la fiche choisie', () => {
    expect(adresseApresChoix({ id: 1, adresse: '1 rue des Tests', codePostal: '64000', ville: 'Pau' }, { ficheId: 2, adresse: 'Ancienne' })).toBe('1 rue des Tests, 64000, Pau')
  })
  it('ne garde l’adresse saisie que pour le même client', () => {
    expect(adresseApresChoix(sansAdresse, { ficheId: 2, adresse: 'Saisie pour lui' })).toBe('Saisie pour lui')
    expect(adresseApresChoix(sansAdresse, { ficheId: 1, adresse: '1 rue des Tests' })).toBe('')
    expect(adresseApresChoix(sansAdresse, { ficheId: null, adresse: 'Saisie sans fiche' })).toBe('')
  })
})

// Fiche du 2026-12-31 : « renseignez le courriel du client » sur une facture déjà émise, dont l'export lit l'acheteur figé.
describe('manques d’une pièce émise', () => {
  const COURRIEL = "Adresse électronique de l'acheteur manquante (BT-49) : renseignez le courriel du client"
  const SIREN = "SIREN de l'acheteur manquant (client professionnel, obligatoire sur une facture électronique, BT-47) : complétez le SIRET ou le SIREN de la fiche client"
  const figee = { type: 'facture', acheteurFigeLe: new Date('2026-12-30T10:00:00.000Z') }

  it('ne renvoie plus corriger la fiche : dit que l’identité est figée et ce qui reste possible', async () => {
    const { manquesDUnePieceEmise } = await import('../rattachement-client')
    const dites = manquesDUnePieceEmise(figee, [COURRIEL, SIREN])
    expect(dites[0]).toBe("Adresse électronique de l'acheteur manquante (BT-49)")
    expect(dites[1]).toBe("SIREN de l'acheteur manquant (client professionnel, obligatoire sur une facture électronique, BT-47)")
    expect(dites[2]).toMatch(/^Cette facture garde l’identité de l’acheteur figée à son émission.*modifier la fiche du client ne la change pas\. Transmettez son PDF, ou émettez un avoir total puis une nouvelle facture/)
    expect(dites.join(' ')).not.toMatch(/renseignez le courriel|complétez le SIRET/)
  })

  it('un avoir ne se refait pas : son PDF seul', async () => {
    const { manquesDUnePieceEmise } = await import('../rattachement-client')
    const dites = manquesDUnePieceEmise({ ...figee, type: 'avoir' }, [COURRIEL])
    expect(dites.at(-1)).toMatch(/^Cet avoir garde l’identité de l’acheteur figée.*Transmettez son PDF\.$/)
    expect(dites.at(-1)).not.toContain('nouvelle facture')
  })

  it('sans manque côté acheteur, ou sur une pièce ancienne non figée, rien n’est ajouté', async () => {
    const { manquesDUnePieceEmise } = await import('../rattachement-client')
    expect(manquesDUnePieceEmise(figee, ['Adresse complète émetteur manquante'])).toEqual(['Adresse complète émetteur manquante'])
    expect(manquesDUnePieceEmise({ type: 'facture', acheteurFigeLe: null }, [COURRIEL])).toEqual([COURRIEL])
  })
})

