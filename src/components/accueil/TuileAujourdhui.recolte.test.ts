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
