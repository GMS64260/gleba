import { beforeEach, describe, expect, it, vi } from "vitest"

/** FB-3MFE88 : nombres d'une campagne refusés s'ils sont négatifs, à la création comme à la correction. */
const m = vi.hoisted(() => {
  const existante = { id: 17, userId: "u1", nom: "Ancienne", surfaceHa: -0.7, nombrePlants: -3 }
  const campagnePlantation = {
    create: vi.fn<(a: { data: Record<string, unknown> }) => Promise<{ id: number }>>(async () => ({ id: 17 })),
    update: vi.fn<(a: { data: Record<string, unknown> }) => Promise<typeof existante>>(async () => existante),
    findFirst: vi.fn(async () => existante),
    findUnique: vi.fn(async () => existante),
  }
  const observationCampagne = { findMany: vi.fn(async () => [] as object[]), update: vi.fn(async () => ({})) }
  const ligneCampagne = { findMany: vi.fn(async () => [] as object[]) }
  return { campagnePlantation, observationCampagne, ligneCampagne }
})
vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: vi.fn(async () => ({ error: null, session: { user: { id: "u1" } } })) }))
vi.mock("@/lib/prisma", () => {
  const db = { campagnePlantation: m.campagnePlantation, observationCampagne: m.observationCampagne, ligneCampagne: m.ligneCampagne }
  return { default: { ...db, $transaction: async (fn: (t: typeof db) => unknown) => fn(db) } }
})
vi.mock("@/lib/auto-compta", () => ({ createDepenseFromCampagnePlantation: vi.fn(), deleteAutoEntry: vi.fn() }))
vi.mock("@/lib/kpi/cache", () => ({ invalidateKpi: vi.fn() }))
vi.mock("@/lib/comptabilite/verrou-reglements", () => ({ verrouillerReglements: vi.fn() }))

import { POST } from "./route"
import { PUT } from "./[id]/route"

const post = (body: object) => POST({ json: async () => ({ nom: "Verger", typeFormation: "verger", ...body }) } as never)
const put = (body: object) => PUT({ json: async () => body } as never, { params: Promise.resolve({ id: "17" }) })

describe("nombres d'une campagne de plantation (FB-3MFE88)", () => {
  beforeEach(() => vi.clearAllMocks())

  it.each([
    ["nombrePlants", "-10"], ["nombrePlants", "10.5"], ["surfaceHa", "-0.5"], ["surfacePrecedenteHa", -1],
    ["prixUnitaire", "-5"], ["budgetPrevu", "-25"], ["densitePlantsParHa", "-1"], ["surfaceHa", "abc"],
  ])("refuse %s = %s sans rien écrire", async (champ, valeur) => {
    const creation = await post({ [champ]: valeur })
    expect(creation.status).toBe(400)
    expect(await creation.json()).toMatchObject({ champ })
    expect((await put({ [champ]: valeur })).status).toBe(400)
    expect(m.campagnePlantation.create).not.toHaveBeenCalled()
    expect(m.campagnePlantation.update).not.toHaveBeenCalled()
  })

  it("garde zéro, vide un champ vidé et déduit la densité", async () => {
    expect((await post({ surfaceHa: "0.1", nombrePlants: "50", prixUnitaire: 0, budgetPrevu: "0.00", ecartementRang: "" })).status).toBe(201)
    expect(m.campagnePlantation.create.mock.calls[0][0].data).toMatchObject({
      surfaceHa: 0.1, nombrePlants: 50, densitePlantsParHa: 500, prixUnitaire: 0, budgetPrevu: 0, ecartementRang: null,
    })
  })

  it("laisse corriger une ancienne fiche dont une valeur fautive est renvoyée telle quelle", async () => {
    expect((await put({ surfaceHa: -0.7, nombrePlants: "12" })).status).toBe(200)
    expect(m.campagnePlantation.update.mock.calls[0][0].data).toMatchObject({ surfaceHa: -0.7, nombrePlants: 12 })
    expect((await put({ statut: "suivi" })).status).toBe(200)
  })

  it("corriger le nombre de plants recalcule la reprise, et refuse moins que ce qui est déjà compté", async () => {
    m.observationCampagne.findMany.mockResolvedValue([
      { id: 5, date: new Date("2026-05-01"), tauxReprise: 90, nbVivants: 45, nbMorts: 3, nbManquants: 2 },
    ])
    expect((await put({ nombrePlants: "60" })).status).toBe(200)
    expect(m.observationCampagne.update).toHaveBeenCalledWith({ where: { id: 5, userId: "u1" }, data: { tauxReprise: 75 } })
    m.campagnePlantation.update.mockClear()
    const refus = await put({ nombrePlants: "49" })
    expect(refus.status).toBe(409)
    expect(await refus.json()).toMatchObject({ champ: "nombrePlants", error: expect.stringContaining("50 plants") })
    expect(m.campagnePlantation.update).not.toHaveBeenCalled()
    m.observationCampagne.findMany.mockResolvedValue([])
  })
})

describe("champs fruitiers hors du verger", () => {
  beforeEach(() => vi.clearAllMocks())
  const fruitiers = { porteGreffeId: "", typePlant: "Scion", conduite: "Palmette" }

  it("une futaie n'enregistre ni type de plant ni conduite, un verger les garde", async () => {
    await post({ typeFormation: "forestier_futaie", ...fruitiers })
    await post(fruitiers)
    expect(m.campagnePlantation.create.mock.calls.map(([a]) => [a.data.typePlant, a.data.conduite])).toEqual([[null, null], ["Scion", "Palmette"]])
  })

  it("une campagne qui passe en haie les perd, même non renvoyés ; une autre correction n'y touche pas", async () => {
    await put({ typeFormation: "haie" })
    await put({ notes: "Relevé" })
    await put({ typeFormation: "verger", conduite: "Gobelet" })
    const ecrits = m.campagnePlantation.update.mock.calls.map(([a]) => a.data)
    expect(ecrits[0]).toMatchObject({ typePlant: null, conduite: null, porteGreffeId: null })
    expect([ecrits[1].typePlant, ecrits[1].conduite]).toEqual([undefined, undefined])
    expect([ecrits[2].typePlant, ecrits[2].conduite]).toEqual([undefined, "Gobelet"])
  })
})
