import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  naissanceFindMany: vi.fn(),
  naissanceAggregate: vi.fn(),
  naissanceFindFirst: vi.fn(),
  naissanceUpdate: vi.fn(),
  petitDeleteMany: vi.fn(),
  petitCreateMany: vi.fn(),
  mereFindFirst: vi.fn(),
  lotFindFirst: vi.fn(),
  lotUpdate: vi.fn(),
  lotUpdateMany: vi.fn(),
  saillieFindFirst: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/prisma", () => {
  const db = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    naissanceAnimale: {
      findMany: mocks.naissanceFindMany,
      aggregate: mocks.naissanceAggregate,
      findFirst: mocks.naissanceFindFirst,
      findUnique: vi.fn().mockResolvedValue({ id: 12 }),
      update: mocks.naissanceUpdate,
    },
    mouvementEffectifLot: { findMany: async () => [] },
    petitNaissance: { deleteMany: mocks.petitDeleteMany, createMany: mocks.petitCreateMany },
    animal: { findFirst: mocks.mereFindFirst },
    saillie: { findFirst: mocks.saillieFindFirst },
    lotAnimaux: { findFirst: mocks.lotFindFirst, update: mocks.lotUpdate, updateMany: mocks.lotUpdateMany },
  }
  return { default: { ...db, $transaction: (callback: (tx: typeof db) => unknown) => callback(db) } }
})

import { GET, PATCH, POST } from "./route"

describe("GET /api/elevage/naissances", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({
      error: null,
      session: { user: { id: "user-1" } },
    })
    mocks.naissanceFindMany.mockResolvedValue([])
    mocks.naissanceAggregate.mockResolvedValue({
      _count: 245,
      _sum: {
        nombreNes: 600,
        nombreVivants: 570,
        nombreMales: 290,
        nombreFemelles: 280,
      },
    })
  })

  it("calcule les KPI sur toute l'année même si la liste reste paginée", async () => {
    const response = await GET(new NextRequest(
      "http://localhost/api/elevage/naissances?annee=2024&filiere=compagnie",
    ))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.stats).toMatchObject({
      totalNaissances: 245,
      totalVivants: 570,
    })
    expect(mocks.naissanceFindMany).toHaveBeenCalledWith(expect.objectContaining({
      take: 100,
      where: expect.objectContaining({
        userId: "user-1",
        OR: [
          { mere: { especeAnimale: { filiere: "compagnie" } } },
          { lot: { especeAnimale: { filiere: "compagnie" } } },
        ],
      }),
    }))
    expect(mocks.naissanceAggregate).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        userId: "user-1",
        OR: expect.any(Array),
      }),
    }))
  })
})

