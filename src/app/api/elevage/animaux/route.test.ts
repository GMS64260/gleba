import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  placerFiches: vi.fn(),
  ecarterTraitesApresChangementLot: vi.fn(async (): Promise<{ ecartees: string[]; reintegrees: string[] }> => ({ ecartees: [], reintegrees: [] })),
  requireAuthApi: vi.fn(),
  isAssignableAnimalLot: vi.fn(),
  especeFindUnique: vi.fn(),
  especeFindFirst: vi.fn(),
  raceFindFirst: vi.fn(),
  animalFindFirst: vi.fn(),
  animalFindMany: vi.fn(),
  animalCreate: vi.fn(),
  animalUpdate: vi.fn(),
  enregistrerChangementLot: vi.fn(),
  redaterAffectationInitiale: vi.fn(async (): Promise<{ ecartees: string[]; reintegrees: string[] }> => ({ ecartees: [], reintegrees: [] })),
  exploitationFindUnique: vi.fn(),
  lotAnimauxFindFirst: vi.fn(),
}))

// Revue du 2026-12-19 : l'écartement du lait après un changement de lot est
// éprouvé à part (attente-lait) ; ici, seul son appel compte.
vi.mock('@/lib/elevage/attente-lait', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/elevage/attente-lait')>()),
  ecarterTraitesApresChangementLot: mocks.ecarterTraitesApresChangementLot,
}))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/elevage/animal-lot', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/elevage/animal-lot')>()),
  isAssignableAnimalLot: mocks.isAssignableAnimalLot,
  enregistrerChangementLot: mocks.enregistrerChangementLot,
  redaterAffectationInitiale: mocks.redaterAffectationInitiale,
}))
vi.mock('@/lib/auto-compta', () => ({ createDepenseFromAchatAnimal: vi.fn() }))
// Place d'une fiche dans l'effectif du lot : exercée sur PostgreSQL (effectif-au-jour).
vi.mock('@/lib/elevage/effectif-au-jour.server', () => ({
  placerFiches: mocks.placerFiches,
  garderSansDate: async (_tx: unknown, _userId: string, _lots: unknown, ecrire: () => Promise<unknown>) => { await ecrire() },
}))
// La garde d'attente viande relit la fiche en base : exercée sur PostgreSQL
// (attente-viande-routes.integration.test.ts), neutralisée ici.
vi.mock('@/lib/elevage/sortie-animal.server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/elevage/sortie-animal.server')>()),
  garantirAttenteViandeFiche: vi.fn(),
}))
vi.mock('@/lib/prisma', () => ({
  default: {
    $transaction: (callback: (tx: unknown) => unknown) => callback({
      $executeRaw: vi.fn(),
      // La fiche de référence est relue sous verrou dans la transaction
      // (`lireFicheSousVerrou`) : même fiche que la lecture initiale ici ; les
      // entrelacements sont exercés sur PostgreSQL (attente-viande-routes).
      $queryRaw: vi.fn(),
      animal: { create: mocks.animalCreate, update: mocks.animalUpdate, findFirst: mocks.animalFindFirst },
      venteProduit: { findFirst: vi.fn().mockResolvedValue(null) },
      abattage: { findFirst: vi.fn().mockResolvedValue(null) },
      // Événements que la nouvelle date de naissance pourrait contredire : aucun ici.
      naissanceAnimale: { findFirst: async () => null }, saillie: { findFirst: async () => null }, pesee: { findFirst: async () => null }, soinAnimal: { findFirst: async () => null }, injectionSoin: { findFirst: async () => null },
      // Productions notées avant une arrivée repoussée : aucune ici.
      productionOeuf: { findMany: async () => [] }, collecteLait: { findMany: async () => [] }, productionRuche: { findMany: async () => [] }, consommationAliment: { findMany: async () => [] },
    }),
    especeAnimale: { findUnique: mocks.especeFindUnique, findFirst: mocks.especeFindFirst },
    raceAnimale: { findFirst: mocks.raceFindFirst },
    exploitation: { findUnique: mocks.exploitationFindUnique },
    animal: {
      findFirst: mocks.animalFindFirst,
      findMany: mocks.animalFindMany,
      create: mocks.animalCreate,
      update: mocks.animalUpdate,
    },
    lotAnimaux: { findFirst: mocks.lotAnimauxFindFirst },
  },
}))

