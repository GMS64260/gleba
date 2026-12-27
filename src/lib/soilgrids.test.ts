import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const cache = vi.hoisted(() => ({ findUnique: vi.fn(), upsert: vi.fn() }))
vi.mock("@/lib/prisma", () => ({ default: { genericCache: cache } }))
import { __resetEtatsMemoire } from "./cache-helper"
import { fetchSoilData } from "./soilgrids"

const couche = (name: string, mean: number | null) => ({
  name, depths: [{ range: { top_depth: 0, bottom_depth: 5 }, values: { mean } }],
})
const reponse = (valeurs: Record<string, number | null>) =>
  Response.json({ properties: { layers: Object.entries(valeurs).map(([nom, v]) => couche(nom, v)) } })
const origine = vi.fn()

beforeEach(() => {
  vi.clearAllMocks(); __resetEtatsMemoire()
  cache.findUnique.mockResolvedValue(null); cache.upsert.mockResolvedValue({})
  vi.stubGlobal("fetch", origine)
  vi.spyOn(console, "error").mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe("estimation du sol par SoilGrids", () => {
  it.each([
    ["une erreur du service", () => Promise.resolve(new Response("", { status: 503 }))],
    ["une coupure", () => Promise.reject(new TypeError("fetch failed"))],
    ["une réponse sans couche", () => Promise.resolve(Response.json({ properties: {} }))],
  ])("%s n'est pas gardée comme « pas de sol ici »", async (_cas, panne) => {
    origine.mockImplementation(panne)
    await expect(fetchSoilData(43.3, -0.4)).rejects.toThrow()
    expect(cache.upsert).not.toHaveBeenCalled()
  })

  it("garde qu'un lieu bâti n'a pas de sol décrit", async () => {
    origine.mockResolvedValue(reponse({ clay: null, silt: null, sand: null, phh2o: null, soc: null }))
    expect(await fetchSoilData(43.3, -0.4)).toBeNull()
    expect(cache.upsert).toHaveBeenCalledTimes(1)
  })

  it("n'invente ni pH ni carbone quand SoilGrids ne les donne pas", async () => {
    origine.mockResolvedValue(reponse({ clay: 200, silt: 400, sand: 400, phh2o: null, soc: null }))
    expect(await fetchSoilData(43.3, -0.4)).toEqual({ argile: 20, limon: 40, sable: 40, ph: null, carboneOrg: null })
    origine.mockResolvedValue(reponse({ clay: 200, silt: 400, sand: 400, phh2o: 63, soc: 215 }))
    expect(await fetchSoilData(44.3, -0.4)).toMatchObject({ ph: 6.3, carboneOrg: 2.15 })
  })
})
