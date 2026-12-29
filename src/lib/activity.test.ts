import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ ecrire: vi.fn(), enTetes: vi.fn(), auth: vi.fn() }))
vi.mock("next/headers", () => ({ headers: m.enTetes }))
vi.mock("./prisma", () => ({ default: { $executeRaw: m.ecrire, abonnementGleba: { findUnique: vi.fn(async () => null) } } }))
vi.mock("./auth", () => ({ auth: m.auth }))
vi.mock("next/navigation", () => ({ redirect: vi.fn() }))
vi.mock("./compte-actif", () => ({ lireEtatSession: vi.fn(async () => ({ actif: true, role: "USER" })) }))
vi.mock("./exploitation/membres", () => ({
  resoudreContexteExploitation: vi.fn(async (id: string) => ({ tenantId: id, acteurId: id, role: "PROPRIETAIRE", modules: null, estProprietaire: true, peutEcrire: true })),
}))
vi.mock("./abonnement/serveur", () => ({
  abonnementsActifs: () => false, chargerAccesService: vi.fn(async () => ({ etat: "libre" })), demarrerEssai: vi.fn(),
  refusAbonnementApi: vi.fn(async () => null),
}))
vi.mock("./abonnement/stripe", () => ({
  creerCheckout: vi.fn(), creerPortail: vi.fn(), paiementsDisponibles: () => false, resilier: vi.fn(), ErreurFacturation: class extends Error {},
}))

import { GET as lireAbonnement } from "@/app/api/abonnement/route"
import { requireAuthApi } from "./auth-utils"
import { touchActivity } from "./activity"

/** En-têtes tels que `src/middleware.ts` les pose. */
const requeteCourante = (chemin: string, methode = "GET") =>
  m.enTetes.mockResolvedValue(new Headers({ "x-gleba-chemin": chemin, "x-gleba-methode": methode }))
/** L'écriture n'est pas attendue par l'appelant : laisser passer les promesses. */
const finir = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }
const toucher = async (id: string) => { touchActivity(id); await finir() }
const jours = () => m.ecrire.mock.calls.map(([, id, jour]) => `${id} ${jour}`)

describe("jours d'activité : une visite, pas un onglet oublié", () => {
  let numero = 0
  let compte = ""
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2030-01-01T10:00:00Z"))
    m.ecrire.mockResolvedValue(1)
    compte = `compte-${++numero}`
    m.auth.mockImplementation(async () => ({ user: { id: compte, email: "fictif@example.invalid", role: "USER" } }))
  })
  afterEach(() => vi.useRealTimers())

  it.each(["/api/abonnement", "/api/caisse/contexte"])("la relance automatique de %s ne compte pas", async (chemin) => {
    requeteCourante(chemin)
    await toucher(compte)
    expect(jours()).toEqual([])
  })

  it("elle n'empêche pas de compter la vraie visite qui suit le même jour", async () => {
    requeteCourante("/api/abonnement")
    await toucher(compte)
    requeteCourante("/api/accueil/aujourdhui")
    await toucher(compte)
    expect(jours()).toEqual([`${compte} 2030-01-01`])
  })

  it("un onglet laissé ouvert plusieurs jours ne compte que le jour de la visite", async () => {
    requeteCourante("/api/accueil/aujourdhui")
    await toucher(compte)
    requeteCourante("/api/abonnement")
    for (const jour of ["2030-01-02", "2030-01-03"]) {
      vi.setSystemTime(new Date(`${jour}T10:00:00Z`))
      await toucher(compte)
    }
    expect(jours()).toEqual([`${compte} 2030-01-01`])
  })

  it("souscrire sur la même adresse est un geste : il compte", async () => {
    requeteCourante("/api/abonnement", "POST")
    await toucher(compte)
    expect(jours()).toEqual([`${compte} 2030-01-01`])
  })

  it("des appels simultanés n'écrivent qu'une fois", async () => {
    requeteCourante("/api/carte")
    touchActivity(compte); touchActivity(compte); touchActivity(compte)
    await finir()
    expect(jours()).toHaveLength(1)
  })

  it("sans en-têtes lisibles, l'appel compte ; une écriture en échec est retentée", async () => {
    const journal = vi.spyOn(console, "error").mockImplementation(() => {})
    m.enTetes.mockRejectedValue(new Error("hors requête"))
    m.ecrire.mockRejectedValueOnce(new Error("base indisponible"))
    await toucher(compte)
    await toucher(compte)
    expect(jours()).toHaveLength(2)
    expect(journal).toHaveBeenCalledOnce()
    journal.mockRestore()
  })

  it("de bout en bout : la route relue par chaque page ne compte pas, une autre garde d'API si", async () => {
    requeteCourante("/api/abonnement")
    expect((await lireAbonnement()).status).toBe(200)
    await finir()
    expect(jours()).toEqual([])
    requeteCourante("/api/carte")
    expect((await requireAuthApi()).error).toBeNull()
    await finir()
    expect(jours()).toEqual([`${compte} 2030-01-01`])
  })
})
