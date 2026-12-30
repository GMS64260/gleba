// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { BatimentElevage, LotLoge } from "@/lib/elevage/batiments"

const droit = vi.hoisted(() => ({ ecrire: true, toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: droit.toast }) }))
vi.mock("@/components/exploitation/ZoneSaisie", () => ({ usePeutEcrire: () => droit.ecrire }))

import { BatimentLot } from "./BatimentLot"

const lot = (id: number, nom: string, tetes: number): LotLoge => ({ id, nom, espece: "Chèvre", famille: "chevre", tetes, soins: [], attentes: [] })
const batiment = (id: number, nom: string, lots: LotLoge[] = [], plus: Partial<BatimentElevage> = {}): BatimentElevage =>
  ({ id, nom, type: "batiment", largeur: 8, longueur: 12, ouvrable: true, lots, ...plus })
const fetchMock = vi.fn<typeof fetch>()
let batiments: BatimentElevage[], refus: { statut: number; error: string } | null, panne: boolean, parcelles: Array<{ id: string; nom: string }>

beforeEach(() => {
  droit.ecrire = true
  droit.toast.mockClear()
  refus = null
  panne = false
  parcelles = [{ id: "pre", nom: "Grand Pré" }, { id: "verger", nom: "Verger" }]
  batiments = [batiment(1, "Chèvrerie"), batiment(2, "Tunnel du bas", [], { type: "tunnel" })]
  fetchMock.mockReset().mockImplementation(async (_url, init) => {
    if (panne) throw new TypeError("réseau")
    if (init?.method === "POST") {
      const { nom, largeur, longueur, lots } = JSON.parse(init.body as string)
      batiments = [...batiments, batiment(9, nom, lots.map((id: number) => lot(id, "Laitières", 12)), { largeur, longueur })]
      return Response.json({ data: { id: 9, nom } }, { status: 201 })
    }
    if (init?.method !== "PUT") return Response.json({ data: { batiments, sansBatiment: [], animauxHorsLot: 0, parcelles } })
    if (refus) return Response.json({ error: refus.error }, { status: refus.statut })
    const { batimentId } = JSON.parse(init.body as string)
    batiments = batiments.map((b) => ({ ...b, lots: [...b.lots.filter((l) => l.id !== 10), ...(b.id === batimentId ? [lot(10, "Laitières", 12)] : [])] }))
    return Response.json({ data: { batimentId } })
  })
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const afficher = (parcelleId?: string) => render(createElement(BatimentLot, { lotId: 10, nom: "Laitières", version: 0, parcelleId }))
const envois = () => fetchMock.mock.calls.filter(([, i]) => i?.method === "PUT").map(([url, i]) => [String(url), JSON.parse(i!.body as string)])
const texte = () => document.body.textContent!.replace(/\u00a0/g, " ")
const champ = () => screen.getByLabelText<HTMLSelectElement>("Où loge ce lot ?")
const enregistrer = () => fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }))

