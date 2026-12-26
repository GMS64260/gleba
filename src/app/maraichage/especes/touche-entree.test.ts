// @vitest-environment jsdom
/**
 * Touche Entrée dans un champ : le navigateur clique le premier bouton d'envoi du
 * formulaire. Un « Annuler » sans type en est un, et quittait la page sans enregistrer.
 */
import * as React from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import EditEspecePage from "./[id]/page"
import NewEspecePage from "./new/page"

const m = vi.hoisted(() => ({
  router: { push: vi.fn() },
  params: { id: "menthe-perso" },
  session: { user: { id: "ferme-test", role: "USER" } },
}))
vi.mock("next/navigation", () => ({
  usePathname: () => "/maraichage/especes",
  useRouter: () => m.router, useParams: () => m.params, useSearchParams: () => new URLSearchParams(),
}))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: m.session }) }))
vi.mock("@/hooks/use-toast", () => {
  const rendu = { toast: vi.fn() }
  return { useToast: () => rendu }
})
vi.mock("@/hooks/use-exploitation", () => ({ useExploitation: () => ({ contexte: { tenantId: "ferme-test" } }) }))
vi.mock("@/components/avis/AvisDialog", () => ({ AvisDialog: () => null }))
vi.mock("@/components/shell/AppHeader", async () => {
  const R = await import("react")
  return { AppHeader: () => null, PageToolbar: ({ children }: { children: React.ReactNode }) => R.createElement("div", null, children) }
})

const menthe = { id: "menthe-perso", nom: "Menthe verte", type: "aromatique", version: 1, uniteRendement: "kg_m2", userId: "ferme-test" }

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.startsWith("/api/familles")) return Response.json([])
    return Response.json(url.startsWith("/api/especes/") ? menthe : { data: [] })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const boutonDeLaToucheEntree = (champ: HTMLElement) =>
  [...champ.closest("form")!.querySelectorAll("button")].find((b) => b.type === "submit")?.textContent

describe("Touche Entrée dans les formulaires d'espèce", () => {
  it("nouvelle espèce : elle enregistre", async () => {
    render(React.createElement(NewEspecePage))
    expect(boutonDeLaToucheEntree(await screen.findByLabelText("Nom de l'espèce *"))).toBe("Enregistrer")
  })

  it("fiche d'une espèce : elle enregistre", async () => {
    render(React.createElement(EditEspecePage))
    expect(boutonDeLaToucheEntree(await screen.findByLabelText("Nom latin"))).toBe("Enregistrer")
  })
})

// « Ajouter » depuis Fleurs passait `?type=fleur`, que la page ne lisait pas : la fleur naissait légume.
describe("Type repris de la liste", () => {
  afterEach(() => window.history.replaceState(null, "", "/"))
  const type = async (adresse: string) => {
    window.history.replaceState(null, "", adresse)
    render(React.createElement(NewEspecePage))
    await screen.findByLabelText("Nom de l'espèce *")
    return screen.getAllByRole("combobox")[0].textContent
  }

  it("fleur, puis type inconnu : la valeur par défaut", async () => {
    expect(await type("/maraichage/especes/new?type=fleur")).toMatch(/^Fleur/)
    cleanup()
    expect(await type("/maraichage/especes/new?type=inconnu")).toMatch(/^Légume/)
  })
})