// Revue du 2026-10-29 — une fois les fiches des petits créées, la garde
// comparait la date à l'instant près (le formulaire renvoie minuit UTC) et
// tout le détail des petits, notes comprises, que le formulaire n'envoie pas :
// corriger les seules notes d'une naissance horodatée renvoyait 409.
describe("PATCH /api/elevage/naissances — naissance dont les fiches existent", () => {
  const tzAvant = process.env.TZ
  beforeAll(() => { process.env.TZ = "Europe/Paris" })
  afterAll(() => {
    if (tzAvant === undefined) delete process.env.TZ
    else process.env.TZ = tzAvant
  })

  // Saisie par l'assistant à 09:00 (Paris), petits passés en fiches.
  const enregistree = {
    id: 12, userId: "user-1", mereId: 5, lotId: null, saillieId: null,
    date: new Date("2026-03-10T08:00:00.000Z"),
    nombreNes: 2, nombreVivants: 2, nombreMales: 1, nombreFemelles: 1, poidsTotal: null,
    pereIdentifiant: null, identifiantsProvisoires: "P1, P2", identifiantsDefinitifs: null, notes: null,
    mere: { lotId: null },
    petits: [
      { numero: 1, sexe: "male", boucleProvisoire: "P1", boucleDefinitive: null, modeElevage: "biberon", poids: 3.2, couleur: null, vivant: true, notes: "Né faible", animalId: 501 },
      { numero: 2, sexe: "femelle", boucleProvisoire: "P2", boucleDefinitive: null, modeElevage: "sous_mere", poids: 3.5, couleur: null, vivant: true, notes: null, animalId: 502 },
    ],
  }

  // Corps de `handleSubmit` (ReproductionTab) en édition : jour seul, petits sans notes.
  const corpsFormulaire = (surcharge: Record<string, unknown> = {}) => ({
    id: 12, mereId: 5, lotId: null, pereIdentifiant: null,
    identifiantsProvisoires: "P1, P2", identifiantsDefinitifs: null,
    date: "2026-03-10", nombreNes: 2, nombreVivants: 2, nombreMales: 1, nombreFemelles: 1, poidsTotal: null,
    notes: "Mise bas facile",
    petits: [
      { sexe: "male", boucleProvisoire: "P1", boucleDefinitive: null, modeElevage: "biberon", poids: 3.2, couleur: null, vivant: true },
      { sexe: "femelle", boucleProvisoire: "P2", boucleDefinitive: null, modeElevage: "sous_mere", poids: 3.5, couleur: null, vivant: true },
    ],
    ...surcharge,
  })

  const patch = (body: object) => PATCH(new NextRequest("http://localhost/api/elevage/naissances", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }))

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
    mocks.naissanceFindFirst.mockImplementation(async () => structuredClone(enregistree))
    mocks.mereFindFirst.mockResolvedValue({ id: 5, statut: "actif", dateSortie: null })
    mocks.naissanceUpdate.mockResolvedValue({ id: 12 })
  })

  it("enregistre les notes d'une naissance de 08:00 UTC réenregistrée au même jour, sans toucher sa date ni ses petits", async () => {
    const res = await patch(corpsFormulaire())

    expect(res.status).toBe(200)
    expect(mocks.naissanceUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 12 },
      data: expect.objectContaining({ notes: "Mise bas facile", date: new Date("2026-03-10T08:00:00.000Z") }),
    }))
    expect(mocks.petitDeleteMany).not.toHaveBeenCalled()
  })

  it("refuse toujours un autre jour ou un champ transmis d'un petit modifié", async () => {
    expect((await patch(corpsFormulaire({ date: "2026-03-11" }))).status).toBe(409)
    const petits = corpsFormulaire().petits
    petits[1] = { ...petits[1], sexe: "male" }
    expect((await patch(corpsFormulaire({ petits }))).status).toBe(409)
    expect((await patch(corpsFormulaire({ petits: petits.slice(0, 1) }))).status).toBe(409)
    expect(mocks.naissanceUpdate).not.toHaveBeenCalled()
  })

  // Deux corrections 8 → 5 envoyées ensemble : la seconde lit, hors transaction,
  // les 8 vivants d'origine. Le compteur du lot ne doit bouger que de l'écart
  // avec la ligne verrouillée (déjà à 5), donc pas du tout.
  it("ajuste le compteur du lot depuis la naissance relue sous verrou, pas depuis la lecture d'avant", async () => {
    const sansFiches = (vivants: number) => ({
      ...structuredClone(enregistree),
      lotId: 3, nombreNes: 8, nombreVivants: vivants, nombreMales: null, nombreFemelles: null, petits: [],
    })
    mocks.naissanceFindFirst
      .mockImplementationOnce(async () => sansFiches(8))
      .mockImplementationOnce(async () => sansFiches(5))
    mocks.lotFindFirst.mockResolvedValue({ id: 3, quantiteActuelle: 20 })

    const res = await patch(corpsFormulaire({ lotId: 3, nombreNes: 8, nombreVivants: 5, nombreMales: null, nombreFemelles: null, petits: undefined }))

    expect(res.status).toBe(200)
    expect(mocks.lotUpdate).not.toHaveBeenCalled()
    expect(mocks.lotUpdateMany).not.toHaveBeenCalled()
  })

  // Naissance SANS fiches : le détail est remplacé, et le formulaire n'envoie
  // pas les notes des petits. Réenregistrer les effaçait.
  it("sans fiches, réenregistrer garde les notes des petits que la requête ne transmet pas", async () => {
    mocks.naissanceFindFirst.mockImplementation(async () => ({
      ...structuredClone(enregistree),
      petits: enregistree.petits.map((petit) => ({ ...petit, animalId: null })),
    }))
    const petits = corpsFormulaire().petits
    petits[1] = { ...petits[1], poids: 3.6 }

    expect((await patch(corpsFormulaire({ petits }))).status).toBe(200)
    const { data } = mocks.petitCreateMany.mock.calls[0][0]
    expect(data.map((p: { numero: number; notes: string | null; poids: number }) => [p.numero, p.notes, p.poids]))
      .toEqual([[1, "Né faible", 3.2], [2, null, 3.6]])

    // Des notes transmises, même vides, remplacent celles enregistrées.
    petits[0] = { ...petits[0], notes: null } as typeof petits[0]
    expect((await patch(corpsFormulaire({ petits }))).status).toBe(200)
    expect(mocks.petitCreateMany.mock.calls[1][0].data[0].notes).toBeNull()
  })
})

