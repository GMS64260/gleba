import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  cultureFindUnique: vi.fn(),
  cultureUpdate: vi.fn(),
  recolteFindFirst: vi.fn(),
  invalidateUser: vi.fn(),
  invalidateKpi: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({
  requireAuthApi: mocks.requireAuthApi,
  getUserId: () => "user-1",
}))
vi.mock("@/lib/prisma", () => {
  // Transaction simulée : verrou d'exploitation ($executeRaw) puis verrou
  // commun des étapes (`verrouillerCultures`, $queryRaw).
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(0),
    $queryRaw: async () => [],
    culture: {
      findUnique: mocks.cultureFindUnique,
      update: mocks.cultureUpdate,
    },
    recolte: { findFirst: mocks.recolteFindFirst, findMany: async () => {
      // Une ligne par récolte comptée sur la culture lue, chacune saisie.
      const lue = await mocks.cultureFindUnique.mock.results.at(-1)?.value
      return Array.from({ length: lue?._count?.recoltes ?? 0 }, (_, i) => ({ id: i + 1, recolteOrigineId: null }))
    } },
  }
  return { default: { $transaction: async (callback: (client: typeof tx) => unknown) => callback(tx) } }
})
vi.mock("@/lib/irrigation-cache", () => ({
  irrigationCache: { invalidateUser: mocks.invalidateUser },
}))
vi.mock("@/lib/kpi", () => ({ invalidateKpi: mocks.invalidateKpi }))

import { PATCH } from "./route"

const params = Promise.resolve({ id: "42" })

function patch(body: Record<string, unknown>) {
  return PATCH(
    new NextRequest("http://localhost/api/cultures/42", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params }
  )
}

/**
 * QA cmsio768u / cmsio8o54 (2026-08-07) — les actions rapides du tableau sont
 * des bascules : recliquer sur une étape déjà faite la dé-marquait en un clic,
 * et la cascade d'état affichait « Planifiée » sur une culture portant 3
 * récoltes. Le registre de récolte fait foi.
 */
describe("PATCH /api/cultures/[id] — cohérence du cycle", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({
      error: null,
      session: { user: { id: "user-1" } },
    })
    mocks.cultureUpdate.mockResolvedValue({ id: 42 })
    mocks.recolteFindFirst.mockResolvedValue(null)
  })

  const culture = (over: Record<string, unknown> = {}, recoltes = 0) => ({
    id: 42,
    semisFait: true,
    plantationFaite: false,
    recolteFaite: false,
    _count: { recoltes },
    ...over,
  })

  it("refuse d'annuler le semis d'une culture qui porte des récoltes", async () => {
    mocks.cultureFindUnique.mockResolvedValue(culture({}, 3))

    const response = await patch({ semisFait: false })
    const payload = await response.json()

    expect(response.status).toBe(409)
    expect(payload.recoltes).toBe(3)
    expect(payload.error).toContain("3 récoltes enregistrées")
    expect(mocks.cultureUpdate).not.toHaveBeenCalled()
  })

  it("refuse d'annuler la récolte d'une culture qui porte des récoltes", async () => {
    mocks.cultureFindUnique.mockResolvedValue(
      culture({ plantationFaite: true, recolteFaite: true }, 4)
    )

    const response = await patch({ recolteFaite: false })

    expect(response.status).toBe(409)
    expect(mocks.cultureUpdate).not.toHaveBeenCalled()
  })

  it("refuse d'annuler une étape amont si une étape aval reste faite", async () => {
    mocks.cultureFindUnique.mockResolvedValue(
      culture({ plantationFaite: true, recolteFaite: true })
    )

    const response = await patch({ semisFait: false })
    const payload = await response.json()

    expect(response.status).toBe(409)
    expect(payload.error).toContain("Annulez d'abord")
    expect(mocks.cultureUpdate).not.toHaveBeenCalled()
  })

  it("« semis fait » coché après la plantation n'invente pas un semis d'aujourd'hui", async () => {
    // Plants achetés, plantés le 20 mai, aucune date de semis sur la fiche.
    mocks.cultureFindUnique.mockResolvedValue(culture({
      semisFait: false, dateSemis: null, plantationFaite: true, datePlantation: new Date("2026-05-20T00:00:00Z"),
    }))

    const response = await patch({ semisFait: true })

    expect(response.status).toBe(200)
    const { data } = mocks.cultureUpdate.mock.calls[0][0]
    expect(data.semisFait).toBe(true)
    expect(data.dateSemis ?? null).toBeNull()
  })

  it("accepte l'annulation en cascade dans le même appel", async () => {
    mocks.cultureFindUnique.mockResolvedValue(
      culture({ plantationFaite: true, recolteFaite: true })
    )

    const response = await patch({
      semisFait: false,
      plantationFaite: false,
      recolteFaite: false,
    })

    expect(response.status).toBe(200)
    expect(mocks.cultureUpdate).toHaveBeenCalled()
  })

  it("accepte d'annuler la dernière étape faite sans récolte enregistrée", async () => {
    mocks.cultureFindUnique.mockResolvedValue(culture())

    const response = await patch({ semisFait: false })

    expect(response.status).toBe(200)
    expect(mocks.cultureUpdate).toHaveBeenCalledWith({
      where: { id: 42 },
      data: { semisFait: false, version: { increment: 1 } },
    })
  })

  it("laisse passer le marquage d'une étape sur une culture récoltée", async () => {
    mocks.cultureFindUnique.mockResolvedValue(culture({}, 3))
    // Première récolte enregistrée avant-hier : la récolte faite est datée de
    // ce jour-là, pas d'aujourd'hui (recette-3, garde des dates d'étapes).
    const premiere = new Date(Date.now() - 2 * 86_400_000)
    mocks.recolteFindFirst.mockResolvedValue({ date: premiere })

    const response = await patch({ recolteFaite: true })

    expect(response.status).toBe(200)
    expect(mocks.recolteFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { cultureId: 42, userId: "user-1" },
    }))
    expect(mocks.cultureUpdate).toHaveBeenCalledWith({
      where: { id: 42 },
      data: { recolteFaite: true, dateRecolte: premiere, version: { increment: 1 } },
    })
  })
})

