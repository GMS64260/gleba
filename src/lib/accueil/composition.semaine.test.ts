import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Une tâche de la semaine non faite le jour prévu reste à faire le lendemain.
 * `getTachesPotager` ne la compte en retard qu'à la fin de la semaine (ou de la
 * fenêtre de récolte) : la liste du jour l'oubliait entre les deux et
 * annonçait « Rien d'urgent ».
 */

const mocks = vi.hoisted(() => ({ getTachesPotager: vi.fn() }))

vi.mock("@/lib/prisma", () => {
  const modele = new Proxy(
    {},
    {
      get: (_c, methode) => async () => {
        if (methode === "count") return 0
        return methode === "findMany" ? [] : null
      },
    },
  )
  const planche = {
    findMany: async () => [
      { id: "planche-P3", nom: "P3", posX: 1, posY: 1, largeur: 1, longueur: 8, rotation2D: 0, cultures: [{ id: 3 }] },
    ],
  }
  return { default: new Proxy({}, { get: (_c, nom) => (nom === "planche" ? planche : modele) }) }
})
vi.mock("@/lib/taches-potager", () => ({ getTachesPotager: mocks.getTachesPotager }))
vi.mock("@/lib/kpi", () => ({ getKpiMaraichage: vi.fn().mockResolvedValue(null), getKpiCompta: vi.fn().mockResolvedValue(null) }))
vi.mock("@/lib/elevage/agenda.server", () => ({ chargerAgendaElevage: vi.fn().mockResolvedValue(null) }))
vi.mock("@/lib/elevage/declarations-reglementaires.server", () => ({
  chargerDeclarationsReglementaires: vi.fn().mockResolvedValue(null),
}))

import { composerAujourdhui } from "./composition.server"
import type { SessionExploitation } from "@/lib/auth-utils"

const tache = (id: number, especeNom: string, planche: string, date: Date, retardJours = 0, fait = false) => ({
  id, especeId: especeNom, especeNom, varieteId: null, varieteNom: null,
  plancheId: planche, plancheRefId: `planche-${planche}`,
  date: date.toISOString(), fait, couleur: null, retardJours, horsSaison: null, unite: "kg",
})

const session = { user: { id: "u1", acteurId: "u1", modulesExploitation: ["maraichage"] } } as unknown as SessionExploitation
// Mercredi 13 mai 2026.
const maintenant = new Date(2026, 4, 13, 9, 0)

beforeEach(() => {
  mocks.getTachesPotager.mockResolvedValue({
    semis: [
      tache(1, "Radis", "P1", new Date(2026, 4, 11)),
      tache(4, "Navet", "P1", new Date(2026, 4, 15)),
      tache(5, "Carotte", "P1", new Date(2026, 4, 11), 0, true),
    ],
    plantations: [tache(2, "Tomate", "P2", new Date(2026, 4, 12))],
    // Fenêtre de récolte ouverte le 4 mai et pas encore refermée : aucun retard.
    recoltes: [
      tache(3, "Laitue", "P3", new Date(2026, 4, 4)),
      tache(6, "Fraise", "P4", new Date(2026, 4, 16)),
    ],
    irrigation: [],
    irrigationHorsTournee: [],
    stats: { enRetard: 0 },
  })
})

describe("composerAujourdhui : tâches de la semaine non faites", () => {
  it("garde le semis de lundi, la plantation d'hier et la récolte en cours, sans les dire en retard", async () => {
    const { elements, reperes } = await composerAujourdhui(session, { maintenant })
    const ligne = (id: string) => elements.find((e) => e.id === id)

    expect(ligne("semis:1")).toMatchObject({ meta: ["prévu il y a 2 j"], etat: "info", retardJours: 0 })
    expect(ligne("plantation:2")).toMatchObject({ meta: ["prévue hier"], etat: "info", retardJours: 0 })
    expect(ligne("recolte:3")).toMatchObject({ meta: ["prête depuis 9 j"], etat: "info", retardJours: 0 })
    // Ni l'avenir ni ce qui est fait.
    expect(elements).toHaveLength(3)
    expect(reperes.semaine).toMatchObject({ enRetard: 0 })
  })

  it("peint la planche « à récolter » et ne remet pas la récolte en cours parmi celles à venir", async () => {
    const { plan, optionnelles } = await composerAujourdhui(session, { maintenant, tuiles: ["recoltes-semaine"] })
    expect(plan.planches[0]).toMatchObject({ id: "planche-P3", etat: "recolter" })
    expect(optionnelles.recoltesSemaine?.map((r) => r.cultureId)).toEqual([6])
  })
})

describe("composerAujourdhui : tâches illisibles", () => {
  it("ne dit pas « 0 tâche, rien en retard » quand la lecture a échoué", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    mocks.getTachesPotager.mockRejectedValue(new Error("base indisponible"))
    const { reperes, sourcesEnErreur } = await composerAujourdhui(session, { maintenant })
    expect(sourcesEnErreur).toContain("tâches")
    expect(reperes.semaine).toBeNull()
  })
})
