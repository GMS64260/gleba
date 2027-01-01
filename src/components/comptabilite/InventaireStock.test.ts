// @vitest-environment jsdom
/** Compter un inventaire : la ligne en cours de saisie reste sous les yeux, celle qui n'attend rien reste repliée. */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@/components/exploitation/ZoneSaisie", async (original) => ({ ...(await original<object>()), usePeutEcrire: () => true }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => "/comptabilite/inventaires/1" }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: () => {} }) }))
import { InventaireStock } from "./InventaireStock"

const ligne = (cle: string, plus: object = {}) => ({ cle, categorie: "Récoltes en stock", famille: "produit", atelier: "potager", nom: cle, unite: "kg", releve: 27.5, compte: null as number | null, cout: 2, methode: "autre", accepte: true, traitement: "stock", note: "Facture fictive", ...plus })
const contenu = [ligne("Carotte"), ligne("Haricot"), ligne("Laitue", { categorie: "Cultures en cours", traitement: "exclu", cout: null, note: "Récolte à venir" })]
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: { id: 1, version: 1, statut: "brouillon", date: "2026-12-31", releveLe: "2026-12-31", edition: 1, motif: null, notes: null, devise: "EUR", valeur: 0, contenu, comparaison: null, precedent: null } })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("la ligne à compléter reste affichée pendant qu'on tape sa quantité", async () => {
  render(createElement(InventaireStock, { id: 1 }))
  fireEvent.click(await screen.findByRole("button", { name: "Seulement à compléter" }))
  expect(screen.queryByText("Laitue")).toBeNull()
  const [carotte] = screen.getAllByLabelText("Compté, kg") as HTMLInputElement[]
  fireEvent.change(carotte, { target: { value: "1" } })
  // Un seul chiffre suffit à la compléter : elle ne disparaît pas pour autant.
  expect(screen.queryAllByText("Carotte").length).toBeGreaterThan(0)
  fireEvent.change(carotte, { target: { value: "12" } })
  expect(carotte.value).toBe("12")
  expect(screen.getByRole("status").textContent).toContain("1 ligne à compléter")
  fireEvent.click(screen.getByRole("button", { name: "Tout afficher" }))
  expect(screen.getByText("Laitue")).toBeTruthy()
})

it("une ligne sans rien à saisir reste repliée, et s'ouvre sur demande", async () => {
  render(createElement(InventaireStock, { id: 1 }))
  await screen.findByText("Laitue")
  expect(screen.getAllByLabelText("Traitement")).toHaveLength(2)
  expect(screen.getByText("Récolte à venir")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Modifier Laitue" }))
  expect(screen.getAllByLabelText("Traitement")).toHaveLength(3)
})

// Fiche du 2026-12-31 : 500 graines à 0,0048 € s'affichaient « à 0,00 € » à côté de leurs 2,40 €.
it("le résumé d'une ligne garde les décimales utiles du coût unitaire", async () => {
  const radis = ligne("Semences de radis", { unite: "graines", compte: 500, cout: 0.0048 }), carotte = ligne("Carotte", { compte: 3, cout: 2 })
  vi.mocked(fetch).mockResolvedValue(Response.json({ data: { id: 1, version: 1, statut: "brouillon", date: "2026-12-31", releveLe: "2026-12-31", edition: 1, motif: null, notes: null, devise: "EUR", valeur: 0, contenu: [radis, carotte], comparaison: null, precedent: null } }))
  render(createElement(InventaireStock, { id: 1 }))
  expect(await screen.findByText(/500 graines à 0,0048 €\./)).toBeTruthy()
  // Un coût rond garde ses deux décimales, comme avant.
  expect(screen.getByText(/3 kg à 2,00 €\./)).toBeTruthy()
  expect(screen.queryByText(/à 0,00 €/)).toBeNull()
})

it("le refus de valider s'efface dès qu'une ligne est corrigée", async () => {
  render(createElement(InventaireStock, { id: 1 }))
  fireEvent.click(await screen.findByRole("button", { name: "Valider l’inventaire" }))
  expect(screen.getByRole("alert").textContent).toContain("2 lignes restent à compléter")
  fireEvent.change(screen.getAllByLabelText("Compté, kg")[0], { target: { value: "3" } })
  expect(screen.queryByRole("alert")).toBeNull()
})
