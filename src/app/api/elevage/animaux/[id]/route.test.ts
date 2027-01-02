import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  placerFiches: vi.fn(),
  ecarterTraitesApresChangementLot: vi.fn(async (): Promise<{ ecartees: string[]; reintegrees: string[] }> => ({ ecartees: [], reintegrees: [] })),
  requireAuthApi: vi.fn(),
  isAssignableAnimalLot: vi.fn(),
  animalFindFirst: vi.fn(),
  animalUpdate: vi.fn(),
  animalFindMany: vi.fn(),
  enregistrerChangementLot: vi.fn(),
  redaterAffectationInitiale: vi.fn(async (): Promise<{ ecartees: string[]; reintegrees: string[] }> => ({ ecartees: [], reintegrees: [] })),
  soinFindMany: vi.fn(),
  especeFindFirst: vi.fn(),
  refusRemiseActif: vi.fn(),
  garantirAttenteViandeFiche: vi.fn(),
}))

// Revue du 2026-12-19 : l'écartement du lait après un changement de lot est
// éprouvé à part (attente-lait) ; ici, seul son appel compte.
vi.mock('@/lib/elevage/attente-lait', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/elevage/attente-lait')>()),
  ecarterTraitesApresChangementLot: mocks.ecarterTraitesApresChangementLot,
}))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock('@/lib/elevage/sortie-animal.server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/elevage/sortie-animal.server')>()),
  refusRemiseActif: mocks.refusRemiseActif,
  garantirAttenteViandeFiche: mocks.garantirAttenteViandeFiche,
}))
vi.mock('@/lib/elevage/animal-lot', async (importOriginal) => ({
  regleAchatInclusLot: (await importOriginal<typeof import('@/lib/elevage/animal-lot')>()).regleAchatInclusLot,
  isAssignableAnimalLot: mocks.isAssignableAnimalLot,
  enregistrerChangementLot: mocks.enregistrerChangementLot,
  redaterAffectationInitiale: mocks.redaterAffectationInitiale,
}))
vi.mock('@/lib/auto-compta', () => ({ createDepenseFromAchatAnimal: vi.fn(), deleteAutoEntry: vi.fn() }))
// Place d'une fiche dans l'effectif du lot : exercée sur PostgreSQL (effectif-au-jour).
vi.mock('@/lib/elevage/effectif-au-jour.server', () => ({
  placerFiches: mocks.placerFiches,
  garderSansDate: async (_tx: unknown, _userId: string, _lots: unknown, ecrire: () => Promise<unknown>) => { await ecrire() },
}))
vi.mock('@/lib/prisma', () => ({
  default: {
    $transaction: (callback: (tx: unknown) => unknown) => callback({
      $executeRaw: vi.fn(),
      // La fiche de référence est relue sous verrou dans la transaction
      // (`lireFicheSousVerrou`) : même fiche que la lecture initiale ici ; les
      // entrelacements sont exercés sur PostgreSQL (attente-viande-routes).
      $queryRaw: vi.fn(),
      animal: { update: mocks.animalUpdate, findFirst: mocks.animalFindFirst },
      venteProduit: { findFirst: vi.fn().mockResolvedValue(null) },
      abattage: { findFirst: vi.fn().mockResolvedValue(null) },
      // Événements que la nouvelle date de naissance pourrait contredire : aucun ici.
      naissanceAnimale: { findFirst: async () => null }, saillie: { findFirst: async () => null }, pesee: { findFirst: async () => null }, soinAnimal: { findFirst: async () => null }, injectionSoin: { findFirst: async () => null },
    }),
    animal: { findFirst: mocks.animalFindFirst, update: mocks.animalUpdate, findMany: mocks.animalFindMany },
    // Ticket cmsoglwee — le GET fusionne les soins du lot de l'animal.
    soinAnimal: { findMany: mocks.soinFindMany },
    // Audit 2026-10-19 — le PUT vérifie que la nouvelle espèce est visible.
    especeAnimale: { findFirst: mocks.especeFindFirst },
  },
}))

