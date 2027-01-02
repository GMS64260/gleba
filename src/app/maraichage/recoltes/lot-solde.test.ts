// @vitest-environment jsdom
/**
 * Fiche du 2026-12-31 : 10,5 kg de radis récoltés puis livrés par un bon ; le
 * lot garde le statut « en stock » avec un reste nul et n'apparaissait dans
 * aucun onglet du registre, alors que Planification le comptait récolté.
 */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import RecoltesPage from "./page"

// Fonction stable, comme le vrai hook : le chargement de la page en dépend, une nouvelle
// fonction à chaque rendu le relançait sans fin.
const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: vi.fn(async () => true) }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null, PageToolbar: () => null }))
vi.mock("@/components/avis/PartagerRecolte", () => ({ BoutonPartagerRecolte: () => null }))

const lot = (id: number, over: Record<string, unknown>) => ({
  id, especeId: "radis", cultureId: 5, date: "2026-12-01T00:00:00.000Z", quantite: 10.5, unite: "kg", statut: "en_stock",
  dateVente: null, prixKg: null, prixTotal: null, clientId: null, clientNom: null, factureId: null, datePeremption: null, notes: null,
  valorisation: null, espece: { id: "radis", nom: "Radis fictif", prixKg: null, famille: null }, culture: { id: 5, variete: null, planche: null }, ...over,
})
let stock: unknown[] = []
let historique: unknown[] = []

beforeEach(() => {
  stock = []; historique = []
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json({ data: url.includes("statut=en_stock") ? stock : url.startsWith("/api/recoltes") ? historique : [], total: 0 })))
})
// Les onglets mémorisent le dernier ouvert : un test ne commence pas sur l'onglet du précédent.
afterEach(() => { cleanup(); window.localStorage.clear(); vi.unstubAllGlobals() })

async function onglet(nom: string) {
  render(createElement(RecoltesPage))
  fireEvent.mouseDown(await screen.findByRole("tab", { name: nom }), { button: 0 })
}

it("montre dans Sorties le lot soldé par un bon de livraison, en lecture seule", async () => {
  stock = [lot(1, { stockDisponibleCommercial: 0, sorties: { livraison: 10.5 } })]
  await onglet("Sorties (1)")
  const ligne = within((await screen.findByTestId("sortie-a-part")).closest("tr")!)
  expect(ligne.getByText("Livré ou facturé")).toBeTruthy()
  expect(ligne.getByText("10,5 kg")).toBeTruthy()
  expect(ligne.getByText(/soldé/)).toBeTruthy()
  expect(ligne.queryByRole("button", { name: "Remettre en stock" })).toBeNull()
})

it("montre à part la perte et la livraison d’un lot encore en stock", async () => {
  stock = [lot(2, { quantite: 10, stockDisponibleCommercial: 3, sorties: { livraison: 5, perte: 2 } })]
  await onglet("Sorties (2)")
  const lignes = await screen.findAllByTestId("sortie-a-part")
  expect(lignes.map((l) => l.textContent)).toEqual(expect.arrayContaining([expect.stringContaining("Livré ou facturé"), expect.stringContaining("Perte")]))
  expect(lignes[0].textContent).toContain("3 kg encore en stock")
})

it("ne compte pas en sortie le lot libre, le lot entier ni le lot en boutique", async () => {
  stock = [lot(3, {}), lot(4, { stockDisponibleCommercial: 10.5 }), lot(5, { stockDisponibleCommercial: 0, horsStock: true })]
  render(createElement(RecoltesPage))
  expect(await screen.findByRole("tab", { name: "Sorties (0)" })).toBeTruthy()
})

it("range enfin un lot « à compléter » dans Sorties, avec son nom", async () => {
  historique = [lot(6, { statut: "a_completer" })]
  await onglet("Sorties (1)")
  expect(await screen.findByText("À compléter")).toBeTruthy()
})

it("montre dans Stock, en lecture seule, la récolte dont le stock vit en boutique", async () => {
  stock = [lot(3, { horsStock: true, produitsBoutique: [{ id: 7 }] })]
  render(createElement(RecoltesPage))
  expect(await screen.findByRole("tab", { name: "Stock (1)" })).toBeTruthy()
  const table = await screen.findByTestId("recoltes-en-boutique")
  expect(within(table).getByText("En boutique")).toBeTruthy()
  expect(within(table).getByText("Radis fictif")).toBeTruthy()
  expect(within(table).queryByRole("button")).toBeNull()
  expect(screen.getByText(/Aucune autre récolte en stock/)).toBeTruthy()
})

// Fiche du 2026-12-31 : confier une part d'un lot à la boutique la disait « Livrée ou facturée » avant toute commande.
it("une part confiée à la boutique reste en stock : le lot compte une fois, avec ses deux emplacements", async () => {
  stock = [lot(8, { stockDisponibleCommercial: 6.125, stockBoutique: 4.375, produitsBoutique: [{ id: 7 }] })]
  render(createElement(RecoltesPage))
  expect(await screen.findByRole("tab", { name: "Stock (1)" })).toBeTruthy()
  expect(screen.getByRole("tab", { name: "Sorties (0)" })).toBeTruthy()
  expect(within(await screen.findByTestId("recoltes-en-boutique")).getByText("dont 4,375 kg en boutique")).toBeTruthy()
  // La carte totalise des pesées : au gramme, comme la ligne du lot (QA-174).
  expect(screen.getByText("et 4,375 kg en boutique")).toBeTruthy()
})

it("confié en entier à la boutique, rien de vendu : le lot se voit en boutique, pas dans Sorties", async () => {
  stock = [lot(9, { stockDisponibleCommercial: 0, stockBoutique: 10.5, produitsBoutique: [{ id: 7 }] })]
  render(createElement(RecoltesPage))
  expect(await screen.findByRole("tab", { name: "Stock (1)" })).toBeTruthy()
  expect(screen.getByRole("tab", { name: "Sorties (0)" })).toBeTruthy()
})