/**
 * Revue du 2026-11-11 — le calendrier du maraîchage déplace une étape par
 * glisser-déposer (`PATCH { dateRecolte }`). La création, le formulaire complet
 * et le report refusent une récolte placée avant la plantation ; ce chemin
 * l'écrivait sans contrôle, et la planche se retrouvait libre avant d'être
 * occupée.
 */
describe("PATCH /api/cultures/[id] — ordre du cycle sur une date déplacée", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({
      error: null,
      session: { user: { id: "user-1" } },
    })
    mocks.cultureUpdate.mockResolvedValue({ id: 42 })
  })

  const radis = (over: Record<string, unknown> = {}) => ({
    id: 42,
    semisFait: false,
    plantationFaite: false,
    recolteFaite: false,
    dateSemis: new Date("2027-05-02T00:00:00.000Z"),
    datePlantation: null,
    dateRecolte: new Date("2027-05-25T00:00:00.000Z"),
    finRecolte: null,
    _count: { recoltes: 0 },
    itp: null,
    ...over,
  })

  it("refuse une récolte glissée avant le semis", async () => {
    mocks.cultureFindUnique.mockResolvedValue(radis())

    const response = await patch({ dateRecolte: "2027-05-01T00:00:00.000Z" })
    const payload = await response.json()

    expect(response.status).toBe(400)
    expect(payload.error).toBe("La date de semis doit être avant la date de récolte")
    expect(mocks.cultureUpdate).not.toHaveBeenCalled()
  })

  it("refuse un semis glissé après la plantation", async () => {
    mocks.cultureFindUnique.mockResolvedValue(
      radis({ datePlantation: new Date("2027-05-10T00:00:00.000Z") })
    )

    const response = await patch({ dateSemis: "2027-05-12" })

    expect(response.status).toBe(400)
    expect((await response.json()).error).toBe("La date de semis doit être avant la date de plantation")
    expect(mocks.cultureUpdate).not.toHaveBeenCalled()
  })

  it("accepte un déplacement qui garde l'ordre, le jour même compris", async () => {
    mocks.cultureFindUnique.mockResolvedValue(radis())

    const response = await patch({ dateRecolte: "2027-05-02" })

    expect(response.status).toBe(200)
    expect(mocks.cultureUpdate).toHaveBeenCalledTimes(1)
  })

  it("compare des jours : un semis fait dans la journée ne bloque pas une plantation du même jour", async () => {
    mocks.cultureFindUnique.mockResolvedValue(
      radis({ semisFait: true, dateSemis: new Date("2027-05-02T09:12:33.000Z") })
    )

    const response = await patch({ datePlantation: "2027-05-02" })

    expect(response.status).toBe(200)
  })

  it("ne bloque pas une note sur une culture dont les dates étaient déjà dans le désordre", async () => {
    mocks.cultureFindUnique.mockResolvedValue(
      radis({ dateRecolte: new Date("2027-04-01T00:00:00.000Z") })
    )

    const response = await patch({ notes: "à vérifier" })

    expect(response.status).toBe(200)
    expect(mocks.cultureUpdate).toHaveBeenCalledWith({ where: { id: 42 }, data: { notes: "à vérifier", version: { increment: 1 } } })
  })
})

describe("PATCH /api/cultures/[id] — corps contrôlé", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireAuthApi.mockResolvedValue({
      error: null,
      session: { user: { id: "user-1" } },
    })
    mocks.cultureFindUnique.mockResolvedValue({
      id: 42,
      semisFait: false,
      plantationFaite: false,
      recolteFaite: false,
      _count: { recoltes: 0 },
      itp: null,
    })
    mocks.cultureUpdate.mockResolvedValue({ id: 42 })
  })

  it("refuse en 400 une case qui n'est pas un booléen, sans écrire", async () => {
    const response = await patch({ semisFait: "oui" })

    expect(response.status).toBe(400)
    expect(mocks.cultureUpdate).not.toHaveBeenCalled()
  })

  it("lit « terminée » vide comme non terminée", async () => {
    const response = await patch({ terminee: "" })

    expect(response.status).toBe(200)
    expect(mocks.cultureUpdate).toHaveBeenCalledWith({ where: { id: 42 }, data: { terminee: null, version: { increment: 1 } } })
  })
})
