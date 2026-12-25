import { beforeEach, describe, expect, it, vi } from "vitest"

const lectures = vi.hoisted(() => ({
  planche: { findMany: vi.fn() },
  arbre: { findMany: vi.fn() },
  objetJardin: { findMany: vi.fn() },
  fondPlan: { findUnique: vi.fn() },
  parcelleGeo: { findMany: vi.fn(), aggregate: vi.fn() },
}))

vi.mock("@/lib/prisma", () => ({
  default: {
    ...lectures,
    userPreference: { findUnique: async () => null },
    exploitation: { findUnique: async () => null },
  },
}))
vi.mock("@/lib/abonnement/serveur", () => ({ chargerAccesService: async () => ({ ateliers: [] }) }))
import { composerAujourdhui } from "./composition.server"

type Session = Parameters<typeof composerAujourdhui>[0]
const session = { user: { id: "ferme", acteurId: "membre" } } as Session

beforeEach(() => {
  vi.clearAllMocks()
  lectures.planche.findMany.mockResolvedValue([])
  lectures.objetJardin.findMany.mockResolvedValue([])
  lectures.arbre.findMany.mockResolvedValue([])
  lectures.fondPlan.findUnique.mockResolvedValue(null)
  lectures.parcelleGeo.findMany.mockResolvedValue([])
})

describe("plan de l'accueil", () => {
  it("montre aussi les planches non positionnées, sans modifier la source", async () => {
    const p = { id: "p", nom: "P1", posX: null, posY: null, cultures: [{ id: 2 }] }
    lectures.planche.findMany.mockResolvedValue([p])
    const { plan } = await composerAujourdhui(session)
    expect(lectures.planche.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "ferme" } }))
    expect(plan.planches).toMatchObject([{ id: "p", posX: 0, posY: 0.5, etat: "en-place" }])
    expect(plan.placementsAutomatiques).toBe(1)
    expect(p.posY).toBeNull()
    expect(lectures.parcelleGeo.findMany).not.toHaveBeenCalled()
  })

  it("en janvier, la planche d'ail est en place et celle prévue pour mai est libre", async () => {
    const base = { posX: 0, posY: 0, largeur: 1, longueur: 5, rotation2D: 0 }
    const dates = { dateSemis: null, finRecolte: null, itp: null, espece: { vivace: false } }
    lectures.planche.findMany.mockResolvedValue([
      { ...base, id: "ail", nom: "A", cultures: [{ ...dates, annee: 2026, datePlantation: new Date("2026-10-20"), dateRecolte: new Date("2027-06-20") }] },
      { ...base, id: "tomate", nom: "B", cultures: [{ ...dates, annee: 2027, datePlantation: new Date("2027-05-15"), dateRecolte: new Date("2027-07-20") }] },
    ])
    const { plan } = await composerAujourdhui(session, { maintenant: new Date(2027, 0, 4, 10) })
    expect(plan.planches.map((p) => [p.id, p.etat])).toEqual([["ail", "en-place"], ["tomate", "libre"]])
  })

  it("respecte les modules d'un membre et conserve le verger seul", async () => {
    lectures.arbre.findMany.mockResolvedValue([{ id: 1, posX: 0, posY: 0, envergure: 2 }])
    const { plan } = await composerAujourdhui({ user: { ...session.user, modulesExploitation: ["verger"] } } as Session)
    expect(lectures.planche.findMany).not.toHaveBeenCalled()
    expect(plan.arbres).toHaveLength(1)
    expect(lectures.parcelleGeo.findMany).not.toHaveBeenCalled()
  })

  it("ne lit pas le verger si le membre n'y a pas accès et montre le fond seul", async () => {
    lectures.fondPlan.findUnique.mockResolvedValue({ id: "f" })
    const { plan } = await composerAujourdhui({ user: { ...session.user, modulesExploitation: ["maraichage"] } } as Session)
    expect(lectures.arbre.findMany).not.toHaveBeenCalled()
    expect(plan.fondGlobal).toBe(true)
  })

  it("réutilise la carte et compte les parcelles au-delà de la limite du dessin", async () => {
    lectures.parcelleGeo.findMany.mockResolvedValue(Array.from({ length: 60 }, (_, i) => ({
      id: String(i), nom: "Pré", geometry: '{"type":"Polygon","coordinates":[[[0,0],[1,1],[0,1],[0,0]]]}', surface: 1,
    })))
    lectures.parcelleGeo.aggregate.mockResolvedValue({ _count: 82, _sum: { surface: 94 } })
    const { plan, optionnelles } = await composerAujourdhui(session, { tuiles: ["carte"] })
    expect(lectures.parcelleGeo.findMany).toHaveBeenCalledTimes(1)
    expect(lectures.parcelleGeo.aggregate).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "ferme" } }))
    expect(plan.carte).toMatchObject({ nbParcelles: 82, surfaceHa: 94 })
    expect(plan.carte).toBe(optionnelles.carte)
    expect(plan.carte?.vignette.formes.length).toBe(60)
  })
})