import { GET, PATCH, PUT } from './route'
import { ErreurElevage } from '@/lib/elevage/erreurs'

const callPut = (body: object) => PUT(
  new NextRequest('http://localhost/api/elevage/animaux/7', { method: 'PUT', body: JSON.stringify(body) }),
  { params: Promise.resolve({ id: '7' }) }
)

// Ticket cmsoglwee — les soins de LOT n'apparaissaient pas sur la fiche d'un
// animal membre : le GET doit fusionner les soins du lot (marqués viaLot) pour
// que la timeline et l'alerte de délai d'attente les voient.
describe('GET /api/elevage/animaux/[id] — soins du lot fusionnés', () => {
  const callGet = () => GET(
    new NextRequest('http://localhost/api/elevage/animaux/7'),
    { params: Promise.resolve({ id: '7' }) }
  )

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'user-1' } } })
    mocks.soinFindMany.mockResolvedValue([])
  })

  it('fusionne les soins du lot de l’animal, marqués viaLot et triés par date', async () => {
    mocks.animalFindFirst.mockResolvedValue({
      id: 7,
      lotId: 58,
      soins: [{ id: 1, date: new Date('2026-08-01T00:00:00Z'), type: 'Vaccination', fait: true }],
    })
    mocks.soinFindMany.mockResolvedValue([{
      id: 95,
      date: new Date('2026-08-08T00:00:00Z'),
      type: 'Vermifuge',
      produit: 'Dectomax',
      fait: true,
      finAttenteLait: new Date('2026-09-08T00:00:00Z'),
      animalId: null,
      lotId: 58,
    }])

    const response = await callGet()

    expect(response.status).toBe(200)
    const { data } = await response.json()
    expect(mocks.soinFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'user-1', lotId: 58 },
    }))
    expect(data.soins.map((s: { id: number }) => s.id)).toEqual([95, 1])
    expect(data.soins[0].viaLot).toBe(true)
    expect(data.soins[0].finAttenteLait).toBe('2026-09-08T00:00:00.000Z')
    expect(data.soins[1].viaLot).toBeUndefined()
  })

  it('un abattage annulé ne figure pas dans l’historique de l’animal', async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, lotId: null, soins: [] })
    await callGet()
    expect(mocks.animalFindFirst.mock.calls[0][0].include.abattages).toEqual({ where: { annule: false } })
  })

  it('rend tout le carnet : ni l’include ni la fusion ne bornent les soins à 20', async () => {
    const soinsAnimal = Array.from({ length: 25 }, (_, i) => ({
      id: i + 1,
      date: new Date(Date.UTC(2025, 0, i + 1)),
      type: 'Vaccination',
      fait: true,
    }))
    mocks.animalFindFirst.mockResolvedValue({ id: 7, lotId: 58, soins: soinsAnimal })
    mocks.soinFindMany.mockResolvedValue(Array.from({ length: 10 }, (_, i) => ({
      id: 100 + i,
      date: new Date(Date.UTC(2025, 1, i + 1)),
      type: 'Vermifuge',
      fait: true,
      animalId: null,
      lotId: 58,
    })))

    const response = await callGet()

    const include = mocks.animalFindFirst.mock.calls[0][0].include
    expect(include.soins).not.toHaveProperty('take')
    expect(mocks.soinFindMany.mock.calls[0][0]).not.toHaveProperty('take')
    const { data } = await response.json()
    expect(data.soins).toHaveLength(35)
  })

  it('ne requête pas les soins de lot pour un animal sans lot', async () => {
    mocks.animalFindFirst.mockResolvedValue({
      id: 7,
      lotId: null,
      soins: [{ id: 1, date: new Date('2026-08-01T00:00:00Z'), type: 'Vaccination', fait: true }],
    })

    const response = await callGet()

    expect(response.status).toBe(200)
    expect(mocks.soinFindMany).not.toHaveBeenCalled()
    const { data } = await response.json()
    expect(data.soins).toHaveLength(1)
  })
})