import { PATCH, POST } from './route'

const request = (method: string, body: object) => new NextRequest('http://localhost/api/elevage/animaux', {
  method,
  body: JSON.stringify(body),
  headers: { 'content-type': 'application/json' },
})

describe('affectation d’un lot via /api/elevage/animaux', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'user-1' } } })
    mocks.especeFindUnique.mockResolvedValue({ id: 'ovin' })
    mocks.especeFindFirst.mockResolvedValue({ id: 'brebis_solognote' })
    mocks.raceFindFirst.mockResolvedValue({ id: 'race-lacaune', nom: 'Lacaune' })
    mocks.animalFindFirst.mockResolvedValue({ id: 7, especeAnimaleId: 'ovin' })
    mocks.animalCreate.mockResolvedValue({ id: 7, lotId: 42, prixAchat: null, createdAt: new Date(), dateArrivee: new Date(), statutSanitaire: [] })
    mocks.animalUpdate.mockImplementation(async ({ data }) => ({ id: 7, lotId: data.lotId ?? 42, prixAchat: null }))
    mocks.exploitationFindUnique.mockResolvedValue({ numeroEde: "EDE-TEST" })
  })

  it.each([
    ['POST', () => POST(request('POST', { especeAnimaleId: 'ovin', lotId: 42 }))],
    ['PATCH', () => PATCH(request('PATCH', { id: 7, lotId: 42 }))],
  ])('%s refuse avant écriture un lot non assignable avec une erreur non attribuable', async (_method, call) => {
    mocks.isAssignableAnimalLot.mockResolvedValue(false)

    const response = await call()

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Lot invalide' })
    expect(mocks.animalCreate).not.toHaveBeenCalled()
    expect(mocks.animalUpdate).not.toHaveBeenCalled()
  })

  it('POST refuse (409) un identifiant officiel déjà porté par une fiche du compte, sauf confirmation', async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 3, nom: 'Blanchette', statut: 'actif' })

    const refus = await POST(request('POST', { especeAnimaleId: 'ovin', identifiant: ' FR12345678901 ' }))
    expect(refus.status).toBe(409)
    expect(await refus.json()).toMatchObject({ code: 'IDENTIFIANT_DEJA_UTILISE', champ: 'identifiant', animalId: 3 })
    expect(mocks.animalFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'user-1', identifiant: { equals: 'FR12345678901', mode: 'insensitive' } },
    }))
    expect(mocks.animalCreate).not.toHaveBeenCalled()

    const confirme = await POST(request('POST', { especeAnimaleId: 'ovin', identifiant: 'FR12345678901', confirmerDoublonIdentifiant: true }))
    expect(confirme.status).toBe(201)
    expect(mocks.animalCreate).toHaveBeenCalledTimes(1)
  })

  it('POST crée un bovin sans EDE avec les deux avertissements réglementaires (FRONT-09)', async () => {
    mocks.exploitationFindUnique.mockResolvedValue({ numeroEde: null })
    mocks.animalCreate.mockResolvedValue({
      id: 9, lotId: null, prixAchat: null, createdAt: new Date(),
      dateArrivee: new Date(), statutSanitaire: [],
    })

    const response = await POST(request('POST', { especeAnimaleId: 'bovin', nom: 'Bovine fictive' }))
    const payload = await response.json()

    expect(response.status).toBe(201)
    expect(payload.warning).toContain('Numéro EDE non renseigné')
    expect(payload.warning).toContain('Statut sanitaire inconnu')
    expect(mocks.exploitationFindUnique).toHaveBeenCalledWith({
      where: { userId: 'user-1' }, select: { numeroEde: true },
    })
  })

  it('POST refuse un BDNI invalide en nommant le champ identifiant', async () => {
    const response = await POST(request('POST', {
      especeAnimaleId: 'bovin', typeIdentifiant: 'BDNI bovin', identifiant: 'FICTIF-INVALIDE',
    }))

    expect(response.status).toBe(400)
    expect((await response.json()).details.fieldErrors).toEqual({
      identifiant: ['Identifiant invalide pour le type sélectionné'],
    })
    expect(mocks.animalCreate).not.toHaveBeenCalled()
  })

  it('POST permet un identifiant auxiliaire sans imposer un numéro réglementaire', async () => {
    mocks.animalFindFirst.mockResolvedValue(null)
    const response = await POST(request('POST', {
      especeAnimaleId: 'bovin', typeIdentifiant: 'Auxiliaire éleveur', identifiant: 'FICTIF-001',
    }))

    expect(response.status).toBe(201)
    expect(mocks.animalCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ typeIdentifiant: 'Auxiliaire éleveur', identifiant: 'FICTIF-001' }),
    }))
  })

  it('POST accepte un lot assignable', async () => {
    mocks.isAssignableAnimalLot.mockResolvedValue(true)

    expect((await POST(request('POST', { especeAnimaleId: 'ovin', lotId: 42 }))).status).toBe(201)
    expect(mocks.animalCreate).toHaveBeenCalled()
  })

  // QA cmsw8xwgi (2026-08-16) — prix individuel + lot déjà porteur d'un prix :
  // la création était refusée en 400 derrière une case invisible du
  // formulaire et la fiche saisie était perdue. À la création, la ventilation
  // informative est désormais forcée (prix marqué inclus dans le lot, donc
  // jamais compté deux fois) au lieu de rejeter.
  it('POST force « prix inclus dans le lot » quand le lot porte déjà un prix d’achat', async () => {
    mocks.isAssignableAnimalLot.mockResolvedValue(true)
    mocks.lotAnimauxFindFirst.mockResolvedValue({ prixAchatTotal: 50 })

    const response = await POST(request('POST', {
      especeAnimaleId: 'ovin',
      lotId: 42,
      prixAchat: 25,
    }))

    expect(response.status).toBe(201)
    expect(mocks.animalCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ prixAchat: 25, prixAchatInclusDansLot: true }),
    }))
  })

  it('POST conserve un prix individuel hors lot sans le marquer inclus', async () => {
    mocks.isAssignableAnimalLot.mockResolvedValue(true)
    mocks.lotAnimauxFindFirst.mockResolvedValue({ prixAchatTotal: null })

    const response = await POST(request('POST', {
      especeAnimaleId: 'ovin',
      lotId: 42,
      prixAchat: 25,
    }))

    expect(response.status).toBe(201)
    expect(mocks.animalCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ prixAchat: 25, prixAchatInclusDansLot: false }),
    }))
  })

  // QA cmv3ik186 / cmv3ikt5l (2026-10-11) — corps tel que l'écran Animaux
  // (AnimauxTab, handleSubmit) l'envoie pour « Agnelle A3 1011 » : date de
  // naissance la veille de l'arrivée, prix d'achat 0, lot choisi. La date et
  // le 0 se perdaient côté écran ; la route doit les écrire tels quels.
  const corpsEcranAnimaux = {
    especeAnimaleId: 'brebis_solognote',
    identifiant: null,
    typeIdentifiant: null,
    nom: 'Agnelle A3 1011',
    raceAnimaleId: null,
    raceHistorique: '',
    orientationProduction: null,
    sexe: 'femelle',
    dateNaissance: '2026-10-10',
    dateArrivee: '2026-10-11',
    provenance: null,
    nExploitationOrigine: null,
    statutSanitaire: [],
    prixAchat: 0,
    prixAchatInclusDansLot: false,
    poidsActuel: null,
    notes: '',
    lotId: 42,
    parcelleGeoId: null,
    mereId: null,
    pereId: null,
    pereIdentifiant: null,
    mereIdentifiant: null,
  }

  it('POST écrit la date de naissance et un prix d’achat à 0 envoyés par l’écran', async () => {
    mocks.isAssignableAnimalLot.mockResolvedValue(true)

    const response = await POST(request('POST', { ...corpsEcranAnimaux, statut: 'actif' }))

    expect(response.status).toBe(201)
    expect(mocks.animalCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        dateNaissance: new Date('2026-10-10'),
        prixAchat: 0,
        prixAchatInclusDansLot: false,
      }),
    }))
  })

  // Revue du 2026-12-19 : un changement de lot par la liste relit
  // l'écartement du lait des traites déjà saisies.
  it('PATCH d’un changement de lot relit l’écartement du lait, une fois', async () => {
    mocks.isAssignableAnimalLot.mockResolvedValue(true)
    mocks.animalFindFirst.mockResolvedValue({ id: 7, especeAnimaleId: 'ovin', lotId: 58, prixAchat: null, prixAchatInclusDansLot: false, parcelleGeoId: null })
    expect((await PATCH(request('PATCH', { id: 7, lotId: 42 }))).status).toBe(200)
    expect(mocks.ecarterTraitesApresChangementLot).toHaveBeenCalledTimes(1)
    expect(mocks.ecarterTraitesApresChangementLot).toHaveBeenCalledWith(expect.anything(), 'user-1', [{ animalId: 7, ancienLotId: 58, nouveauLotId: 42 }], expect.any(Date))
  })

  it('PATCH de « Modifier » conserve un prix d’achat à 0 au lieu de l’effacer', async () => {
    mocks.isAssignableAnimalLot.mockResolvedValue(true)
    mocks.animalFindFirst.mockResolvedValue({ id: 7, especeAnimaleId: 'brebis_solognote', lotId: 42, prixAchat: 0, prixAchatInclusDansLot: false, parcelleGeoId: null })

    const response = await PATCH(request('PATCH', { id: 7, ...corpsEcranAnimaux }))

    expect(response.status).toBe(200)
    expect(mocks.animalUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ prixAchat: 0, dateNaissance: new Date('2026-10-10') }),
    }))
  })

  it('POST refuse une arrivée antérieure à la naissance, et accepte le jour même (D220)', async () => {
    mocks.isAssignableAnimalLot.mockResolvedValue(true)

    const refus = await POST(request('POST', { ...corpsEcranAnimaux, statut: 'actif', dateNaissance: '2026-11-20', dateArrivee: '2026-11-19' }))
    expect(refus.status).toBe(400)
    expect(await refus.json()).toMatchObject({ champ: 'dateArrivee', error: expect.stringContaining('précède la naissance') })
    expect(mocks.animalCreate).not.toHaveBeenCalled()

    const accepte = await POST(request('POST', { ...corpsEcranAnimaux, statut: 'actif', dateNaissance: '2026-11-20', dateArrivee: '2026-11-20' }))
    expect(accepte.status).toBe(201)
  })

  it('PATCH compare la date envoyée à celle de la fiche, et laisse modifier une fiche déjà incohérente', async () => {
    const fiche = { id: 7, especeAnimaleId: 'brebis_solognote', lotId: null, prixAchat: null, prixAchatInclusDansLot: false, parcelleGeoId: null,
      dateNaissance: new Date('2026-11-20T00:00:00Z'), dateArrivee: new Date('2026-11-25T00:00:00Z') }
    mocks.animalFindFirst.mockResolvedValue(fiche)

    const refus = await PATCH(request('PATCH', { id: 7, dateArrivee: '2026-11-19' }))
    expect(refus.status).toBe(400)
    expect(mocks.animalUpdate).not.toHaveBeenCalled()

    mocks.animalFindFirst.mockResolvedValue({ ...fiche, dateArrivee: new Date('2026-11-19T00:00:00Z') })
    // L'écran renvoie ses deux dates, inchangées, avec le champ corrigé.
    expect((await PATCH(request('PATCH', { id: 7, nom: 'Renommée', dateNaissance: '2026-11-20', dateArrivee: '2026-11-19' }))).status).toBe(200)
    // Changer l'une des deux dates sans lever l'incohérence reste refusé.
    expect((await PATCH(request('PATCH', { id: 7, dateNaissance: '2026-11-21', dateArrivee: '2026-11-19' }))).status).toBe(400)
  })

  it.each([
    ['vendu', 3, 1], ['abattu', 2, 1], ['mort', 2, 1],
  ])('PATCH refuse une sortie « %s » datée trop loin (J+%i), et laisse passer J+%i', async (statut, loin, permis) => {
    const jour = (k: number) => { const d = new Date(); d.setDate(d.getDate() + k); return d.toLocaleDateString('sv') }
    const fiche = { id: 7, especeAnimaleId: 'brebis_solognote', lotId: null, prixAchat: null, prixAchatInclusDansLot: false, parcelleGeoId: null, statut: 'actif', dateSortie: null as Date | null }
    mocks.animalFindFirst.mockResolvedValue(fiche)
    const refus = await PATCH(request('PATCH', { id: 7, statut, dateSortie: jour(loin) }))
    expect(refus.status).toBe(422)
    expect(await refus.json()).toMatchObject({ champ: 'dateSortie' })
    expect(mocks.animalUpdate).not.toHaveBeenCalled()
    expect((await PATCH(request('PATCH', { id: 7, statut, dateSortie: jour(permis) }))).status).toBe(200)

    // Une fiche déjà datée plus loin reste modifiable tant que son jour ne change pas.
    mocks.animalFindFirst.mockResolvedValue({ ...fiche, statut, dateSortie: new Date(`${jour(loin)}T00:00:00Z`) })
    expect((await PATCH(request('PATCH', { id: 7, notes: 'Relue', statut, dateSortie: jour(loin) }))).status).toBe(200)
  })

  it('PATCH accepte un lot assignable et permet le détachement', async () => {
    mocks.isAssignableAnimalLot.mockResolvedValue(true)
    await PATCH(request('PATCH', { id: 7, lotId: 42 }))
    expect(mocks.animalUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ lotId: 42 }) }))

    await PATCH(request('PATCH', { id: 7, lotId: null }))
    expect(mocks.animalUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ lotId: null }) }))
  })

  it('PATCH ne revalide pas un lot inchangé (animal déjà dans un lot devenu inactif)', async () => {
    // L'animal est déjà rattaché au lot 42 ; ce lot n'est plus assignable
    // (terminé). Rééditer l'animal sans changer de lot doit rester possible.
    mocks.animalFindFirst.mockResolvedValue({ id: 7, especeAnimaleId: 'ovin', lotId: 42 })
    mocks.isAssignableAnimalLot.mockResolvedValue(false)

    const response = await PATCH(request('PATCH', { id: 7, lotId: 42, poidsActuel: 55 }))

    expect(response.status).toBe(200)
    expect(mocks.isAssignableAnimalLot).not.toHaveBeenCalled()
    expect(mocks.animalUpdate).toHaveBeenCalled()
  })

  it('PATCH contrôle la seule compatibilité d’un lot conservé quand l’espèce change (relecture PR #47)', async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, especeAnimaleId: 'brebis_merinos_arles', lotId: 42 })
    mocks.isAssignableAnimalLot.mockResolvedValue(true)

    const response = await PATCH(request('PATCH', { id: 7, especeAnimaleId: 'brebis_solognote' }))

    expect(response.status).toBe(200)
    expect(mocks.isAssignableAnimalLot).toHaveBeenCalledWith('user-1', 42, 'brebis_solognote', { lotConserve: true })
  })

  it('PATCH applique le nouveau type de brebis au lieu de l’ignorer', async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, especeAnimaleId: 'brebis_merinos_arles', lotId: null })

    const response = await PATCH(request('PATCH', { id: 7, especeAnimaleId: 'brebis_solognote' }))

    expect(response.status).toBe(200)
    expect(mocks.animalUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ especeAnimaleId: 'brebis_solognote' }),
    }))
  })

  // Audit 2026-10-19 — le contrôle convertissait avec `Number`, l'écriture
  // avec `parseInt` : « 1e3 » passait le contrôle comme le lot inchangé 1000
  // et s'écrivait 1, le lot d'un autre compte.
  it('PATCH écrit le lot validé, jamais une seconde conversion', async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, especeAnimaleId: 'ovin', lotId: 1000 })

    const response = await PATCH(request('PATCH', { id: 7, lotId: '1e3' }))

    expect(response.status).toBe(200)
    const data = mocks.animalUpdate.mock.calls.at(-1)?.[0]?.data
    expect(data.lotId).toBe(1000)
  })

  it('PATCH refuse une espèce privée d’un autre compte en nommant le champ', async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, especeAnimaleId: 'ovin', lotId: null })
    mocks.especeFindFirst.mockResolvedValueOnce(null)

    const response = await PATCH(request('PATCH', { id: 7, especeAnimaleId: 'espece-privee-autre' }))

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Espèce animale invalide', champ: 'especeAnimaleId' })
    expect(mocks.animalUpdate).not.toHaveBeenCalled()
  })

  it('PATCH enregistre une fiche dont l’espèce et la race, inchangées, ne sont plus partagées', async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, especeAnimaleId: 'profil-retire', raceAnimaleId: 'race-retiree', lotId: null })
    // Le profil n'est plus visible du compte : tout contrôle d'accès échouerait.
    mocks.especeFindFirst.mockResolvedValue(null)
    mocks.especeFindUnique.mockResolvedValue(null)

    const response = await PATCH(request('PATCH', { id: 7, especeAnimaleId: 'profil-retire', raceAnimaleId: 'race-retiree', notes: 'pesée du jour' }))

    expect(response.status).toBe(200)
    // La race conservée est relue sans filtre de visibilité.
    expect(mocks.raceFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'race-retiree', especeAnimaleId: 'profil-retire' },
    }))
    expect(mocks.animalUpdate).toHaveBeenCalled()
  })

  it('PATCH redate l’entrée dans le premier lot quand la date d’arrivée est corrigée', async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, especeAnimaleId: 'ovin', lotId: 42, dateArrivee: new Date('2026-11-09') })

    expect((await PATCH(request('PATCH', { id: 7, dateArrivee: '2026-10-15' }))).status).toBe(200)
    expect(mocks.redaterAffectationInitiale).toHaveBeenCalledWith(expect.anything(), 'user-1', 7, new Date('2026-10-15'))

    // Date renvoyée inchangée par le formulaire : rien à redater.
    mocks.redaterAffectationInitiale.mockClear()
    expect((await PATCH(request('PATCH', { id: 7, dateArrivee: '2026-11-09', notes: 'x' }))).status).toBe(200)
    expect(mocks.redaterAffectationInitiale).not.toHaveBeenCalled()
  })

  it('persiste séparément orientation et race validée', async () => {
    const response = await PATCH(request('PATCH', { id: 7, orientationProduction: 'lait', raceAnimaleId: 'race-lacaune' }))
    expect(response.status).toBe(200)
    expect(mocks.raceFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ especeAnimaleId: 'ovin' }) }))
    expect(mocks.animalUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ orientationProduction: 'lait', raceAnimaleId: 'race-lacaune', race: 'Lacaune' }),
    }))
  })

  it('refuse une orientation inconnue avant écriture', async () => {
    const response = await PATCH(request('PATCH', { id: 7, orientationProduction: 'oeufs' }))
    expect(response.status).toBe(400)
    expect(mocks.animalUpdate).not.toHaveBeenCalled()
  })

  it('ne remappe ni n’efface une race historique quand le champ est omis', async () => {
    await PATCH(request('PATCH', { id: 7, orientationProduction: 'laine' }))
    const data = mocks.animalUpdate.mock.calls.at(-1)?.[0]?.data
    expect(data).not.toHaveProperty('raceAnimaleId')
    expect(data).not.toHaveProperty('race')
  })
})

