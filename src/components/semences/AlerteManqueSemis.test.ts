// @vitest-environment jsdom

import * as React from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { AlerteManqueSemis, ManqueSemisVariete } from "./AlerteManqueSemis"

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const base = { unite: "graines" as const, besoinBrut: 100, besoin: 115, estime: false, margePct: 15, tauxGermination: 80 }
const texte = (manque: Parameters<typeof AlerteManqueSemis>[0]["manque"]) =>
  render(React.createElement(AlerteManqueSemis, { manque })).container.textContent?.replace(/\s/g, " ")

describe("alerte des graines manquantes", () => {
  it("rouge : le dit en toutes lettres, avec besoin et stock", () => {
    const t = texte({ ...base, niveau: "rouge", manque: 20, stock: { graines: 80 } })
    expect(t).toContain("Stock insuffisant : il manque 20 graines")
    expect(t).toContain("Besoin : 100 graines (115 graines avec la marge de germination de 15 %)")
    expect(t).toContain("Stock utilisable : 80 graines")
  })
  it("ambre : besoin couvert, pas la germination", () => {
    const t = texte({ ...base, niveau: "ambre", manque: 1, stock: { graines: 114 } })
    expect(t).toContain("Juste pour la germination : il manque 1 graine")
    expect(t).toContain("Taux de germination de l'espèce : 80 %")
  })
  it("estimation signalée par ≈", () => {
    const t = texte({ ...base, niveau: "rouge", manque: 20, estime: true, stock: { grammes: 0.1 } })
    expect(t).toContain("il manque ≈ 20 graines")
    expect(t).toContain("Stock utilisable : 0,1 g")
  })
  describe("semis direct avec des graines par gramme : en nombre de graines", () => {
    const direct = { ...base, niveau: "rouge" as const, unite: "g" as const, manque: 8, besoinBrut: 20, besoin: 23, grainesParGramme: 100 }
    it("manque, besoin et stock pesé sont estimés, les grammes entre parenthèses", () => {
      const t = texte({ ...direct, stock: { grammes: 12 } })
      expect(t).toContain("il manque ≈ 800 graines (8 g)")
      expect(t).toContain("Besoin : ≈ 2 000 graines (20 g) ; avec la marge de germination de 15 % : ≈ 2 300 graines (23 g).")
      expect(t).toContain("Stock utilisable : ≈ 1 200 graines (12 g).")
    })
    it("un stock compté reste exact", () => {
      const t = texte({ ...direct, manque: 10, estime: true, stock: { grammes: 10, graines: 1000 } })
      expect(t).toContain("il manque ≈ 1 000 graines (10 g)")
      expect(t).toContain("Stock utilisable : 1 000 graines (≈ 10 g).")
      expect(t).not.toContain("≈ ≈")
    })
    it("n'annonce jamais un manque de 0 graine", () => {
      expect(texte({ ...direct, grainesParGramme: 4, manque: 0.01, stock: { grammes: 19.99 } })).toContain("il manque ≈ 1 graine (< 0,1 g)")
    })
    it("sans stock : 0 graine, sans ≈", () => {
      expect(texte({ ...direct, manque: 20, stock: { grammes: 0 } })).toContain("Stock utilisable : 0 graine (0 g).")
    })
  })
  it("non vérifiable, et rien quand le stock couvre", () => {
    expect(texte({ niveau: "non_verifiable", stock: { grammes: 2 } })).toContain("Stock utilisable : 2 g. Le nombre de graines par gramme")
    cleanup()
    expect(texte({ niveau: "couvert" })).toBe("")
  })
})

describe("lecture du stock de la variété choisie", () => {
  const props = {
    espece: { id: "laitue", nom: "Laitue", modeSemis: "plant_repique", margeSecuritePct: 15 },
    varieteId: "v1", surfaceM2: 10, nbPlants: 100, semisPrevu: true, plantationPrevue: true,
  }
  it("affiche le manque de CETTE variété", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: [{ id: "v1", userStockNbGraines: 80 }] })))
    render(React.createElement(ManqueSemisVariete, props))
    expect(await screen.findByText(/il manque 20 graines/)).toBeTruthy()
  })
  it("au-delà de 500 variétés dans l'espèce, demande la sienne par identifiant", async () => {
    const toutes = Array.from({ length: 600 }, (_, i) => ({ id: `v${i}`, userStockNbGraines: 80 }))
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const params = new URL(url, "http://localhost").searchParams
      const id = params.get("id")
      return Response.json({ data: toutes.filter((v) => !id || v.id === id).slice(0, Number(params.get("pageSize") ?? 50)) })
    }))
    render(React.createElement(ManqueSemisVariete, { ...props, varieteId: "v550" }))
    expect(await screen.findByText(/il manque 20 graines/)).toBeTruthy()
  })
  it("lecture en échec : le dit, sans chiffre inventé", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: 503 })))
    render(React.createElement(ManqueSemisVariete, props))
    expect(await screen.findByText(/Stock de semences non lu/)).toBeTruthy()
  })
})
