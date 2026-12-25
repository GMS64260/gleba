// @vitest-environment jsdom

import * as React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import EspecesPage from "./page"

const m = vi.hoisted(() => ({
  router: { push: vi.fn() },
  recherche: new URLSearchParams("type=legume"),
  session: { user: { id: "ferme-test" } },
  toast: vi.fn(),
}))
vi.mock("next/navigation", () => ({ usePathname: () => "/maraichage/especes", useRouter: () => m.router, useSearchParams: () => m.recherche }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: m.session }) }))
vi.mock("@/hooks/use-toast", () => {
  const rendu = { toast: m.toast }
  return { useToast: () => rendu }
})
vi.mock("@/hooks/use-exploitation", () => ({ useExploitation: () => ({ contexte: { tenantId: "ferme-test" } }) }))
vi.mock("@/components/avis/AvisDialog", () => ({ AvisDialog: () => null }))
vi.mock("@/components/shell/AppHeader", async () => {
  const R = await import("react")
  return { AppHeader: () => null, PageToolbar: ({ children }: { children: React.ReactNode }) => R.createElement("div", null, children) }
})

const espece = (nom: string, rendement: number) => ({
  id: nom, nom, type: "legume", rendement, vivace: false, userId: null, origine: "gleba", famille: null, _count: { varietes: 0, cultures: 0 },
})
let fichiers: Blob[]
let listeEntiereEnPanne: boolean

beforeEach(() => {
  vi.clearAllMocks()
  fichiers = []
  listeEntiereEnPanne = false
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (!url.startsWith("/api/especes?")) return Response.json(null, { status: 404 })
    // Une liste demandée sans son filtre rendrait aussi les arbres.
    if (!url.includes("type=legume")) return Response.json({ data: [espece("Pommier", 20)], totalPages: 1 })
    if (url.includes("pageSize=50&")) return Response.json({ data: [espece("Tomate", 6.5)], totalPages: 2 })
    if (listeEntiereEnPanne) return Response.json({ error: "panne" }, { status: 500 })
    return Response.json({ data: [espece("Tomate", 6.5), espece("Topinambour", 3)], totalPages: 1 })
  }))
  URL.createObjectURL = vi.fn((b: Blob) => { fichiers.push(b); return "blob:fictif" }) as never
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

async function exporter() {
  render(React.createElement(EspecesPage))
  await screen.findAllByText("Tomate")
  fireEvent.click(screen.getByRole("button", { name: "Export" }))
  await waitFor(() => expect(fichiers).toHaveLength(1))
  const lecteur = new FileReader()
  const texte = await new Promise<string>((lu) => {
    lecteur.onload = () => lu(String(lecteur.result))
    lecteur.readAsText(fichiers[0])
  })
  return texte.trim().split("\r\n").slice(1).map((l) => l.split(";")).map((c) => [c[0], c[4]])
}

describe("Export CSV des espèces", () => {
  it("porte toute la liste filtrée, pas la seule page affichée, rendement à la virgule", async () => {
    expect(await exporter()).toEqual([['"Tomate"', "6,5"], ['"Topinambour"', "3"]])
    expect(m.toast).not.toHaveBeenCalled()
  })

  it("dit que le fichier est incomplet quand la liste entière n'a pas pu être lue", async () => {
    listeEntiereEnPanne = true
    expect(await exporter()).toEqual([['"Tomate"', "6,5"]])
    expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Export incomplet" }))
  })
})