// Ticket cmsoevxrj — durcissement généalogie : en complément de la garde
// anti-cycle, un parent né APRÈS l'enfant est refusé en 400 avec un message
// clair, uniquement quand les deux dates de naissance sont connues.
describe('vraisemblance des dates de filiation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'user-1' } } })
    mocks.especeFindUnique.mockResolvedValue({ id: 'ovin' })
    // Espèce visible du compte (`especeAnimaleAccessible`, POST comme PATCH).
    mocks.especeFindFirst.mockResolvedValue({ id: 'ovin' })
    mocks.isAssignableAnimalLot.mockResolvedValue(true)
    mocks.animalFindMany.mockResolvedValue([]) // pas d'ascendance → pas de cycle
    mocks.animalCreate.mockResolvedValue({ id: 8, lotId: null, prixAchat: null, createdAt: new Date(), dateArrivee: new Date(), statutSanitaire: [] })
    mocks.animalUpdate.mockResolvedValue({ id: 7, lotId: null, prixAchat: null })
    mocks.exploitationFindUnique.mockResolvedValue({ numeroEde: 'EDE-TEST' })
  })

  it('PATCH refuse un père né après l’animal', async () => {
    mocks.animalFindFirst
      .mockResolvedValueOnce({ id: 7, especeAnimaleId: 'ovin', lotId: null, dateNaissance: new Date('2024-03-01') }) // existing
      .mockResolvedValueOnce({ id: 9, dateNaissance: new Date('2025-01-10') }) // père proposé

    const response = await PATCH(request('PATCH', { id: 7, pereId: 9 }))

    expect(response.status).toBe(400)
    expect((await response.json()).error).toBe(
      'Filiation impossible : le père proposé est né le 10/01/2025, après la naissance de cet animal (01/03/2024)',
    )
    expect(mocks.animalUpdate).not.toHaveBeenCalled()
  })

  it('PATCH évalue la vraisemblance avec la dateNaissance envoyée dans le même PATCH', async () => {
    // En base l'enfant est né avant le parent, mais le PATCH corrige sa date
    // de naissance : c'est la date CIBLE qui compte.
    mocks.animalFindFirst
      .mockResolvedValueOnce({ id: 7, especeAnimaleId: 'ovin', lotId: null, dateNaissance: new Date('2023-01-01') })
      .mockResolvedValueOnce({ id: 9, dateNaissance: new Date('2024-06-01') })

    const response = await PATCH(request('PATCH', { id: 7, pereId: 9, dateNaissance: '2024-05-01' }))

    expect(response.status).toBe(400)
    expect(mocks.animalUpdate).not.toHaveBeenCalled()
  })

  it('PATCH accepte un parent né avant l’animal', async () => {
    mocks.animalFindFirst
      .mockResolvedValueOnce({ id: 7, especeAnimaleId: 'ovin', lotId: null, dateNaissance: new Date('2024-03-01') })
      .mockResolvedValueOnce({ id: 9, dateNaissance: new Date('2022-02-15') })

    const response = await PATCH(request('PATCH', { id: 7, pereId: 9 }))

    expect(response.status).toBe(200)
    expect(mocks.animalUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ pereId: 9 }),
    }))
  })

  it('PATCH ne bloque pas quand une des deux dates est inconnue', async () => {
    mocks.animalFindFirst
      .mockResolvedValueOnce({ id: 7, especeAnimaleId: 'ovin', lotId: null, dateNaissance: null })
      .mockResolvedValueOnce({ id: 9, dateNaissance: new Date('2025-01-10') })

    const response = await PATCH(request('PATCH', { id: 7, pereId: 9 }))

    expect(response.status).toBe(200)
    expect(mocks.animalUpdate).toHaveBeenCalled()
  })

  it('POST refuse une mère née après le nouvel animal', async () => {
    mocks.animalFindFirst.mockResolvedValueOnce({ id: 5, dateNaissance: new Date('2025-01-10') }) // mère proposée

    const response = await POST(request('POST', { especeAnimaleId: 'ovin', mereId: 5, dateNaissance: '2024-03-01' }))

    expect(response.status).toBe(400)
    expect((await response.json()).error).toBe(
      'Filiation impossible : la mère proposée est née le 10/01/2025, après la naissance de cet animal (01/03/2024)',
    )
    expect(mocks.animalCreate).not.toHaveBeenCalled()
  })
})
