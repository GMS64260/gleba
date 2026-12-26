// @vitest-environment jsdom
import { createElement, Fragment } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import ParametresPage from "./page"
import { Toaster } from "@/components/ui/toaster"
import { confirmDialog } from "@/lib/global-dialog"

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("rubrique=donnees") }))
vi.mock("next-auth/react", () => ({ signOut: vi.fn() }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null }))
vi.mock("@/components/abonnement/AbonnementSection", () => ({ AbonnementSection: () => null }))
vi.mock("@/components/meteo", () => ({ StationMeteoConfig: () => null }))
vi.mock("@/hooks/use-modules", () => ({ useModules: () => ({ modules: [], save: vi.fn(), loading: false, isActif: () => false }) }))
vi.mock("@/hooks/use-elevage-modes", () => ({ useElevageModes: () => ({ modes: [], save: vi.fn(), loading: false }) }))
vi.mock("@/hooks/use-is-demo", () => ({ useIsDemoAccount: () => false }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: vi.fn() }))

/** FB-IYNLL0, FB-RFW8YY : l'écran dit ce que contient le fichier avant d'importer. */
const APERCU = {
  success: true, apercu: true, crees: 5, dejaPresents: 2, ignores: 1,
  contenu: ["3 planches", "4 arbres du verger, dont 3 avec position GPS"],
  avertissements: ["2 récoltes vendues reviennent hors du stock."],
}
const fetchMock = vi.fn<typeof fetch>()
let reponses: Record<string, () => Response>

beforeEach(() => {
  window.history.replaceState(null, "", "/parametres?rubrique=donnees")
  Element.prototype.scrollIntoView = vi.fn()
  vi.mocked(confirmDialog).mockReset().mockResolvedValue(true)
  reponses = {
    "/api/import?apercu=1": () => Response.json(APERCU),
    "/api/import": () => Response.json({ success: true, message: "5 enregistrements importés", avertissements: APERCU.avertissements }),
  }
  fetchMock.mockReset().mockImplementation(async (url) => reponses[String(url)]?.() ?? Response.json({}))
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(Element.prototype, "scrollIntoView")
})

const choisir = () => {
  render(createElement(Fragment, null, createElement(ParametresPage), createElement(Toaster)))
  const champ = screen.getByRole("button", { name: "Importer JSON" }).parentElement!.querySelector<HTMLInputElement>('input[type="file"]')!
  fireEvent.change(champ, { target: { files: [new File(['{"planches":[]}'], "export.json", { type: "application/json" })] } })
}
const envois = () => fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith("/api/import"))

describe("Paramètres : import partiel", () => {
  it("montre le contenu du fichier, puis importe et garde les points à savoir à l'écran", async () => {
    choisir()
    await screen.findByText("Import réussi")
    const [message, options] = vi.mocked(confirmDialog).mock.calls[0]
    expect(message).toContain("• 4 arbres du verger, dont 3 avec position GPS")
    expect(message).toContain("2 lignes sont déjà dans votre compte : elles restent telles quelles.")
    expect(message).toContain("1 ligne ne peut pas être reprise")
    expect(message).toContain("• 2 récoltes vendues reviennent hors du stock.")
    expect(options).toMatchObject({ confirmLabel: "Importer", variant: "default" })
    expect(envois()).toEqual(["/api/import?apercu=1", "/api/import"])
    expect(screen.getByText("À savoir sur cet import").parentElement!.textContent).toContain("2 récoltes vendues")
  })

  it("annuler n'envoie que l'aperçu", async () => {
    vi.mocked(confirmDialog).mockResolvedValue(false)
    choisir()
    await waitFor(() => expect(confirmDialog).toHaveBeenCalled())
    await waitFor(() => expect((screen.getByRole("button", { name: "Importer JSON" }) as HTMLButtonElement).disabled).toBe(false))
    expect(envois()).toEqual(["/api/import?apercu=1"])
  })

  it("tout est déjà là : rien à confirmer", async () => {
    reponses["/api/import?apercu=1"] = () => Response.json({ ...APERCU, crees: 0, dejaPresents: 7 })
    choisir()
    await screen.findByText("Rien à importer")
    expect(confirmDialog).not.toHaveBeenCalled()
    expect(envois()).toEqual(["/api/import?apercu=1"])
  })

  it("des lignes écartées ne sont pas dites « déjà dans votre compte »", async () => {
    reponses["/api/import?apercu=1"] = () => Response.json({ ...APERCU, crees: 0, dejaPresents: 2, ignores: 1 })
    choisir()
    await screen.findByText(/Le reste est déjà dans votre compte\. 1 ligne ne peut pas être reprise/)
    expect(screen.queryByText(/Tout ce que contient ce fichier/)).toBeNull()
    expect(envois()).toEqual(["/api/import?apercu=1"])
  })

  it("refus du serveur : son message, et aucun import", async () => {
    reponses["/api/import?apercu=1"] = () => Response.json({ error: "Ce fichier est une sauvegarde complète." }, { status: 400 })
    choisir()
    expect(await screen.findByText("Ce fichier est une sauvegarde complète.")).toBeTruthy()
    expect(envois()).toEqual(["/api/import?apercu=1"])
  })

  it("page d'erreur au lieu d'une réponse à l'import : vérifier avant de recommencer", async () => {
    reponses["/api/import"] = () => new Response("<html>504</html>", { status: 504 })
    choisir()
    // Les messages d'un test restent dans la file du suivant : le texte, pas le titre, désigne celui-ci.
    expect(await screen.findByText("Le serveur n’a pas confirmé l’import. Rechargez la page et vérifiez vos données avant de recommencer.")).toBeTruthy()
  })

  it("nomme les arbres du verger et leur position GPS avant l'export", () => {
    render(createElement(ParametresPage))
    const bouton = screen.getByRole("button", { name: "JSON" })
    const contenu = document.getElementById(bouton.getAttribute("aria-describedby")!)!
    expect(contenu.textContent).toMatch(/arbres du\s+verger avec leur position GPS/)
    expect(document.body.textContent).not.toContain("ne couvrent que")
  })
})