// FB-Z6ZX12 : datée de la semaine suivante, une naissance changeait déjà les effectifs.
describe("naissance datée dans le futur", () => {
  const dans = (jours: number) => new Date(Date.now() + jours * 86_400_000).toISOString().slice(0, 10)
  const appel = (method: "POST" | "PATCH", body: object) => new NextRequest("http://localhost/api/elevage/naissances", {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  })
  const saisie = { nombreNes: 1, nombreVivants: 1, nombreMales: 1, nombreFemelles: 0 }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
    mocks.naissanceUpdate.mockResolvedValue({ id: 12 })
  })

  it("est refusée à la création, sur le champ Date", async () => {
    const reponse = await POST(appel("POST", { ...saisie, date: dans(5) }))
    expect(reponse.status).toBe(422)
    expect(await reponse.json()).toMatchObject({ champ: "date", error: expect.stringContaining("au plus tard aujourd'hui") })
  })

  it("est refusée quand on la redate, mais une ancienne date fausse n'empêche pas de corriger les notes", async () => {
    const existante = { id: 12, userId: "user-1", mereId: null, lotId: null, saillieId: null, date: new Date(`${dans(5)}T00:00:00Z`), nombreVivants: 1, version: 1, mere: null, petits: [] }
    mocks.naissanceFindFirst.mockResolvedValue({ ...existante, date: new Date("2026-03-01T00:00:00Z") })
    expect((await PATCH(appel("PATCH", { id: 12, ...saisie, date: dans(5) }))).status).toBe(422)
    mocks.naissanceFindFirst.mockResolvedValue(existante)
    expect((await PATCH(appel("PATCH", { id: 12, ...saisie, date: dans(5), notes: "Revue" }))).status).toBe(200)
  })
})

describe("naissance rattachée à la mauvaise femelle ou au mauvais lot", () => {
  const enregistrer = (body: object) => POST(new NextRequest("http://localhost/api/elevage/naissances", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ date: "2026-03-01", nombreNes: 1, nombreVivants: 1, nombreMales: 1, nombreFemelles: 0, mereId: 5, ...body }),
  }))

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({ error: null, session: { user: { id: "user-1" } } })
    mocks.mereFindFirst.mockResolvedValue({ id: 5, statut: "actif", dateSortie: null, dateNaissance: null, especeAnimaleId: "chevre" })
  })

  it("refuse la saillie d'une autre femelle, en nommant le champ", async () => {
    mocks.saillieFindFirst.mockResolvedValue({ id: "s1", date: new Date("2025-10-01T00:00:00Z"), femelleId: 6 })
    const reponse = await enregistrer({ saillieId: "s1" })
    expect(reponse.status).toBe(422)
    expect((await reponse.json()).champ).toBe("saillieId")
  })

  it("refuse un lot d'une autre espèce : les petits y seraient comptés", async () => {
    mocks.lotFindFirst.mockResolvedValue({ id: 3, especeAnimaleId: "poule_pondeuse" })
    const reponse = await enregistrer({ lotId: 3 })
    expect(reponse.status).toBe(422)
    expect((await reponse.json()).champ).toBe("lotId")
  })
})
