import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ boutiqueFindMany: vi.fn(), userFindUnique: vi.fn(), serviceAutorise: vi.fn(), verdicts: vi.fn() }))

vi.mock("@/lib/prisma", () => ({ default: { boutique: { findMany: mocks.boutiqueFindMany }, user: { findUnique: mocks.userFindUnique } } }))
vi.mock("@/lib/abonnement/serveur", () => ({ serviceAutorise: mocks.serviceAutorise }))
vi.mock("@/lib/recolte/dar", () => ({ chargerVerdictsDarProduitsBoutique: mocks.verdicts }))

import robots from "@/app/robots"
import { boutiquesIndexables, proprietaireIndexable, vitrineIndexable } from "./indexable"

const jour = new Date("2026-12-01T00:00:00Z")
const boutique = (slug: string, userId: string, user: { role: string; email: string }, produits: number[]) => ({
  slug, userId, user, updatedAt: jour, produits: produits.map((id) => ({ id, updatedAt: jour })),
})

/**
 * Search Console, 2026-12-17 : le sitemap proposait la ferme de démonstration,
 * des boutiques d'essai et des adresses qui répondent 404.
 */
describe("vitrines proposées aux moteurs de recherche", () => {
  beforeEach(() => {
    mocks.boutiqueFindMany.mockReset()
    mocks.serviceAutorise.mockReset()
    mocks.verdicts.mockReset()
    mocks.serviceAutorise.mockResolvedValue(true)
    mocks.verdicts.mockResolvedValue(new Map())
  })

  it("écarte la démonstration et les administrateurs, casse de l'adresse comprise", () => {
    expect(proprietaireIndexable({ role: "USER", email: "ferme@example.org" })).toBe(true)
    expect(proprietaireIndexable({ role: "ADMIN", email: "ferme@example.org" })).toBe(false)
    expect(proprietaireIndexable({ role: "USER", email: " Demo@Gleba.fr " })).toBe(false)
  })

  it("ne demande à la base que les boutiques actives hors démonstration et administration", async () => {
    mocks.boutiqueFindMany.mockResolvedValue([])
    await boutiquesIndexables()
    expect(mocks.boutiqueFindMany.mock.calls[0][0].where).toEqual({ active: true, user: { role: { not: "ADMIN" }, email: { not: "demo@gleba.fr" } } })
  })

  it("retire une vitrine sans droit à la vente en ligne et un produit bloqué par un délai avant récolte", async () => {
    mocks.boutiqueFindMany.mockResolvedValue([
      boutique("ferme-a", "u1", { role: "USER", email: "a@example.org" }, [1, 2]),
      boutique("ferme-b", "u2", { role: "USER", email: "b@example.org" }, [3]),
      boutique("demo", "u3", { role: "USER", email: "DEMO@gleba.fr" }, [4]),
    ])
    mocks.serviceAutorise.mockImplementation(async (userId: string) => userId !== "u2")
    mocks.verdicts.mockResolvedValue(new Map([[2, { niveau: "bloquant" }]]))

    expect(await boutiquesIndexables()).toEqual([{ slug: "ferme-a", updatedAt: jour, produits: [{ id: 1, updatedAt: jour }] }])
  })

  it("une lecture en échec n'écarte que sa boutique", async () => {
    mocks.boutiqueFindMany.mockResolvedValue([
      boutique("ferme-a", "u1", { role: "USER", email: "a@example.org" }, [1]),
      boutique("ferme-b", "u2", { role: "USER", email: "b@example.org" }, [3]),
    ])
    mocks.serviceAutorise.mockImplementation(async (userId: string) => { if (userId === "u1") throw new Error("panne"); return true })
    const journal = vi.spyOn(console, "error").mockImplementation(() => {})
    expect((await boutiquesIndexables()).map((b) => b.slug)).toEqual(["ferme-b"])
    expect(journal).toHaveBeenCalledOnce()
    journal.mockRestore()
  })

  it("dit si une vitrine servie peut être indexée", async () => {
    mocks.userFindUnique.mockResolvedValueOnce({ role: "USER", email: "a@example.org" }).mockResolvedValueOnce({ role: "ADMIN", email: "x@example.org" }).mockResolvedValueOnce(null)
    expect(await vitrineIndexable("u1")).toBe(true)
    expect(await vitrineIndexable("u2")).toBe(false)
    expect(await vitrineIndexable("u3")).toBe(false)
  })
})

describe("robots.txt", () => {
  const regles = robots().rules
  const regle = Array.isArray(regles) ? regles[0] : regles
  const interdits = regle.disallow as string[]

  it("ferme les espaces à session qu'un robot suivait jusqu'à la page de connexion", () => {
    for (const chemin of ["/admin", "/apercu", "/invitation", "/boutique$"]) expect(interdits).toContain(chemin)
  })

  it("laisse lisibles les vitrines et les pages qui portent un noindex", () => {
    // Bloquer /login ou /register empêcherait de lire leur noindex.
    for (const chemin of ["/boutique", "/boutique/", "/login", "/register", "/mot-de-passe-oublie", "/reset-password", "/referentiel"]) expect(interdits).not.toContain(chemin)
  })
})
