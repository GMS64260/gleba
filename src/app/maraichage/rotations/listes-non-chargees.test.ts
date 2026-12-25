// @vitest-environment jsdom

import * as React from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { BioagresseursEspeceTab } from "@/components/especes/EspeceTabs"
import RotationsPage from "./page"
import EditRotationPage from "./[id]/page"

const m = vi.hoisted(() => ({
  router: { push: vi.fn() },
  params: { id: "Rotation-4-ans" },
  session: { user: { id: "ferme-test", role: "USER" } },
  toast: vi.fn(),
}))
vi.mock("next/navigation", () => ({ useRouter: () => m.router, useParams: () => m.params }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: m.session }) }))
vi.mock("@/hooks/use-toast", () => {
  const rendu = { toast: m.toast }
  return { useToast: () => rendu }
})
vi.mock("@/components/shell/AppHeader", async () => {
  const R = await import("react")
  return { AppHeader: () => null, PageToolbar: ({ children }: { children: React.ReactNode }) => R.createElement("div", null, children) }
})

const rotation = {
  id: "Rotation-4-ans", version: 1, active: true, nbAnnees: 1, notes: null, planches: [], _count: { planches: 0 },
  details: [{ id: 1, annee: 1, itpId: "itp-1", itp: { id: "itp-1", nom: "Tomate serre", espece: { id: "Tomate", nom: "Tomate", couleur: null } } }],
}
/** Adresses qui répondent 500, comme une base ou un serveur momentanément indisponible. */
let enPanne: string[]

beforeEach(() => {
  vi.clearAllMocks()
  enPanne = []
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (enPanne.some((debut) => url.startsWith(debut))) return Response.json({ error: "panne" }, { status: 500 })
    if (url.startsWith("/api/rotations?")) return Response.json({ data: [rotation], totalPages: 1 })
    if (url.startsWith("/api/rotations/")) return Response.json(rotation)
    return Response.json({ data: [] })
  }))
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const texte = () => document.body.textContent ?? ""

describe("Une liste qui n'a pas pu être lue n'est pas une liste vide", () => {
  it("rotations : dit l'échec, puis « Réessayer » affiche la liste", async () => {
    enPanne = ["/api/rotations?"]
    render(React.createElement(RotationsPage))
    expect((await screen.findByRole("alert")).textContent).toContain("Les rotations n’ont pas pu être chargées.")
    expect(texte()).not.toContain("Aucune rotation trouvée")

    enPanne = []
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))
    expect((await screen.findAllByText("Rotation-4-ans")).length).toBeGreaterThan(0)
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("planches d'une rotation : dit l'échec au lieu de « Aucune planche disponible »", async () => {
    enPanne = ["/api/planches"]
    render(React.createElement(EditRotationPage))
    expect((await screen.findByRole("alert")).textContent).toContain("Vos planches n'ont pas pu être chargées.")
    expect(texte()).not.toContain("Aucune planche disponible")
  })

  it("bioagresseurs d'une espèce : dit l'échec au lieu de « Aucun bioagresseur référencé »", async () => {
    enPanne = ["/api/maraichage/especes/"]
    render(React.createElement(BioagresseursEspeceTab, { especeId: "Tomate" }))
    expect((await screen.findByRole("alert")).textContent).toContain("Les bioagresseurs de cette espèce n'ont pas pu être chargés.")
    expect(texte()).not.toContain("Aucun bioagresseur")
  })
})
