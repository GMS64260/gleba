// @vitest-environment jsdom
/** Pluie d'une planche : le compteur « sans pluie » compte aujourd'hui, comme le conseil d'irrigation. */
import { createElement } from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/hooks/use-acces-service", () => ({ useAccesService: () => ({ acces: { meteo: true } }) }))
import { PluviometriePlanche } from "./PluviometriePlanche"

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

async function afficher(joursSansPluie: number) {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    plancheId: "pl1", plancheNom: "A1", parcelleId: "p1", parcelleNom: "Les Prés", typePlanche: "Plein champ", sousAbri: false,
    pluviometrie: { previsions: [], historique: [{ date: "2026-07-15", mm: 22 }], total7j: 22, total30j: 40, joursSansPluie, prochainePluie: null, prochaineQuantite: 0 },
  })))
  render(createElement(PluviometriePlanche, { plancheId: "pl1" }))
  await screen.findByText("22 mm")
}

describe("PluviometriePlanche", () => {
  it("22 mm tombés hier : l'écran ne dit pas « pas de pluie hier »", async () => {
    await afficher(1)
    expect(screen.queryByText(/pluie significative hier|sans pluie significative/)).toBeNull()
  })

  it("compte les jours secs", async () => {
    await afficher(4)
    expect(screen.getByText("4 jours sans pluie significative")).toBeTruthy()
  })
})
