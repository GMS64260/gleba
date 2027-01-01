import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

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
  // Fiches et lots nés de la campagne, relus quand sa date réelle change (revue du 2026-12-31).
  const redater = () => vi.fn<(a: { where: object; data: object }) => Promise<{ count: number }>>(async () => ({ count: 0 }))
  const arbre = { findMany: vi.fn(async () => [] as object[]), updateMany: redater() }
  const lotArbres = { findMany: vi.fn(async () => [] as object[]), updateMany: redater() }
  const etapeCampagne = { findMany: vi.fn(async () => [] as object[]), update: vi.fn(async () => ({})) }
  const premiere = { findFirst: vi.fn(async () => null as unknown) }
  return { existante, campagnePlantation, observationCampagne, ligneCampagne, arbre, lotArbres, etapeCampagne, premiere }
})
vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: vi.fn(async () => ({ error: null, session: { user: { id: "u1" } } })) }))
vi.mock("@/lib/prisma", () => {
  const db = {
    campagnePlantation: m.campagnePlantation, observationCampagne: m.observationCampagne, ligneCampagne: m.ligneCampagne,
    arbre: m.arbre, lotArbres: m.lotArbres, etapeCampagne: m.etapeCampagne, $queryRaw: vi.fn(async () => []),
    recolteArbre: m.premiere, productionBois: { findFirst: vi.fn(async () => null) }, greffe: { findFirst: vi.fn(async () => null) }, mouvementLotArbres: { findFirst: vi.fn(async () => null) },
  }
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

/**
 * Revue du verger du 2026-12-31 (PLAN) : la date réelle d'une campagne changeait
 * sans que ses arbres et ses lots, datés à leur création, en sachent rien.
 */
describe("date réelle d'une campagne et fiches qui en sont nées (PLAN)", () => {
  const mars = new Date("2026-03-10T00:00:00Z")
  const nes = [{ id: 1, nom: "Pommier 1", datePlantation: mars, dateSuppression: null }, { id: 2, nom: "Pommier 2", datePlantation: mars, dateSuppression: null }]
  // Rattaché à la main : il a sa propre date, et des récoltes bien avant la campagne.
  const rattache = { id: 3, nom: "Vieux pommier", datePlantation: new Date("2019-04-12T00:00:00Z"), dateSuppression: null }
  const plantee = (date: Date | null) => m.campagnePlantation.findFirst.mockResolvedValue({ ...m.existante, nombrePlants: 3, statut: "plantation", datePlantationReelle: date } as never)
  beforeEach(() => {
    vi.clearAllMocks()
    plantee(mars)
    m.arbre.findMany.mockResolvedValue([...nes, rattache])
    m.lotArbres.findMany.mockResolvedValue([{ id: 9, nom: "Rang B", datePlantation: mars, closLe: null }])
    m.premiere.findFirst.mockResolvedValue(null)
  })
  afterAll(() => {
    m.campagnePlantation.findFirst.mockResolvedValue(m.existante)
    m.arbre.findMany.mockResolvedValue([]); m.lotArbres.findMany.mockResolvedValue([]); m.premiere.findFirst.mockResolvedValue(null)
  })
  const recolte = (jour: string) => m.premiere.findFirst.mockResolvedValue({ date: new Date(`${jour}T00:00:00Z`), arbre: { id: 1, nom: "Pommier 1" }, lotArbres: null })

  it("n'écrit rien sans réponse, et nomme les fiches plantées avec la campagne, pas l'arbre rattaché", async () => {
    const res = await put({ datePlantationReelle: "2026-03-20" })
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({
      code: "FICHES_LIEES", champ: "datePlantation", fichesLiees: 3, datesFichesLiees: ["2026-03-10"], nomsFichesLiees: ["Rang B", "Pommier 1", "Pommier 2"],
    })
    expect(m.campagnePlantation.update).not.toHaveBeenCalled()
    expect(m.arbre.updateMany).not.toHaveBeenCalled()
  })

  it("« suivre » redate les fiches plantées avec la campagne, et elles seules", async () => {
    expect((await put({ datePlantationReelle: "2026-03-20", fichesLiees: "suivre" })).status).toBe(200)
    const date = new Date("2026-03-20T00:00:00.000Z")
    expect(m.arbre.updateMany.mock.calls[0][0]).toMatchObject({ where: { userId: "u1", id: { in: [1, 2] } }, data: { datePlantation: date } })
    expect(m.lotArbres.updateMany.mock.calls[0][0]).toMatchObject({ where: { userId: "u1", id: { in: [9] } }, data: { datePlantation: date } })
  })

  it("« garder » change la campagne et laisse les fiches", async () => {
    expect((await put({ datePlantationReelle: "2026-03-20", fichesLiees: "garder" })).status).toBe(200)
    expect(m.arbre.updateMany).not.toHaveBeenCalled()
    expect(m.lotArbres.updateMany).not.toHaveBeenCalled()
  })

  it("refuse, quel que soit le choix, une date postérieure à une récolte d'une fiche plantée avec elle", async () => {
    recolte("2026-09-10")
    for (const fichesLiees of ["suivre", "garder", undefined]) {
      const res = await put({ datePlantationReelle: "2026-10-01", fichesLiees })
      expect(res.status).toBe(409)
      expect(await res.json()).toMatchObject({ champ: "datePlantation", error: expect.stringContaining("10/09/2026") })
    }
    expect(m.campagnePlantation.update).not.toHaveBeenCalled()
  })

  it("un arbre rattaché plus ancien, déjà récolté, ne bloque ni ne se redate", async () => {
    m.arbre.findMany.mockResolvedValue([rattache]); m.lotArbres.findMany.mockResolvedValue([])
    recolte("2024-09-10")
    expect((await put({ datePlantationReelle: "2026-03-11" })).status).toBe(200)
    expect(m.premiere.findFirst).not.toHaveBeenCalled()
    expect(m.arbre.updateMany).not.toHaveBeenCalled()
  })

  it("étape rouverte, date perdue : recochée au jour de ses fiches, la campagne ne demande rien", async () => {
    plantee(null)
    recolte("2024-09-10")
    expect((await put({ datePlantationReelle: "2026-03-10" })).status).toBe(200)
    expect(m.arbre.updateMany).not.toHaveBeenCalled()
  })

  it("étape rouverte, autre jour : la question est posée, « garder » reste permis, « suivre » pas après une récolte", async () => {
    plantee(null)
    recolte("2026-09-10")
    // La question dit la récolte : « garder » se décide en le sachant.
    expect(await (await put({ datePlantationReelle: "2026-11-05" })).json()).toMatchObject({
      code: "FICHES_LIEES", fichesLiees: 3, recolteAvant: { nom: "Pommier 1", date: "2026-09-10" }, error: expect.stringContaining("récolte du 10/09/2026"),
    })
    const suivre = await put({ datePlantationReelle: "2026-11-05", fichesLiees: "suivre" })
    expect(suivre.status).toBe(409)
    expect((await suivre.json()).error).toContain("10/09/2026")
    expect((await put({ datePlantationReelle: "2026-11-05", fichesLiees: "garder" })).status).toBe(200)
    expect(m.arbre.updateMany).not.toHaveBeenCalled()
  })

  it("« suivre » ne plante pas une fiche après son retrait", async () => {
    m.arbre.findMany.mockResolvedValue([{ ...nes[0], dateSuppression: new Date("2026-03-15T00:00:00Z") }, nes[1]])
    const res = await put({ datePlantationReelle: "2026-03-20", fichesLiees: "suivre" })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain("n’est plus au verger depuis le 15/03/2026")
    expect(m.arbre.updateMany).not.toHaveBeenCalled()
  })

  it("le statut suit la plantation quand il n'est pas donné", async () => {
    m.campagnePlantation.findFirst.mockResolvedValue({ ...m.existante, nombrePlants: 3, statut: "planifiee", datePlantationReelle: null } as never)
    m.arbre.findMany.mockResolvedValue([]); m.lotArbres.findMany.mockResolvedValue([])
    expect((await put({ datePlantationReelle: "2026-03-10" })).status).toBe(200)
    expect(m.campagnePlantation.update.mock.calls[0][0].data).toMatchObject({ statut: "plantation" })
  })
})
