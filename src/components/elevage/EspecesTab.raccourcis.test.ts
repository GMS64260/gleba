// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

vi.mock("next-auth/react", () => ({
  useSession: () => ({ status: "authenticated", data: { user: { id: "acteur-fictif" } } }),
}))
// Valeurs stables : une fonction neuve à chaque rendu relancerait le chargement sans fin.
const stables = vi.hoisted(() => ({
  toast: vi.fn(),
  exploitation: { contexte: { tenantId: "acteur-fictif" } },
  modes: { filieres: ["rente"] },
}))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("@/hooks/use-exploitation", () => ({ useExploitation: () => stables.exploitation }))
vi.mock("@/hooks/use-elevage-modes", () => ({ useElevageModes: () => stables.modes }))

import { EspecesTab } from "./EspecesTab"

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url !== "/api/elevage/especes-animales") throw new Error(`Requête inattendue : ${url}`)
    return Response.json({ data: [] })
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// D375 : la carte « Paramètres zootechniques » se présentait comme un bouton
// mais ne faisait rien. Chaque raccourci de l'onglet doit agir.
describe("raccourcis des profils d'élevage", () => {
  it("ne propose que des raccourcis qui agissent", async () => {
    await act(async () => { render(createElement(EspecesTab)) })
    expect(screen.queryByRole("button", { name: /Paramètres zootechniques/ })).toBeNull()
    expect(screen.getByRole("button", { name: /Animaux par espèce/ })).toBeTruthy()
    expect(screen.queryByRole("dialog")).toBeNull()
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Ajouter une espèce/ })))
    expect(screen.getByRole("dialog")).toBeTruthy()
  })
})
