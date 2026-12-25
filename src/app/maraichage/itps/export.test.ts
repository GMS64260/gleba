// @vitest-environment jsdom

import * as React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import ITPsPage from "./page"

const m = vi.hoisted(() => ({ router: { push: vi.fn() }, session: { user: { id: "ferme-test" } }, toast: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => m.router }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: m.session }) }))
vi.mock("@/hooks/use-toast", () => {
  const rendu = { toast: m.toast }
  return { useToast: () => rendu }
})
vi.mock("@/components/avis/AvisDialog", () => ({ AvisDialog: () => null }))
vi.mock("@/components/shell/AppHeader", async () => {
  const R = await import("react")
  return { AppHeader: () => null, PageToolbar: ({ children }: { children: React.ReactNode }) => R.createElement("div", null, children) }
})

const itp = (id: string, nom: string) => ({
  id, nom, userId: "ferme-test", origine: "perso", partageCommunaute: false, espece: { id: "e1", nom: "Épinard", couleur: null },
  semaineSemis: 10, semainePlantation: null, semaineImplantationDebut: null, semaineImplantationFin: null, semaineRecolte: 18, semaineRecolteFin: null,
  typePlanche: "Plein champ", statutValidation: "personnel", zoneClimat: null, sourceReference: null, _count: { rotationsDetails: 0, cultures: 0 },
})
let fichiers: Blob[]
let listeEntiereEnPanne: boolean

beforeEach(() => {
  vi.clearAllMocks()
  fichiers = []
  listeEntiereEnPanne = false
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (!url.startsWith("/api/itps?")) return Response.json(null, { status: 404 })
    if (!url.includes("pageSize=1000")) return Response.json({ data: [itp("i1", "Épinard de mars")], totalPages: 2 })
    if (listeEntiereEnPanne) return Response.json({ error: "panne" }, { status: 500 })
    return Response.json({ data: [itp("i1", "Épinard de mars"), itp("i2", "Épinard ; récolte d'été")], totalPages: 1 })
  }))
  URL.createObjectURL = vi.fn((b: Blob) => { fichiers.push(b); return "blob:fictif" }) as never
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

async function exporter() {
  render(React.createElement(ITPsPage))
  await screen.findAllByText("Épinard de mars")
  fireEvent.click(screen.getByRole("button", { name: "Export" }))
  await waitFor(() => expect(fichiers).toHaveLength(1))
  const lecteur = new FileReader()
  const octets = await new Promise<number[]>((lu) => {
    lecteur.onload = () => lu(Array.from(new Uint8Array(lecteur.result as ArrayBuffer)))
    lecteur.readAsArrayBuffer(fichiers[0])
  })
  return { octets, texte: new TextDecoder().decode(Uint8Array.from(octets)) }
}

describe("Export CSV des itinéraires", () => {
  it("s'ouvre dans Excel avec ses accents : marque UTF-8 en tête, toute la liste, colonnes tenues", async () => {
    const { octets, texte } = await exporter()
    expect(octets.slice(0, 3)).toEqual([0xef, 0xbb, 0xbf])
    const lignes = texte.trim().split(/\r?\n/)
    expect(lignes[0]).toContain("Début implantation")
    expect(lignes).toHaveLength(3)
    expect(lignes[2]).toContain('"Épinard ; récolte d\'été"')
    expect(m.toast).not.toHaveBeenCalled()
  })

  it("dit que le fichier est incomplet quand la liste entière n'a pas pu être lue", async () => {
    listeEntiereEnPanne = true
    const { texte } = await exporter()
    expect(texte.trim().split(/\r?\n/)).toHaveLength(2)
    expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Export incomplet" }))
  })
})