describe('affectation d’un lot via PUT /api/elevage/animaux/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'user-1' } } })
    mocks.animalFindFirst.mockResolvedValue({ id: 7, especeAnimaleId: 'ovin' })
    mocks.animalUpdate.mockImplementation(async ({ data }) => ({ id: 7, lotId: data.lotId ?? 42, prixAchat: null }))
    mocks.especeFindFirst.mockResolvedValue({ id: 'caprin' })
  })

  it('PUT : ni sortie avant l’entrée, ni entrée corrigée après la sortie (QA-159)', async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, especeAnimaleId: 'ovin', statut: 'vendu', dateNaissance: new Date('2026-11-02'), dateArrivee: new Date('2026-11-02'), dateSortie: new Date('2026-11-05') })
    for (const [corps, champ] of [[{ dateSortie: '2026-11-01' }, 'dateSortie'], [{ dateArrivee: '2026-11-06' }, 'dateArrivee']] as const) {
      const refus = await callPut(corps)
      expect(refus.status).toBe(400)
      expect(await refus.json()).toMatchObject({ champ, error: expect.stringContaining("précède l'arrivée") })
    }
    expect(mocks.animalUpdate).not.toHaveBeenCalled()
  })

  it("une date d'arrivée corrigée redate l'entrée dans le premier lot, pas une date inchangée (revue du 2026-11-11)", async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, especeAnimaleId: 'ovin', dateArrivee: new Date('2026-11-10') })
    mocks.animalUpdate.mockImplementation(async ({ data }) => ({ id: 7, lotId: 42, prixAchat: null, dateArrivee: data.dateArrivee ?? new Date('2026-11-10') }))
    expect((await callPut({ dateArrivee: '2026-11-01' })).status).toBe(200)
    expect(mocks.redaterAffectationInitiale).toHaveBeenCalledWith(expect.anything(), 'user-1', 7, new Date('2026-11-01'))

    mocks.redaterAffectationInitiale.mockClear()
    expect((await callPut({ dateArrivee: '2026-11-10' })).status).toBe(200)
    expect((await callPut({ nom: 'Blanchette' })).status).toBe(200)
    expect(mocks.redaterAffectationInitiale).not.toHaveBeenCalled()
  })

  it('PUT normalise le sexe, refuse une valeur inconnue et ne passe plus un père sous silence', async () => {
    expect((await callPut({ sexe: 'F' })).status).toBe(200)
    expect(mocks.animalUpdate.mock.calls.at(-1)?.[0].data.sexe).toBe('femelle')

    mocks.animalUpdate.mockClear()
    expect((await callPut({ sexe: 'licorne' })).status).toBe(400)
    expect((await callPut({ pereId: 3 })).status).toBe(400)
    expect(mocks.animalUpdate).not.toHaveBeenCalled()
  })

  it('refuse un lot non assignable avant écriture', async () => {
    mocks.isAssignableAnimalLot.mockResolvedValue(false)

    const response = await callPut({ lotId: 42 })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Lot invalide' })
    expect(mocks.animalUpdate).not.toHaveBeenCalled()
  })

  // Revue du 2026-12-19 : une femelle en temps d'attente lait qui rejoint un
  // lot écarte les traites déjà saisies de ce lot ; une fiche sans changement
  // de lot ne relit rien.
  it('un changement de lot par la fiche relit l’écartement du lait, une fois', async () => {
    mocks.isAssignableAnimalLot.mockResolvedValue(true)
    mocks.animalFindFirst.mockResolvedValue({ id: 7, especeAnimaleId: 'ovin', lotId: 58 })
    expect((await callPut({ lotId: 42 })).status).toBe(200)
    expect(mocks.ecarterTraitesApresChangementLot).toHaveBeenCalledTimes(1)
    expect(mocks.ecarterTraitesApresChangementLot).toHaveBeenCalledWith(expect.anything(), 'user-1', [{ animalId: 7, ancienLotId: 58, nouveauLotId: 42 }], expect.any(Date))

    mocks.ecarterTraitesApresChangementLot.mockClear()
    expect((await callPut({ nom: 'Blanchette' })).status).toBe(200)
    expect(mocks.ecarterTraitesApresChangementLot).not.toHaveBeenCalled()
  })

  it('valide le lot contre l’espèce finale de l’animal', async () => {
    mocks.isAssignableAnimalLot.mockResolvedValue(true)

    await callPut({ lotId: 42, especeAnimaleId: 'caprin' })

    // Nouveau rattachement : le lot doit être actif.
    expect(mocks.isAssignableAnimalLot).toHaveBeenCalledWith('user-1', 42, 'caprin', { lotConserve: false })
    expect(mocks.animalUpdate).toHaveBeenCalled()
  })

  it.each([{}, { lotId: 42 }])('revalide le lot conservé quand seule l’espèce change (%j)', async (extra) => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, lotId: 42, especeAnimaleId: 'ovin', prixAchat: null })
    mocks.isAssignableAnimalLot.mockResolvedValue(false)
    const response = await callPut({ especeAnimaleId: 'caprin', ...extra })
    expect(response.status).toBe(400)
    expect(mocks.isAssignableAnimalLot).toHaveBeenCalledWith('user-1', 42, 'caprin', { lotConserve: true })
    expect(mocks.animalUpdate).not.toHaveBeenCalled()
  })

  it('corrige l’espèce d’un animal resté dans son lot, même réformé, si l’espèce reste compatible (relecture PR #47)', async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, lotId: 42, especeAnimaleId: 'chevres_alpines', prixAchat: null })
    mocks.especeFindFirst.mockResolvedValue({ id: 'chevre_saanen' })
    mocks.isAssignableAnimalLot.mockResolvedValue(true)
    const response = await callPut({ especeAnimaleId: 'chevre_saanen' })
    expect(response.status).toBe(200)
    expect(mocks.isAssignableAnimalLot).toHaveBeenCalledWith('user-1', 42, 'chevre_saanen', { lotConserve: true })
    expect(mocks.animalUpdate).toHaveBeenCalled()
  })

  it('permet de corriger une note sans revalider le lot et le profil inchangés', async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, lotId: 42, especeAnimaleId: 'ovin', prixAchat: null })
    const response = await callPut({ lotId: 42, especeAnimaleId: 'ovin', notes: 'Observation corrigée' })
    expect(response.status).toBe(200)
    expect(mocks.isAssignableAnimalLot).not.toHaveBeenCalled()
  })

  it('refuse une espèce privée d’un autre compte en nommant le champ', async () => {
    mocks.especeFindFirst.mockResolvedValueOnce(null)

    const response = await callPut({ especeAnimaleId: 'espece-privee-autre' })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Espèce animale invalide', champ: 'especeAnimaleId' })
    expect(mocks.animalUpdate).not.toHaveBeenCalled()
  })

  // Le contrôle convertit avec `Number`, l'écriture convertissait avec
  // `parseInt` : « 1e3 » passait pour le lot inchangé 1000 et s'écrivait 1.
  it('écrit le lot validé, jamais une seconde conversion', async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, especeAnimaleId: 'ovin', lotId: 1000 })

    const response = await callPut({ lotId: '1e3' })

    expect(response.status).toBe(200)
    expect(mocks.animalUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ lotId: 1000 }) }))
  })

  it('permet le détachement sans rechercher de lot', async () => {
    await callPut({ lotId: null })

    expect(mocks.isAssignableAnimalLot).not.toHaveBeenCalled()
    expect(mocks.animalUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ lotId: null }) }))
  })

  it('ne revalide pas un lot inchangé (animal déjà dans un lot devenu inactif)', async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, especeAnimaleId: 'ovin', lotId: 42 })
    mocks.isAssignableAnimalLot.mockResolvedValue(false)

    const response = await callPut({ lotId: 42, poidsActuel: 55 })

    expect(response.status).toBe(200)
    expect(mocks.isAssignableAnimalLot).not.toHaveBeenCalled()
    expect(mocks.animalUpdate).toHaveBeenCalled()
  })
})

