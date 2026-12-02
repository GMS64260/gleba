// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// Objets stables : un objet neuf à chaque rendu relancerait les chargements.
const stables = vi.hoisted(() => ({ recherche: new URLSearchParams(), fond: { fond: null, loading: false } }))
vi.mock("next/navigation", () => ({ useSearchParams: () => stables.recherche }))
vi.mock("@/hooks/use-fond-plan", () => ({ useFondPlan: () => stables.fond }))
vi.mock("@/components/garden/garden3d", () => ({ Garden3DView: () => null }))
vi.mock("@/components/meteo/PluviometriePlanche", () => ({ PluviometriePlanche: () => null }))

import Jardin3DPage from "./page"

beforeEach(() => {
  // Seule l'horloge est figée : les minuteries restent réelles pour findBy.
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(2026, 11, 1, 10, 0, 0))
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    // Un objet suffit à afficher la scène et sa barre de temps.
    if (url === "/api/objets-jardin?parcelle=all") return Response.json([{ id: "objet-fictif", type: "serre" }])
    if (url === "/api/jardin?parcelle=all" || url === "/api/arbres?parcelle=all" || url === "/api/carte") return Response.json([])
    throw new Error(`Requête inattendue : ${url}`)
  }))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("vue 3D — « +1 an »", () => {
  it("avance d'une année civile, même quand l'année traverse un 29 février (D376)", async () => {
    render(createElement(Jardin3DPage))
    const plusUnAn = await screen.findByRole("button", { name: "+1 an" })
    expect(screen.getByText("1 décembre 2026")).toBeTruthy()

    fireEvent.click(plusUnAn)
    expect(screen.getByText("1 décembre 2027")).toBeTruthy()

    // 2028 est bissextile : 365 jours fixes menaient au 30 novembre 2028.
    fireEvent.click(plusUnAn)
    expect(screen.getByText("1 décembre 2028")).toBeTruthy()
  })
})