describe("bâtiment d'un lot, sur sa fiche", () => {
  it("se choisit dans le plan et donne aussitôt la place par tête", async () => {
    afficher()
    fireEvent.click(await screen.findByRole("button", { name: "Choisir un bâtiment" }))
    expect(document.activeElement).toBe(champ())
    expect(within(champ()).getAllByRole("group").map((g) => g.getAttribute("label"))).toEqual(["Bâtiments", "Serres et tunnels"])
    fireEvent.change(champ(), { target: { value: "1" } })
    enregistrer()
    await waitFor(() => expect(texte()).toContain("12 têtes sur 96 m² au sol, soit 8 m² par tête"))
    expect(envois()).toEqual([["/api/elevage/lots/10/batiment", { batimentId: 1 }]])
    expect(droit.toast).toHaveBeenCalledWith({ title: "Bâtiment : Chèvrerie", description: "Laitières" })
    expect(screen.getByRole("link", { name: "Voir en 3D" }).getAttribute("href")).toBe("/jardin/3d?batiment=1")
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Changer de bâtiment" })))
  })

  it("se retire, et se garde quand on renonce", async () => {
    batiments = [batiment(1, "Chèvrerie", [lot(10, "Laitières", 12), lot(11, "Boucs", 1)])]
    afficher()
    fireEvent.click(await screen.findByRole("button", { name: "Changer de bâtiment" }))
    fireEvent.change(champ(), { target: { value: "" } })
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }))
    expect(texte()).toContain("Avec Boucs (1 tête).")
    fireEvent.click(screen.getByRole("button", { name: "Changer de bâtiment" }))
    expect(champ().value).toBe("1")
    enregistrer()
    expect(envois()).toEqual([])
    fireEvent.click(screen.getByRole("button", { name: "Changer de bâtiment" }))
    fireEvent.change(champ(), { target: { value: "" } })
    enregistrer()
    await screen.findByRole("button", { name: "Choisir un bâtiment" })
    expect(envois()).toEqual([["/api/elevage/lots/10/batiment", { batimentId: null }]])
    expect(droit.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Bâtiment retiré" }))
  })

  it("un refus ou une coupure gardent le choix et le disent", async () => {
    afficher()
    fireEvent.click(await screen.findByRole("button", { name: "Choisir un bâtiment" }))
    fireEvent.change(champ(), { target: { value: "2" } })
    refus = { statut: 400, error: "Ce bâtiment n’est plus sur votre plan. Choisissez-en un autre." }
    enregistrer()
    expect((await screen.findByRole("alert")).textContent).toBe(refus.error)
    panne = true
    enregistrer()
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/^Pas de connexion/))
    expect(champ().value).toBe("2")
    expect(droit.toast).not.toHaveBeenCalled()
    fireEvent.change(champ(), { target: { value: "1" } })
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("sans bâtiment au plan, s'ajoute par ses mesures, là où est le lot, et le lot y loge", async () => {
    batiments = []
    afficher("pre")
    fireEvent.click(await screen.findByRole("button", { name: "Ajouter un bâtiment" }))
    // Celle du lot est proposée, sans être imposée : un lot au pré peut loger à la ferme.
    expect(screen.getByLabelText<HTMLSelectElement>("Parcelle").value).toBe("pre")
    expect(screen.getByRole("link", { name: "Le dessiner plutôt sur le plan" }).getAttribute("href")).toBe("/jardin?ajouter=batiment")
    fireEvent.change(screen.getByLabelText(/^Nom/), { target: { value: "Bergerie" } })
    fireEvent.change(screen.getByLabelText("Largeur (m)"), { target: { value: "6" } })
    fireEvent.change(screen.getByLabelText("Longueur (m)"), { target: { value: "8" } })
    fireEvent.click(screen.getByRole("button", { name: "Ajouter et y loger Laitières" }))
    await waitFor(() => expect(texte()).toContain("12 têtes sur 48 m² au sol, soit 4 m² par tête"))
    const [url, init] = fetchMock.mock.calls.find(([, i]) => i?.method === "POST")!
    expect([url, JSON.parse(init!.body as string)]).toEqual(["/api/elevage/batiments", { nom: "Bergerie", type: "batiment", largeur: 6, longueur: 8, parcelleId: "pre", lots: [10] }])
  })

  it("s'ajoute aussi quand la liste ne le contient pas, et la saisie survit à une coupure", async () => {
    afficher()
    fireEvent.click(await screen.findByRole("button", { name: "Choisir un bâtiment" }))
    fireEvent.click(screen.getByRole("button", { name: "Il manque un bâtiment ? L’ajouter" }))
    fireEvent.change(screen.getByLabelText("Largeur (m)"), { target: { value: "3" } })
    fireEvent.change(screen.getByLabelText("Longueur (m)"), { target: { value: "4" } })
    fireEvent.change(screen.getByLabelText("Parcelle"), { target: { value: "aucune" } })
    panne = true
    fireEvent.click(screen.getByRole("button", { name: "Ajouter et y loger Laitières" }))
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Pas de connexion/)
    expect(screen.getByLabelText<HTMLInputElement>("Largeur (m)").value).toBe("3")
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Choisir un bâtiment" })))
  })

  it("en consultation, se lit sans se changer", async () => {
    droit.ecrire = false
    batiments = [batiment(1, "Chèvrerie", [lot(10, "Laitières", 12)])]
    afficher()
    expect(await screen.findByText("Chèvrerie")).toBeTruthy()
    expect(screen.queryByRole("button")).toBeNull()
    cleanup()
    batiments = []
    afficher()
    await waitFor(() => expect(texte()).toContain("Aucun bâtiment sur votre plan"))
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("une lecture en échec ne passe pas pour un plan vide", async () => {
    panne = true
    afficher()
    const alerte = await screen.findByRole("alert")
    expect(texte()).not.toContain("Aucun bâtiment")
    panne = false
    fireEvent.click(within(alerte).getByRole("button", { name: "Réessayer" }))
    expect(await screen.findByRole("button", { name: "Choisir un bâtiment" })).toBeTruthy()
  })
})
