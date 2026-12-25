/**
 * GET /api/jardin — les cultures affichées sur le plan.
 *
 * Régression du 2026-08-25 : des fraisiers (vivace) plantés en 2023 étaient
 * absents du plan parce que la route ne gardait que l'année courante. La route
 * doit désormais garder toute vivace non terminée, et transmettre
 * `espece.vivace` pour que le plan vivant ne la retire pas en fin de récolte.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  requireAuthApi: vi.fn(),
  plancheFindMany: vi.fn(),
}))

vi.mock("@/lib/auth-utils", () => ({ requireAuthApi: mocks.requireAuthApi }))
vi.mock("@/lib/prisma", () => ({
  default: { planche: { findMany: mocks.plancheFindMany } },
}))

import { NextRequest } from "next/server"
import { GET } from "./route"

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireAuthApi.mockResolvedValue({ session: { user: { id: "u1" } }, error: null })
  mocks.plancheFindMany.mockResolvedValue([])
})

describe("GET /api/jardin — cultures en place", () => {
  it("garde l'année courante non terminée ET les vivaces non terminées de toute année", async () => {
    const res = await GET(new NextRequest("http://localhost/api/jardin"))
    expect(res.status).toBe(200)

    const args = mocks.plancheFindMany.mock.calls[0][0]
    const cultures = args.select.cultures
    expect(cultures.where.terminee).toBeNull()
    expect(cultures.where.OR).toEqual([
      { annee: new Date().getFullYear() },
      { annee: new Date().getFullYear() - 1 },
      { espece: { vivace: true } },
    ])
    // Sans ce champ, croissanceCulture() traiterait la vivace comme une annuelle
    expect(cultures.select.espece.select.vivace).toBe(true)
  })

  it("garde en 2027 l'ail planté à l'automne 2026, pas la courge finie en octobre", async () => {
    const base = { annee: 2026, dateSemis: null, finRecolte: null, itp: null, variete: null, espece: { id: "Ail", vivace: false } }
    mocks.plancheFindMany.mockResolvedValue([{
      id: "p1",
      cultures: [
        { ...base, id: 1, datePlantation: new Date("2026-10-20"), dateRecolte: new Date("2027-06-20") },
        { ...base, id: 2, datePlantation: new Date("2026-05-15"), dateRecolte: new Date("2026-09-15"), finRecolte: new Date("2026-10-10") },
      ],
    }])
    const lire = async (annee: number) => {
      const [planche] = await (await GET(new NextRequest(`http://localhost/api/jardin?annee=${annee}`))).json()
      return planche.cultures.map((c: { id: number }) => c.id)
    }
    expect(await lire(2027)).toEqual([1])
    expect(await lire(2026)).toEqual([1, 2])
  })

  it("expose uniquement la clé de la variété officielle de la bonne espèce", async () => {
    const espece = { id: "Tomate" }
    const officielle = { id: "Tomate Roma", especeId: espece.id, userId: null, isPlaceholder: false }
    const varietes = [
      officielle,
      { ...officielle, id: "perso", userId: "u1" },
      { ...officielle, id: "autre", userId: "u2" },
      { ...officielle, id: "inconnue", isPlaceholder: true },
      { ...officielle, id: "Batavia", especeId: "Laitue" },
      null,
    ]
    mocks.plancheFindMany.mockResolvedValue([{
      id: "p1",
      cultures: varietes.map((variete, id) => ({ id, espece, variete })),
    }])

    const res = await GET(new NextRequest("http://localhost/api/jardin"))
    expect(res.status).toBe(200)
    const { where, select } = mocks.plancheFindMany.mock.calls[0][0]
    expect(where.userId).toBe("u1")
    expect(select.cultures.where.userId).toBe("u1")
    expect(select.cultures.select.variete.select).toEqual({
      id: true, especeId: true, userId: true, isPlaceholder: true,
    })
    expect(await res.json()).toEqual([{
      id: "p1",
      cultures: varietes.map((_, id) => ({ id, espece, varieteId: id === 0 ? officielle.id : null })),
    }])
  })

  it("filtre par parcelle sans toucher au filtre des cultures", async () => {
    await GET(new NextRequest("http://localhost/api/jardin?parcelle=none"))
    const args = mocks.plancheFindMany.mock.calls[0][0]
    expect(args.where).toEqual({ userId: "u1", parcelleGeoId: null })
    expect(args.select.cultures.where.OR).toHaveLength(3)
  })

  it.each([2000, 2027, 2200])("accepte l'année %i aux bornes du contrat", async (annee) => {
    const res = await GET(new NextRequest(`http://localhost/api/jardin?annee=${annee}`))
    expect(res.status).toBe(200)
    expect(mocks.plancheFindMany.mock.calls[0][0].select.cultures.where).toEqual({
      userId: "u1",
      terminee: null,
      OR: [{ annee }, { annee: annee - 1 }, { espece: { vivace: true } }],
    })
  })

  it.each(['', 'all', '1999', '2201', '-2027', '2027.5', '2027abc', '2e3', 'NaN', ' 2027 ', '2027\n'])(
    "refuse l'année invalide %j sans lecture",
    async (annee) => {
      const res = await GET(new NextRequest(`http://localhost/api/jardin?annee=${encodeURIComponent(annee)}`))
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: expect.any(String), champ: 'annee' })
      expect(mocks.plancheFindMany).not.toHaveBeenCalled()
    },
  )

  it("membre dont l'adhésion exclut le maraîchage : aucune planche, aucune lecture", async () => {
    mocks.requireAuthApi.mockResolvedValue({ session: { user: { id: "u1", modulesExploitation: ["elevage"] } }, error: null })
    const res = await GET(new NextRequest("http://localhost/api/jardin"))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual([])
    expect(mocks.plancheFindMany).not.toHaveBeenCalled()
  })

  it("membre limité au maraîchage : planches lues normalement", async () => {
    mocks.requireAuthApi.mockResolvedValue({ session: { user: { id: "u1", modulesExploitation: ["maraichage"] } }, error: null })
    await GET(new NextRequest("http://localhost/api/jardin"))
    expect(mocks.plancheFindMany).toHaveBeenCalledTimes(1)
  })
})
