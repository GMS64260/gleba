// @vitest-environment jsdom

import * as React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createVarieteSchema, updateVarieteSchema } from "@/lib/validations/variete"
import EditEspecePage from "./page"

const m = vi.hoisted(() => ({
  router: { push: vi.fn() },
  params: { id: "menthe-perso" },
  session: { user: { id: "ferme-test", role: "USER" } },
  toast: vi.fn(),
}))
vi.mock("next/navigation", () => ({ usePathname: () => "/maraichage/especes", useRouter: () => m.router, useParams: () => m.params, useSearchParams: () => new URLSearchParams(window.location.search) }))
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
  // Radix fait défiler l'option active ; jsdom n'implémente pas cette méthode.
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); Reflect.deleteProperty(Element.prototype, "scrollIntoView"); window.history.replaceState(null, "", "/") })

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

  // Fiche du 2027-01-01 et sa contre-relecture : 7 tiges tapées, rendement passé en bottes, un appui enregistrait 7 bottes.
  it("le nombre tapé reste tant que l'unité est la même ; l'espèce comptée autrement, il laisse place au stock relu", async () => {
    const stock = (unite: string, stockNet: number) => ({ unite, stockNet, inventaire: null, dateInventaire: null, detail: { lots: 1 } })
    fiche = espece({ uniteRendement: "tiges_m2", monStock: stock("tige", 12) })
    window.history.replaceState(null, "", "/maraichage/especes/menthe-perso?tab=recolte")
    render(React.createElement(EditEspecePage))
    const champ = (unite: RegExp) => screen.findByLabelText(unite) as Promise<HTMLInputElement>
    fireEvent.change(await champ(/Mon stock actuel \(tiges\)/), { target: { value: "7" } })
    fiche = espece({ uniteRendement: "tiges_m2", monStock: stock("tige", 10) })
    fireEvent.click(bouton("Enregistrer mes valeurs")!)
    await waitFor(() => expect(ecritures).toHaveLength(1))
    await waitFor(() => expect((bouton("Enregistrer mes valeurs") as HTMLButtonElement).disabled).toBe(false))
    expect((await champ(/Mon stock actuel \(tiges\)/)).value).toBe("7")
    fiche = espece({ uniteRendement: "bottes_m2", monStock: stock("botte", 3) })
    fireEvent.click(bouton("Enregistrer mes valeurs")!)
    expect((await champ(/Mon stock actuel \(bottes\)/)).value).toBe("3")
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

  // Fiches du 2026-12-31 : corriger un texte renvoyait le stock tel qu'ouvert, écrasait un comptage plus récent et redatait l'inventaire.
  it("variété personnelle : corriger son nom n'envoie pas son stock", async () => {
    varietes = [variete({ userStockGraines: 20, userStockNbGraines: null, userStockPlants: 4 })]
    window.history.replaceState(null, "", "/maraichage/especes/menthe-perso?tab=varietes")
    render(React.createElement(EditEspecePage))
    await screen.findByText("Marocaine")
    fireEvent.click(screen.getByTitle("Modifier"))
    const nom = (await screen.findByLabelText("Nom de la variété *")) as HTMLInputElement
    fireEvent.change(nom, { target: { value: "Marocaine Nanah" } })
    fireEvent.submit(nom.closest("form")!)
    await waitFor(() => expect(ecritures).toHaveLength(1))
    expect(ecritures[0].corps).toMatchObject({ nom: "Marocaine Nanah", versionLue: 1 })
    for (const champ of ["stockGraines", "stockNbGraines", "stockPlants"]) expect(ecritures[0].corps).not.toHaveProperty(champ)
  })

  it("variété du catalogue : sans stock changé, rien n'est envoyé et le comptage en base garde sa date", async () => {
    varietes = [variete({ userId: null, userStockGraines: 5, userStockNbGraines: null, userStockPlants: null })]
    window.history.replaceState(null, "", "/maraichage/especes/menthe-perso?tab=varietes")
    render(React.createElement(EditEspecePage))
    await screen.findByText("Marocaine")
    fireEvent.click(screen.getByTitle(/Modifier|Mon stock/))
    // Une variété du catalogue n'ouvre que son stock : le formulaire s'enregistre tel qu'il s'est ouvert.
    const fenetre = await screen.findByRole("dialog")
    fireEvent.submit(fenetre.querySelector("form")!)
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(ecritures).toEqual([])
  })

  // FB-X7RLIX : le corps rejoué dans la validation est celui que l'écran envoie.
  const unitePrix = () => screen.getByRole("combobox", { name: "Unité du prix" })
  async function choisirUnite(nom: string) {
    fireEvent.keyDown(unitePrix(), { key: "ArrowDown" })
    fireEvent.click(await screen.findByRole("option", { name: nom }))
  }

  it("prix des graines : son unité se choisit, et l’écran dit ce qui manque au coût", async () => {
    varietes = [variete({ prixGraine: 3, unitePrixGraine: null })]
    window.history.replaceState(null, "", "/maraichage/especes/menthe-perso?tab=varietes")
    render(React.createElement(EditEspecePage))
    await screen.findByText("Marocaine")
    fireEvent.click(screen.getByTitle("Modifier"))

    expect((await screen.findByLabelText("Prix des graines (€)") as HTMLInputElement).value).toBe("3")
    expect(unitePrix().textContent).toContain("Non précisée")
    expect(document.body.textContent).toContain("Sans unité, le prix est lu au kilo et le coût des semences reste une estimation.")

    await choisirUnite("Les 1 000 graines")
    expect(document.body.textContent).toContain("Indiquez aussi les graines par gramme pour connaître le coût d’un semis au poids.")
    fireEvent.change(screen.getByLabelText("Graines/gramme"), { target: { value: "800" } })
    expect(document.getElementById("variete-unite-prix-aide")).toBeNull()

    fireEvent.submit(unitePrix().closest("form")!)
    await waitFor(() => expect(ecritures).toHaveLength(1))
    expect(updateVarieteSchema.parse(ecritures[0].corps)).toMatchObject({ prixGraine: 3, unitePrixGraine: "mille_graines", nbGrainesG: 800 })
  })

  it("nouvelle variété : l’unité part avec le prix, ou reste non précisée", async () => {
    window.history.replaceState(null, "", "/maraichage/especes/menthe-perso?tab=varietes")
    render(React.createElement(EditEspecePage))
    await screen.findByText("Marocaine")
    for (const unite of ["Au kilo", null]) {
      ecritures = []
      fireEvent.click(screen.getByRole("button", { name: /Ajouter/ }))
      fireEvent.change(await screen.findByLabelText("Nom de la variété *"), { target: { value: "Poivrée" } })
      // Sans prix, rien à préciser.
      expect(document.getElementById("variete-unite-prix-aide")).toBeNull()
      fireEvent.change(screen.getByLabelText("Prix des graines (€)"), { target: { value: "120,5" } })
      if (unite) await choisirUnite(unite)
      fireEvent.submit(unitePrix().closest("form")!)
      await waitFor(() => expect(ecritures).toHaveLength(1))
      expect(createVarieteSchema.parse(ecritures[0].corps)).toMatchObject({ prixGraine: 120.5, unitePrixGraine: unite ? "kg" : null })
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    }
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
