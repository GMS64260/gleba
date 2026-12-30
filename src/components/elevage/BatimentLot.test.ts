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
let batiments: BatimentElevage[], refus: { statut: number; error: string } | null, panne: boolean

beforeEach(() => {
  droit.ecrire = true
  droit.toast.mockClear()
  refus = null
  panne = false
  batiments = [batiment(1, "Chèvrerie"), batiment(2, "Tunnel du bas", [], { type: "tunnel" })]
  fetchMock.mockReset().mockImplementation(async (_url, init) => {
    if (panne) throw new TypeError("réseau")
    if (init?.method !== "PUT") return Response.json({ data: { batiments, sansBatiment: [], animauxHorsLot: 0 } })
    if (refus) return Response.json({ error: refus.error }, { status: refus.statut })
    const { batimentId } = JSON.parse(init.body as string)
    batiments = batiments.map((b) => ({ ...b, lots: [...b.lots.filter((l) => l.id !== 10), ...(b.id === batimentId ? [lot(10, "Laitières", 12)] : [])] }))
    return Response.json({ data: { batimentId } })
  })
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const afficher = () => render(createElement(BatimentLot, { lotId: 10, nom: "Laitières", version: 0 }))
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

  it("sans bâtiment au plan, mène à celui qu'il faut dessiner", async () => {
    batiments = []
    afficher()
    expect((await screen.findByRole("link", { name: "Dessiner un bâtiment sur le plan" })).getAttribute("href")).toBe("/jardin?ajouter=batiment")
    expect(screen.queryByRole("button")).toBeNull()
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
    expect(screen.queryByRole("link", { name: /Dessiner/ })).toBeNull()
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
