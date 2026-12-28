// @vitest-environment jsdom
/** Conseiller d'irrigation sans culture à montrer : il nomme le périmètre et garde la nappe. */
import { createElement } from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/hooks/use-acces-service", () => ({ useAccesService: () => ({ acces: { meteo: true } }) }))
const toast = vi.hoisted(() => () => {})
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
import { IrrigationAdvisor } from "./IrrigationAdvisor"

let nappe: () => Response
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => String(url).startsWith("/api/meteo/nappe")
    ? nappe()
    : Response.json({ recommandations: [], total: 0, totalCultures: 0, urgentes: 0, cached: false, cachedAt: new Date().toISOString(), cacheAgeMinutes: 0 })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const afficher = () => render(createElement(IrrigationAdvisor, { parcelleId: "p1", lat: 47.08, lng: 2.4, scopeLabel: "Les Prés" }))

describe("IrrigationAdvisor sans culture", () => {
  it("affiche quand même le niveau de la nappe, et dit sur quelle parcelle rien n'est à analyser", async () => {
    nappe = () => Response.json({
      station: { code: "S1", commune: "Nohant-Vic", departement: "Indre", distance_km: 12.4 },
      nappe: { niveauActuel: 171.2, profondeurActuelle: 13.4, tendance: "baisse", variationMensuelle: -0.3, dateReleve: new Date().toISOString().slice(0, 10) },
    })
    afficher()
    expect(await screen.findByText(/Nappe : Nohant-Vic/)).toBeTruthy()
    expect(screen.getByText("Aucune culture en place à analyser · Les Prés")).toBeTruthy()
  })

  it("ne montre pas une altitude en guise de profondeur, et garde station, date et tendance", async () => {
    nappe = () => Response.json({
      station: { code: "S2", commune: "Les Brouzils", departement: "Vendée", distance_km: 3.1 },
      nappe: { niveauActuel: 69.2, profondeurActuelle: null, profondeurIncoherente: true, tendance: "hausse", variationMensuelle: 0.59, dateReleve: new Date().toISOString().slice(0, 10) },
    })
    afficher()
    expect(await screen.findByText(/Profondeur indisponible/)).toBeTruthy()
    expect(screen.getByText(/Nappe : Les Brouzils/)).toBeTruthy()
    expect(screen.getByTitle("En hausse")).toBeTruthy()
    expect(document.body.textContent).toContain("+0,59 m/mois")
    expect(document.body.textContent).not.toContain("69,2")
  })

  it("dit que la nappe est indisponible", async () => {
    nappe = () => new Response(null, { status: 503 })
    afficher()
    expect(await screen.findByText(/niveau momentanément indisponible/)).toBeTruthy()
  })
})
