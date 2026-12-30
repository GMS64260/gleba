// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { BatimentElevage, ElevageDesBatiments, LotLoge } from "@/lib/elevage/batiments"

const droit = vi.hoisted(() => ({ ecrire: true }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null }))
const toast = vi.hoisted(() => vi.fn())
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("@/components/exploitation/ZoneSaisie", () => ({ usePeutEcrire: () => droit.ecrire }))

import BatimentsPage from "./page"

const lot = (id: number, nom: string, tetes: number, plus: Partial<LotLoge> = {}): LotLoge => ({ id, nom, espece: "Chèvre", famille: "chevre", tetes, soins: [], attentes: [], ...plus })
const batiment = (id: number, nom: string, lots: LotLoge[] = [], plus: Partial<BatimentElevage> = {}): BatimentElevage =>
  ({ id, nom, type: "batiment", largeur: 8, longueur: 12, ouvrable: true, lots, ...plus })
let data: ElevageDesBatiments, panne: boolean, envois: unknown[]

beforeEach(() => {
  droit.ecrire = true
  panne = false
  envois = []
  data = { batiments: [], sansBatiment: [], animauxHorsLot: 0, parcelles: [] }
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (panne) throw new TypeError("réseau")
    if (init?.method === "POST") {
      const corps = JSON.parse(init.body as string)
      envois.push(corps)
      data = { ...data, batiments: [...data.batiments, batiment(9, corps.nom, data.sansBatiment.filter((l) => corps.lots.includes(l.id)).map((l) => lot(l.id, l.nom, l.tetes)))], sansBatiment: data.sansBatiment.filter((l) => !corps.lots.includes(l.id)) }
      return Response.json({ data: { id: 9, nom: corps.nom } }, { status: 201 })
    }
    return Response.json({ data })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const texte = () => document.body.textContent!.replace(/\u00a0/g, " ")
const ouvrir = async () => {
  render(createElement(BatimentsPage))
  await waitFor(() => expect(document.querySelector(".animate-pulse")).toBeNull())
}

describe("bâtiments, sans la 3D", () => {
  it("dit qui loge où, la place par tête, les soins et les délais d'attente", async () => {
    data.batiments = [batiment(1, "Chèvrerie", [lot(10, "Laitières", 12, {
      soins: [{ id: "s1", libelle: "Parage onglons", cible: null, joursRestants: -2 }, { id: "s2", libelle: "Vaccination", cible: "Noisette · FR-2", joursRestants: 0 }],
      attentes: [{ id: "a1", cible: "Cannelle · FR-1", traitement: "Produit fictif", lait: "2027-01-03T23:00:00.000Z", oeufs: null, viande: "2027-01-14T23:00:00.000Z" }, { id: "a2", cible: null, traitement: "Vermifuge fictif", lait: null, oeufs: null, viande: "2027-01-09T23:00:00.000Z" }],
    })]), batiment(2, "Hangar"), batiment(3, "Clapier", [lot(12, "Lapins", 4)], { ouvrable: false })]
    data.sansBatiment = [lot(11, "Chevrettes", 1)]
    await ouvrir()
    expect(texte()).toContain("12 têtes sur 96 m² au sol, soit 8 m² par tête")
    expect(screen.getAllByRole("listitem").map((l) => l.textContent)).toEqual(expect.arrayContaining([
      "Parage onglonsen retard de 2 j", "Vaccination · Noisette · FR-2aujourd'hui",
      "Produit fictif · Cannelle · FR-1Lait 04/01/2027 · Viande 15/01/2027", "Vermifuge fictif · tout le lotViande 10/01/2027",
    ]))
    expect(screen.getByRole("link", { name: "Voir en 3D : Chèvrerie" }).getAttribute("href")).toBe("/jardin/3d?batiment=1")
    expect(screen.queryByRole("link", { name: "Voir en 3D : Clapier" })).toBeNull()
    expect(within(screen.getByRole("region", { name: "Lots sans bâtiment" })).getByRole("link", { name: "Chevrettes" }).getAttribute("href")).toBe("/elevage/lots/11")
    expect(screen.getByRole("region", { name: "Bâtiments sans lot" }).textContent).toContain("Hangar")
  })

  it("rien de noté ne se lit pas « rien à craindre », et un chenil ne parle pas de délai", async () => {
    data.batiments = [batiment(1, "Chèvrerie", [lot(10, "Laitières", 12)]), batiment(2, "Chenil", [lot(11, "Chiots", 5, { attentes: null })])]
    await ouvrir()
    expect(texte()).toContain("Rien de noté pour ce lot : aucun soin à faire d’ici 30 jours, aucun délai d’attente.")
    expect(texte()).toContain("Rien de noté pour ce lot : aucun soin à faire d’ici 30 jours.")
  })

  it("entre plusieurs espèces, donne la surface sans moyenne", async () => {
    data.batiments = [batiment(1, "Grange", [lot(10, "Laitières", 12), lot(11, "Pondeuses", 30, { famille: "poule", espece: "Poule" })])]
    await ouvrir()
    expect(texte()).toContain("42 têtes sur 96 m² au sol")
    expect(texte()).not.toContain("par tête.Surface")
    expect(texte()).toContain("pas de moyenne par tête")
  })

  it("compte à part les animaux qui ne sont dans aucun lot actif", async () => {
    data = { batiments: [batiment(1, "Chèvrerie", [lot(10, "Laitières", 12)])], sansBatiment: [], animauxHorsLot: 3, parcelles: [] }
    await ouvrir()
    expect(texte()).toContain("3 animaux ne sont dans aucun lot actif : ils ne sont pas comptés ici.")
  })

  it("un plan sans bâtiment, puis une ferme sans lot, disent quoi faire", async () => {
    await ouvrir()
    expect(texte()).toContain("Ajoutez la chèvrerie, le poulailler ou le tunnel avec ses mesures")
    expect(screen.getByRole("button", { name: "Ajouter un bâtiment" })).toBeTruthy()
    cleanup()
    data.batiments = [batiment(1, "Chèvrerie")]
    await ouvrir()
    expect(texte()).toContain("Aucun lot à loger")
    expect(screen.getByRole("link", { name: "Ouvrir les lots" })).toBeTruthy()
  })

  it("un bâtiment s'ajoute par ses mesures, avec les lots qui y logent", async () => {
    data = { batiments: [], sansBatiment: [lot(11, "Chevrettes", 5), lot(12, "Boucs", 1)], animauxHorsLot: 0, parcelles: [{ id: "pre", nom: "Grand Pré" }, { id: "verger", nom: "Verger" }] }
    await ouvrir()
    fireEvent.click(screen.getByRole("button", { name: "Ajouter un bâtiment" }))
    expect(document.activeElement).toBe(screen.getByLabelText(/^Nom/))
    fireEvent.change(screen.getByLabelText(/^Nom/), { target: { value: "Chèvrerie" } })
    const ajouter = () => fireEvent.click(screen.getByRole("button", { name: "Ajouter le bâtiment" }))
    ajouter()
    expect(screen.getByRole("alert").textContent).toBe("Indiquez la largeur et la longueur, en mètres.")
    fireEvent.change(screen.getByLabelText("Largeur (m)"), { target: { value: "2,5" } })
    fireEvent.change(screen.getByLabelText("Longueur (m)"), { target: { value: "8" } })
    ajouter()
    expect(screen.getByRole("alert").textContent).toBe("Choisissez la parcelle du bâtiment.")
    fireEvent.change(screen.getByLabelText("Parcelle"), { target: { value: "verger" } })
    fireEvent.click(screen.getByRole("checkbox", { name: /Chevrettes/ }))
    ajouter()
    await waitFor(() => expect(screen.getByRole("heading", { level: 2, name: "Chèvrerie" })).toBeTruthy())
    expect(envois).toEqual([{ nom: "Chèvrerie", type: "batiment", largeur: 2.5, longueur: 8, parcelleId: "verger", lots: [11] }])
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Bâtiment ajouté : Chèvrerie" }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Ajouter un bâtiment" })))
  })

  it("en consultation, n'invite pas à écrire", async () => {
    droit.ecrire = false
    await ouvrir()
    expect(screen.queryByRole("button")).toBeNull()
    cleanup()
    data = { batiments: [batiment(1, "Chèvrerie")], sansBatiment: [lot(11, "Chevrettes", 1)], animauxHorsLot: 0, parcelles: [] }
    await ouvrir()
    expect(texte()).not.toContain("Le bâtiment se choisit")
  })

  it("une lecture en échec se dit et se relance", async () => {
    panne = true
    await ouvrir()
    const alerte = screen.getByRole("alert")
    expect(texte()).not.toContain("Aucun bâtiment")
    panne = false
    fireEvent.click(within(alerte).getByRole("button", { name: "Réessayer" }))
    expect(await screen.findByText("Aucun bâtiment sur votre plan")).toBeTruthy()
  })
})
