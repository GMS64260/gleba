// @vitest-environment jsdom
/** Fiches du 2026-12-27 : péremption à la transformation, sorties de clôture de marché, tickets de caisse. */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import { ProductionsTab } from "./ProductionsTab"
import { TransformationDialog } from "./ProduitsTransformes"
import { MontantCommercial, PiecesCommerciales } from "./SuiviVenteCommerciale"
import type { VenteCommercialeVerger } from "@/lib/verger/suivi-commercial-types"

const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))

const arbre = { id: 4, nom: "Pommier fictif", type: "fruitier", espece: "Pommier" }
const base = {
  id: 51, arbreId: 4, arbre, date: "2026-10-01T00:00:00.000Z", quantite: 8, qualite: null, prixKg: 2.5, statut: "en_stock",
  dateVente: null, prixTotal: null, clientId: null, clientNom: null, factureId: null, datePeremption: null, notes: null, numLot: "LOT-FICTIF",
}
let lots: object[] = []
const envois: Array<Record<string, unknown>> = []
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})
beforeEach(() => {
  envois.length = 0
  stables.toast.mockClear()
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method) { envois.push(JSON.parse(String(init.body))); return Response.json({ id: 1, produit: "Jus", numLot: "TR-1", quantite: 5, unite: "bouteille" }) }
    if (url.startsWith("/api/arbres/recoltes")) return Response.json(lots)
    if (url === "/api/arbres") return Response.json([arbre])
    return Response.json({ data: [] })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("un lot périmé à la date choisie bloque l'envoi et se signale ; une date antérieure le libère", async () => {
  lots = [{ ...base, datePeremption: "2026-10-20T00:00:00.000Z" }]
  render(createElement(TransformationDialog, { open: true, onOpenChange: () => {}, lotInitialId: 51 }))
  await waitFor(() => expect((screen.getByLabelText("Kilos") as HTMLInputElement).value).toBe("8"))
  fireEvent.change(screen.getByLabelText("Produit obtenu *"), { target: { value: "Jus" } })
  fireEvent.change(screen.getByLabelText("Quantité obtenue *"), { target: { value: "5" } })
  const date = document.querySelector<HTMLInputElement>("input[type=date]")!
  fireEvent.change(date, { target: { value: "2026-10-21" } })
  const lot = screen.getByLabelText("Lot")
  expect(screen.getByRole("alert").textContent).toContain("20/10/2026")
  expect(lot.getAttribute("aria-invalid")).toBe("true")
  expect(document.getElementById(lot.getAttribute("aria-describedby")!)).toBe(screen.getByRole("alert"))
  fireEvent.click(screen.getByRole("button", { name: "Mettre le produit en stock" }))
  expect(envois).toHaveLength(0)
  expect(document.activeElement).toBe(lot)
  fireEvent.change(date, { target: { value: "2026-10-20" } })
  expect(screen.queryByRole("alert")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Mettre le produit en stock" }))
  await waitFor(() => expect(envois).toHaveLength(1))
})

it("un lot bloqué se reconnaît dans la liste, avant d'être choisi", async () => {
  lots = [{ ...base, bloque: true }]
  render(createElement(TransformationDialog, { open: true, onOpenChange: () => {} }))
  expect((await screen.findByRole("option", { name: /lot bloqué/ })).textContent).toContain("8 kg")
})

it("un don de clôture se lit en clair, mène au bilan du marché et ne propose pas d'annuler", async () => {
  lots = [{ ...base, stockDisponibleCommercial: 5, mouvementsCommerciaux: [
    { id: "m1", nature: "caisse_don", quantite: 2, unite: "kg", date: "2026-10-02T00:00:00.000Z", notes: null, marche: { nom: "Marché fictif", href: "/caisse/sessions/s1" } },
    { id: "m2", nature: "consomme", quantite: 1, unite: "kg", date: "2026-10-03T00:00:00.000Z", notes: null },
  ] }]
  render(createElement(ProductionsTab))
  await screen.findByTitle("Vendre")
  fireEvent.mouseDown(screen.getByRole("tab", { name: /Pertes & usages/ }))
  expect(await screen.findByText("Don en clôture de marché")).toBeTruthy()
  expect(document.body.textContent).not.toContain("caisse_don")
  expect(screen.getByText("Bilan : Marché fictif").getAttribute("href")).toBe("/caisse/sessions/s1")
  // Seul l'usage noté au verger garde son bouton.
  expect(screen.getAllByRole("button", { name: /Annuler/ })).toHaveLength(1)
})

it("un ticket de caisse montre son montant net, le remboursement et le marché", () => {
  const vente: VenteCommercialeVerger = { cle: "caisse:1", date: "2026-10-02T00:00:00.000Z", quantiteLivree: 2, quantiteRetournee: 1, quantiteNette: 1, unite: "kg", devise: "EUR",
    montantLivre: 6, revenuTTC: 3, montantAvoirs: 3, documents: [], facture: null, clientNom: "Vente au marché", caisse: { ticket: "T-1", marche: "Marché fictif", href: "/caisse/sessions/s1" } }
  render(createElement("div", null, createElement(MontantCommercial, { vente }), createElement(PiecesCommerciales, { vente })))
  expect(document.body.textContent).toMatch(/3,00\s€.*Après 3,00\s€ remboursés/)
  expect(screen.getByRole("link").textContent).toBe("Caisse · Marché fictif · T-1")
})
