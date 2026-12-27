// @vitest-environment jsdom
/**
 * Fiche d'une rotation : le plan est un référentiel partagé, réservé à
 * l'administrateur ; y rattacher ses planches reste ouvert à toute ferme.
 * Contre-revue du 2026-12-26 : le verrou du plan couvrait aussi les planches.
 */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ContexteDroitEcriture } from "@/components/exploitation/ZoneSaisie"
import EditRotationPage from "./page"

const m = vi.hoisted(() => ({
  router: { push: vi.fn(), refresh: vi.fn() },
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
  id: "Rotation-4-ans", version: 1, active: true, nbAnnees: 1, notes: "Notes du plan", planches: [], _count: { planches: 0 },
  details: [{ id: 1, annee: 1, itpId: null, itp: null }],
}
const planches = ["P1", "P2", "P3"].map((nom) => ({ id: `id-${nom}`, nom, ilot: null, rotationId: null }))
const envois = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method) {
      envois(url, init.method, JSON.parse(String(init.body)))
      return Response.json({ count: 2, planches: planches.slice(0, 2) })
    }
    if (url.startsWith("/api/rotations/")) return Response.json(rotation)
    if (url.startsWith("/api/planches")) return Response.json({ data: planches })
    return Response.json({ data: [] })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const ouvrir = async (peutEcrire = true) => {
  render(createElement(ContexteDroitEcriture.Provider, { value: peutEcrire }, createElement(EditRotationPage)))
  await screen.findByText("P1")
}
/** `click()` du navigateur : un champ d'une zone verrouillée ne répond pas. */
const cocher = (nom: string) => (screen.getByRole("checkbox", { name: new RegExp(`^${nom}`) }) as HTMLInputElement).click()

describe("fiche d'une rotation", () => {
  it("un producteur coche ses planches et les enregistre d'un coup, sans pouvoir modifier le plan", async () => {
    await ouvrir()
    expect(screen.getByRole("status").textContent).toContain("Cochez plus bas les planches qui le suivent.")
    expect(screen.getByDisplayValue("Notes du plan").matches(":disabled")).toBe(true)
    expect(document.body.textContent).toContain("vous pouvez y rattacher vos planches")

    cocher("P1"); cocher("P2")
    await waitFor(() => expect(document.body.textContent).toContain("2 planche(s) cochée(s)"))
    screen.getByRole<HTMLButtonElement>("button", { name: "Enregistrer les planches" }).click()
    await waitFor(() => expect(envois).toHaveBeenCalledWith("/api/rotations/Rotation-4-ans/planches", "PUT", { ajouts: ["id-P1", "id-P2"], retraits: [] }))
  })

  it("en consultation, les planches se lisent sans se cocher", async () => {
    await ouvrir(false)
    cocher("P1")
    fireEvent.click(document.body)
    expect(document.body.textContent).toContain("0 planche(s) cochée(s)")
    expect(document.body.textContent).not.toContain("vous pouvez y rattacher vos planches")
    expect(screen.getByRole("button", { name: "Enregistrer les planches" }).matches(":disabled")).toBe(true)
  })
})