// Ticket cmud1e386 — chèvre morte remise « actif » par l'assistant pour saisir
// ses petits oubliés : elle gardait sa date de mort. Et la saisie des petits
// d'une mère sortie doit être possible avant sa sortie, jamais après.
describe('sorties et filiation — /api/elevage/animaux/[id]', () => {
  const callPatch = (body: object) => PATCH(
    new NextRequest('http://localhost/api/elevage/animaux/7', { method: 'PATCH', body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: '7' }) }
  )

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: 'user-1' } } })
    mocks.animalFindMany.mockResolvedValue([])
    mocks.animalUpdate.mockImplementation(async ({ data }) => ({ id: 7, ...data }))
  })

  it("efface date, cause et motif de sortie quand l'animal redevient actif", async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, statut: 'mort', dateSortie: new Date('2026-03-15') })

    const response = await callPatch({ statut: 'actif' })

    expect(response.status).toBe(200)
    expect(mocks.animalUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ statut: 'actif', dateSortie: null, causeSortie: null, motifSortie: null }),
    }))
  })

  it('refuse (409) de réactiver un animal sorti par une vente ou un abattage toujours actif', async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, statut: 'vendu', dateSortie: new Date('2026-03-15') })
    mocks.refusRemiseActif.mockResolvedValueOnce('Cet animal est sorti par une vente toujours active')

    const response = await callPatch({ statut: 'actif' })

    expect(response.status).toBe(409)
    expect((await response.json()).code).toBe('SORTIE_ACTIVE')
    expect(mocks.refusRemiseActif).toHaveBeenCalledWith(expect.anything(), 'user-1', 7)
    expect(mocks.animalUpdate).not.toHaveBeenCalled()
  })

  it('refuse (409) quand la garde d’attente viande, évaluée dans la transaction sur l’état final, lève son refus', async () => {
    const existante = { id: 7, statut: 'actif', dateSortie: null }
    mocks.animalFindFirst.mockResolvedValue(existante)
    mocks.garantirAttenteViandeFiche.mockRejectedValueOnce(new ErreurElevage(
      "Abattage interdit : animal en temps d'attente vétérinaire", 409, 'ATTENTE_VIANDE_ACTIVE',
      "Traitement(s) : Antibiotique (jusqu'au 25/11/2026 inclus).",
    ))

    const response = await callPatch({ statut: 'abattu', dateSortie: '2026-11-20' })

    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({
      error: "Abattage interdit : animal en temps d'attente vétérinaire",
      code: 'ATTENTE_VIANDE_ACTIVE',
      details: "Traitement(s) : Antibiotique (jusqu'au 25/11/2026 inclus).",
    })
    // Après l'écriture de la fiche : la garde juge l'état final, la transaction annule.
    expect(mocks.garantirAttenteViandeFiche).toHaveBeenCalledWith(expect.anything(), 'user-1', existante)
    expect(mocks.animalUpdate.mock.invocationCallOrder[0]).toBeLessThan(mocks.garantirAttenteViandeFiche.mock.invocationCallOrder[0])
  })

  it('garde la date fournie lors d’un décès', async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, statut: 'actif', dateSortie: null })

    await callPatch({ statut: 'mort', dateSortie: '2026-03-15', causeSortie: 'Mort' })

    const data = mocks.animalUpdate.mock.calls[0][0].data
    expect(data.dateSortie).toEqual(new Date('2026-03-15'))
    expect(data.causeSortie).toBe('Mort')
  })

  it("refuse (422) un décès, un abattage ou une vente datés d'avance, mais laisse noter la vente à la limite du délai (FB-Z6ZX12)", async ({ onTestFinished }) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 1, 0, 30) })
    onTestFinished(() => { vi.useRealTimers() })
    mocks.animalFindFirst.mockResolvedValue({ id: 7, statut: 'actif', dateSortie: null, dateArrivee: new Date('2026-01-10'), notes: null })
    // Marge Outre-mer du serveur : J+1 pour le décès, J+2 pour la vente.
    const apresDemain = '2027-01-03'

    const refus = await callPatch({ statut: 'mort', dateSortie: apresDemain, causeSortie: 'Mort' })
    expect(refus.status).toBe(422)
    expect((await refus.json()).error).toContain("au plus tard aujourd'hui")
    expect((await callPatch({ statut: 'abattu', dateSortie: apresDemain, causeSortie: 'Abattage' })).status).toBe(422)
    expect((await callPatch({ statut: 'vendu', dateSortie: '2027-01-04', causeSortie: 'Vente' })).status).toBe(422)
    expect(mocks.animalUpdate).not.toHaveBeenCalled()

    expect((await callPatch({ statut: 'vendu', dateSortie: apresDemain, causeSortie: 'Vente' })).status).toBe(200)
  })

  it("refuse (422) un décès daté avant l'arrivée de l'animal, sans rien écrire (D278)", async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, statut: 'actif', dateSortie: null, dateArrivee: new Date('2026-03-20'), notes: null })

    const response = await callPatch({ statut: 'mort', dateSortie: '2026-03-15', causeSortie: 'Mort' })

    expect(response.status).toBe(422)
    expect((await response.json()).error).toContain("précède l'arrivée")
    expect(mocks.animalUpdate).not.toHaveBeenCalled()
  })

  it("ajoute la note du décès à la note relue sous verrou, et ignore l'ancien champ notes (D279)", async () => {
    mocks.animalFindFirst.mockResolvedValue({ id: 7, statut: 'actif', dateSortie: null, dateArrivee: new Date('2026-01-10'), notes: 'Achetée au marché' })

    await callPatch({ statut: 'mort', dateSortie: '2026-03-15', causeSortie: 'Mort', noteSortie: 'Décès 15/03/2026 (Mort) : entérotoxémie', notes: 'réécriture périmée' })

    expect(mocks.animalUpdate.mock.calls[0][0].data.notes).toBe('Achetée au marché\nDécès 15/03/2026 (Mort) : entérotoxémie')
  })

  it('accepte une mère morte pour un petit né avant sa mort', async () => {
    mocks.animalFindFirst
      .mockResolvedValueOnce({ id: 7, especeAnimaleId: 'caprin', dateNaissance: null })
      .mockResolvedValueOnce({ id: 410, statut: 'mort', dateSortie: new Date('2026-03-15') })

    const response = await callPut({ mereId: 410, dateNaissance: '2025-03-08' })

    expect(response.status).toBe(200)
    expect(mocks.animalUpdate).toHaveBeenCalled()
  })

  it('refuse une mère morte avant la naissance du petit', async () => {
    mocks.animalFindFirst
      .mockResolvedValueOnce({ id: 7, especeAnimaleId: 'caprin', dateNaissance: null })
      .mockResolvedValueOnce({ id: 410, statut: 'mort', dateSortie: new Date('2026-03-15') })

    const response = await callPut({ mereId: 410, dateNaissance: '2026-04-02' })

    expect(response.status).toBe(400)
    expect((await response.json()).error).toBe(
      'Filiation impossible : la mère proposée est morte le 15/03/2026, avant cette naissance (02/04/2026)',
    )
    expect(mocks.animalUpdate).not.toHaveBeenCalled()
  })
})
