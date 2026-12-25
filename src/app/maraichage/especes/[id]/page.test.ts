// @vitest-environment jsdom

import * as React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import EditEspecePage from "./page"

const m = vi.hoisted(() => ({
  router: { push: vi.fn() },
  params: { id: "menthe-perso" },
  session: { user: { id: "ferme-test", role: "USER" } },
  toast: vi.fn(),
}))
vi.mock("next/navigation", () => ({ usePathname: () => "/maraichage/especes", useRouter: () => m.router, useParams: () => m.params }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: m.session }) }))
vi.mock("@/hooks/use-toast", () => {
  const rendu = { toast: m.toast }
  return { useToast: () => rendu }
})
vi.mock("@/hooks/use-exploitation", () => ({ useExploitation: () => ({ contexte: { tenantId: "ferme-test" } }) }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: async () => true }))
vi.mock("@/components/shell/AppHeader", async () => {
  const R = await import("react")
  return { AppHeader: () => null, PageToolbar: ({ children }: { children: React.ReactNode }) => R.createElement("div", null, children) }
})
vi.mock("@/components/avis/AvisDialog", () => ({ AvisDialog: () => null }))

const espece = (o: Record<string, unknown>) => ({
  id: "menthe-perso", nom: "Menthe veerte", type: "aromatique", version: 3, vivace: true, aPlanifier: true,
  uniteRendement: "kg_m2", rendement: 2, monRendement: null, monStock: null, realiseAnnee: null, userId: "ferme-test", ...o,
})
const variete = (o: Record<string, unknown>) => ({
  id: "v1", nom: "Marocaine", especeId: "menthe-perso", version: 1, bio: false, userId: "ferme-test", partageCommunaute: false, ...o,
})
let fiche: Record<string, unknown>
let varietes: Record<string, unknown>[]
let varietesEnPanne: boolean
let ecritures: { url: string; corps: Record<string, unknown> }[]

beforeEach(() => {
  vi.clearAllMocks()
  ecritures = []
  fiche = espece({})
  varietes = [variete({})]
  varietesEnPanne = false
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method) {
      ecritures.push({ url, corps: JSON.parse(String(init.body)) })
      return Response.json({ ...fiche, version: 4 })
    }
    if (url.startsWith("/api/familles")) return Response.json([])
    if (url.startsWith("/api/varietes")) {
      return varietesEnPanne ? Response.json({ error: "panne" }, { status: 500 }) : Response.json({ data: varietes })
    }
    if (url.startsWith("/api/comptabilite/fournisseurs")) return Response.json({ data: [] })
    return Response.json(fiche)
  }))
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, "", "/") })

const bouton = (nom: string) => screen.queryByRole("button", { name: nom })

describe("Fiche espèce : une fiche partagée se consulte, une fiche personnelle se corrige", () => {
  it("espèce du catalogue : ni « Enregistrer » ni « Supprimer », et où régler ses propres valeurs", async () => {
    fiche = espece({ id: "Tomate", nom: "Tomate", userId: null })
    render(React.createElement(EditEspecePage))

    expect(await screen.findByRole("heading", { name: "Tomate" })).toBeTruthy()
    expect(bouton("Enregistrer")).toBeNull()
    expect(bouton("Supprimer")).toBeNull()
    expect(document.body.textContent).toContain("carte « Chez moi »")
    expect((screen.getByLabelText("Nom latin") as HTMLInputElement).matches(":disabled")).toBe(true)
  })

  it("espèce du catalogue : la carte « Chez moi » reste modifiable", async () => {
    fiche = espece({ id: "Tomate", nom: "Tomate", userId: null })
    window.history.replaceState(null, "", "/maraichage/especes/Tomate?tab=recolte")
    render(React.createElement(EditEspecePage))

    const rendement = (await screen.findByLabelText(/Mon rendement/)) as HTMLInputElement
    expect(rendement.matches(":disabled")).toBe(false)
    expect((bouton("Enregistrer mes valeurs") as HTMLButtonElement).matches(":disabled")).toBe(false)
  })

  it("espèce personnelle : une faute dans le nom se corrige", async () => {
    render(React.createElement(EditEspecePage))
    const nom = (await screen.findByLabelText("Nom de l'espèce *")) as HTMLInputElement
    expect(nom.value).toBe("Menthe veerte")

    fireEvent.change(nom, { target: { value: "Menthe verte" } })
    fireEvent.click(bouton("Enregistrer")!)

    await waitFor(() => expect(ecritures).toHaveLength(1))
    expect(ecritures[0].url).toBe("/api/especes/menthe-perso")
    expect(ecritures[0].corps).toMatchObject({ nom: "Menthe verte", rendement: 2, versionLue: 3 })
  })

  it("variété personnelle : son nom se corrige aussi", async () => {
    window.history.replaceState(null, "", "/maraichage/especes/menthe-perso?tab=varietes")
    render(React.createElement(EditEspecePage))
    await screen.findByText("Marocaine")
    fireEvent.click(screen.getByTitle("Modifier"))

    const nom = (await screen.findByLabelText("Nom de la variété *")) as HTMLInputElement
    expect(nom.value).toBe("Marocaine")
    fireEvent.change(nom, { target: { value: "Marocaine Nanah" } })
    fireEvent.submit(nom.closest("form")!)

    await waitFor(() => expect(ecritures).toHaveLength(1))
    expect(ecritures[0].corps).toMatchObject({ nom: "Marocaine Nanah", versionLue: 1 })
  })

  it("variété du catalogue : pas de suppression proposée", async () => {
    varietes = [variete({ id: "Nanah", nom: "Nanah", userId: null })]
    window.history.replaceState(null, "", "/maraichage/especes/menthe-perso?tab=varietes")
    render(React.createElement(EditEspecePage))
    await screen.findByText("Nanah")

    expect(screen.queryByTitle("Supprimer")).toBeNull()
  })

  it("variétés illisibles : le dit, puis « Réessayer » les affiche", async () => {
    varietesEnPanne = true
    window.history.replaceState(null, "", "/maraichage/especes/menthe-perso?tab=varietes")
    render(React.createElement(EditEspecePage))
    expect((await screen.findByRole("alert")).textContent).toContain("Les variétés n’ont pas pu être chargées.")
    expect(document.body.textContent).not.toContain("Aucune variété")

    varietesEnPanne = false
    fireEvent.click(bouton("Réessayer")!)
    expect(await screen.findByText("Marocaine")).toBeTruthy()
    expect(ecritures).toHaveLength(0)
  })
})
