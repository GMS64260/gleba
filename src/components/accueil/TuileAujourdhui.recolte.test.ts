// @vitest-environment jsdom
/**
 * Récolte notée depuis l'accueil : un seul message tient à l'écran. Second appel
 * en échec : celui qui évite de ressaisir la quantité. Délai avant récolte en
 * cours : l'avertissement, avec le bouton « Annuler ».
 */
import { Fragment, createElement } from "react"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "unauthenticated" }) }))

import { Toaster } from "@/components/ui/toaster"
import type { ElementAujourdhui } from "@/lib/accueil/types"
import { TuileAujourdhui } from "./TuileAujourdhui"
import { TuileRecoltesSemaine } from "./TuileRecoltesSemaine"

const saisie = { cultureId: 63, especeId: "poireau", especeNom: "Poireau", plancheNom: "C2", unite: "kg" }
const duJour: ElementAujourdhui = {
  id: "recolte-63",
  etat: "attention",
  titre: "Poireau",
  source: "recolte",
  module: "maraichage",
  meta: [],
  action: { libelle: "Noter", href: "/taches", saisieRecolte: saisie },
  retardJours: 0,
  plancheIds: [],
}

let marquage = 500
let warnings: string[] = []
beforeEach(() => {
  marquage = 500
  warnings = []
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/recoltes"
    ? Response.json({ id: 12, warnings }, { status: 201 })
    : Response.json({ error: "Erreur serveur" }, { status: marquage })))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const noterDouzeKilos = async () => {
  const tuile = createElement(TuileAujourdhui, { elements: [duJour], sourcesEnErreur: [], chargement: false, erreur: null })
  render(createElement(Fragment, null, tuile, createElement(Toaster)))
  fireEvent.click(screen.getByRole("button", { name: "Noter" }))
  fireEvent.change(await screen.findByLabelText("Quantité récoltée"), { target: { value: "12" } })
  fireEvent.click(screen.getByRole("button", { name: "Noter la récolte" }))
}

// Fiche du 2026-12-31 : « 2,,5 » était lu 2, enregistré et la récolte terminée.
it("une quantité illisible (« 2,,5 ») n'est pas envoyée : elle reste dans le champ, avec la raison", async () => {
  const tuile = createElement(TuileAujourdhui, { elements: [duJour], sourcesEnErreur: [], chargement: false, erreur: null })
  render(createElement(Fragment, null, tuile, createElement(Toaster)))
  fireEvent.click(screen.getByRole("button", { name: "Noter" }))
  const champ = await screen.findByLabelText("Quantité récoltée") as HTMLInputElement
  fireEvent.change(champ, { target: { value: "2,,5" } })
  fireEvent.click(screen.getByRole("button", { name: "Noter la récolte" }))
  expect(await screen.findByText(/« 2,,5 » n’est pas une quantité lisible/)).toBeTruthy()
  expect(vi.mocked(fetch)).not.toHaveBeenCalled()
  expect(champ.value).toBe("2,,5")
  // Corrigée, elle part : une seule pesée, de 2,5 kg.
  fireEvent.change(champ, { target: { value: "2,5" } })
  fireEvent.click(screen.getByRole("button", { name: "Noter la récolte" }))
  await vi.waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([url]) => url === "/api/recoltes")).toHaveLength(1))
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls.find(([url]) => url === "/api/recoltes")![1]!.body)).quantite).toBe(2.5)
})

it("prévient de ne pas ressaisir une récolte déjà enregistrée", async () => {
  await noterDouzeKilos()
  // Le message est aussi lu à voix haute : il peut figurer deux fois.
  expect((await screen.findAllByText(/Ne la saisissez pas une seconde fois/)).length).toBeGreaterThan(0)
})

it("montre le délai avant récolte en cours, sans perdre « Annuler »", async () => {
  marquage = 200
  warnings = ["Bouillie bordelaise : récolte possible à partir du 28/12."]
  await noterDouzeKilos()
  const message = (await screen.findAllByText(warnings[0])).map((texte) => texte.closest("li")).find((li) => li !== null)
  expect(within(message!).getByRole("button", { name: "Annuler" })).toBeTruthy()
})

// Fiche du 2027-01-01, voisine : l'unité refusée restait affichée, et rien de ce qu'on tapait ne passait plus.
it.each(["aujourd'hui", "la semaine"])("unité changée ailleurs, %s : la quantité reste et se confirme dans la bonne unité", async (ou) => {
  marquage = 200
  const envoyees: Array<{ quantite: number; uniteAttendue: string }> = []
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url !== "/api/recoltes") return Response.json({ id: 63 })
    const corps = JSON.parse(String(init!.body)); envoyees.push(corps)
    return corps.uniteAttendue === "botte" ? Response.json({ id: 12 }, { status: 201 }) : Response.json({ error: "Cette culture se récolte en botte.", unite: "botte" }, { status: 400 })
  }))
  render(ou === "la semaine"
    ? createElement(TuileRecoltesSemaine, { recoltes: [{ ...saisie, varieteNom: null, date: new Date().toISOString() }], chargement: false })
    : createElement(TuileAujourdhui, { elements: [duJour], sourcesEnErreur: [], chargement: false, erreur: null }))
  fireEvent.click(screen.getByRole("button", { name: /Noter/ }))
  const champ = await screen.findByLabelText("Quantité récoltée") as HTMLInputElement
  fireEvent.change(champ, { target: { value: "9" } })
  fireEvent.click(screen.getByRole("button", { name: "Noter la récolte" }))
  expect(await screen.findByText("botte")).toBeTruthy()
  expect(champ.value).toBe("9")
  fireEvent.click(screen.getByRole("button", { name: "Noter la récolte" }))
  await vi.waitFor(() => expect(screen.queryByLabelText("Quantité récoltée")).toBeNull())
  expect(envoyees).toMatchObject([{ quantite: 9, uniteAttendue: "kg" }, { quantite: 9, uniteAttendue: "botte" }])
})
