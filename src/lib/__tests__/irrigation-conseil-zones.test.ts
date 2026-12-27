/**
 * Conseil d'irrigation et parcelles : quelle météo sert une planche sans
 * parcelle, une parcelle sur le méridien de Greenwich, et quel lieu le bandeau
 * de la page Irriguer résume quand l'exploitation en a plusieurs.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

type Parcelle = { id: string; nom: string; centroidLat: number; centroidLng: number; typeSol: string | null; createdAt: Date }
const m = vi.hoisted(() => ({ cultures: vi.fn(), parcelles: [] as Parcelle[], meteo: vi.fn() }))

vi.mock("@/lib/prisma", () => ({
  default: {
    culture: { findMany: m.cultures },
    parcelleGeo: {
      // Sans ordre demandé, la base rend les lignes dans un ordre quelconque :
      // ici la plus récente d'abord.
      findFirst: async ({ where, orderBy }: { where?: { id?: { not?: string } }; orderBy?: unknown }) => {
        const ordre = JSON.stringify(orderBy ?? "")
        const sens = ordre.includes('"createdAt":"asc"') ? 1 : -1
        return m.parcelles
          .filter((p) => p.id !== where?.id?.not)
          .sort((a, b) => sens * (a.createdAt.getTime() - b.createdAt.getTime()))[0] ?? null
      },
    },
  },
}))
vi.mock("@/lib/abonnement/serveur", () => ({ exigerCapacite: vi.fn() }))
vi.mock("@/lib/cache-helper", () => ({ getOrFetch: vi.fn() }))
vi.mock("@/lib/meteo", () => ({ fetchOpenMeteoForecast: vi.fn(), fetchOpenMeteoHistory: vi.fn() }))
vi.mock("@/lib/irrigation/arrosages-saisis", async (original) => ({
  ...(await original<typeof import("@/lib/irrigation/arrosages-saisis")>()),
  chargerArrosagesSaisis: vi.fn(async () => new Map()),
}))
vi.mock("@/lib/irrigation/meteo-bilan", async (original) => ({
  ...(await original<typeof import("@/lib/irrigation/meteo-bilan")>()),
  chargerMeteoBilan: m.meteo,
}))

import { computeConseilIrrigation } from "@/lib/irrigation-conseil"
import { ajouterJours, jourLocalIso, type MeteoBilan } from "@/lib/irrigation/meteo-bilan"

const ANNEE = new Date().getFullYear()
const NORD: Parcelle = { id: "nord", nom: "Nord", centroidLat: 48.6, centroidLng: 2.1, typeSol: null, createdAt: new Date("2025-03-01") }
const SUD: Parcelle = { id: "sud", nom: "Sud", centroidLat: 43.3, centroidLng: -0.4, typeSol: null, createdAt: new Date("2026-02-01") }

function culture(id: number, parcelle: Pick<Parcelle, "id" | "centroidLat" | "centroidLng"> | null) {
  return {
    id, especeId: "tomate", varieteId: null, plancheId: `p${id}`, aIrriguer: true, derniereIrrigation: null,
    plantationFaite: true, semisFait: false, dateSemis: null, datePlantation: new Date(Date.now() - 40 * 86_400_000),
    dateRecolte: null, finRecolte: null, nbRangs: 2, longueur: 10, variete: null,
    espece: { id: "tomate", nom: "Tomate", couleur: null, besoinEau: 4, irrigation: null, vivace: false },
    planche: {
      id: `p${id}`, nom: `P${id}`, ilot: "A", type: "Plein champ", irrigation: null,
      surface: 10, largeur: 1, longueur: 10, retentionEau: null, typeSol: null,
      parcelleGeo: parcelle ? { ...parcelle, typeSol: null } : null,
    },
  }
}

/** Trente jours secs, avec `hier` mm tombés hier. */
function meteo(hier: number): MeteoBilan {
  const aujourdhui = jourLocalIso(new Date())
  return {
    historique: Array.from({ length: 30 }, (_, i) => ({ date: ajouterJours(aujourdhui, i - 30), pluie: i === 29 ? hier : 0, et0: 4 })),
    aujourdhui: { date: aujourdhui, pluie: 0, et0: 4 },
    previsions: Array.from({ length: 7 }, (_, i) => ({ date: ajouterJours(aujourdhui, i + 1), pluie: 0, et0: 4 })),
    decalageUtcS: 3600,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  m.parcelles = [NORD, SUD]
  m.meteo.mockImplementation(async () => meteo(0))
})

describe("planche sans parcelle", () => {
  it("prend toujours la météo de la parcelle la plus ancienne, et le conseil la nomme", async () => {
    m.cultures.mockResolvedValue([culture(1, null)])
    const conseil = await computeConseilIrrigation("u1", ANNEE)
    expect(m.meteo).toHaveBeenCalledTimes(1)
    expect(m.meteo).toHaveBeenCalledWith(48.6, 2.1)
    expect(conseil.data[0].raisonUrgence).toContain("Planche sans parcelle localisée : météo de « Nord ».")
  })

  it("une seule parcelle localisée : aucun doute sur le lieu, rien à ajouter", async () => {
    m.parcelles = [NORD]
    m.cultures.mockResolvedValue([culture(1, null)])
    expect((await computeConseilIrrigation("u1", ANNEE)).data[0].raisonUrgence).not.toContain("météo de")
  })

  it("une planche rattachée à sa parcelle garde sa propre météo", async () => {
    m.cultures.mockResolvedValue([culture(1, SUD)])
    const conseil = await computeConseilIrrigation("u1", ANNEE)
    expect(m.meteo).toHaveBeenCalledWith(43.3, -0.4)
    expect(conseil.data[0].raisonUrgence).not.toContain("météo de")
  })
})

describe("bandeau météo de la page Irriguer", () => {
  it("plusieurs lieux : résume celui qui porte le plus de cultures, quel que soit l'ordre des réponses", async () => {
    m.cultures.mockResolvedValue([culture(1, SUD), culture(2, NORD), culture(3, NORD)])
    for (const lent of [48.6, 43.3]) {
      m.meteo.mockImplementation(async (lat: number) => {
        if (lat === lent) await new Promise((r) => setTimeout(r, 5))
        return meteo(lat === 48.6 ? 25 : 0)
      })
      expect((await computeConseilIrrigation("u1", ANNEE)).meteo?.pluie48h).toBe(25)
    }
  })
})
