// @vitest-environment jsdom
/** Productions > Bois : date à venir, lots mesurés au poids, liste non chargée. */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import { ProductionsTab } from "./ProductionsTab"

const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search), usePathname: () => "/verger" }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))

const arbre = { id: 9, nom: "Chêne fictif", type: "forestier", espece: "Chêne" }
const lot = {
  id: 71, arbreId: 9, arbre, date: "2026-12-01T00:00:00.000Z", type: "elagage", volumeM3: null as number | null, volumeStere: null, poidsKg: 350 as number | null,
  statut: "en_stock", destination: null, prixVente: null, clientId: null, clientNom: null, factureId: null, notes: null,
}
let lots: unknown[] = []
let etats: Record<string, number> = {}
const envois: string[] = []

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})
beforeEach(() => {
  localStorage.clear() // Le sous-onglet ouvert y est mémorisé.
  lots = [lot]
  etats = {}
  envois.length = 0
  stables.toast.mockClear()
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method) { envois.push(url); return Response.json({ id: 71 }) }
    if (etats[url]) return Response.json({ error: "Indisponible" }, { status: etats[url] })
    if (url === "/api/arbres/bois") return Response.json(lots)
    if (url === "/api/arbres/recoltes") return Response.json([])
    if (url === "/api/arbres") return Response.json([arbre])
    return Response.json({ data: [] })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, "", "/") })

const ouvrirBois = async () => {
  render(createElement(ProductionsTab))
  const onglet = await screen.findByRole("tab", { name: /Production Bois/ })
  fireEvent.mouseDown(onglet)
  fireEvent.click(onglet)
}

it("un stock mesuré au poids affiche ses kilos, pas « 0 m³ »", async () => {
  await ouvrirBois()
  const carte = (await screen.findByText("En stock")).closest<HTMLElement>("div.pt-4")!
  await waitFor(() => expect(carte.textContent).toContain("350 kg"))
  expect(carte.textContent).not.toContain("0 m³")
})

it("volume et poids s'affichent ensemble quand les deux existent", async () => {
  lots = [lot, { ...lot, id: 72, volumeM3: 0.2, poidsKg: null }]
  await ouvrirBois()
  const carte = (await screen.findByText("En stock")).closest<HTMLElement>("div.pt-4")!
  await waitFor(() => expect(carte.textContent).toContain("0,2 m³"))
  expect(carte.textContent).toContain("350 kg")
})

it("le formulaire refuse une coupe datée après aujourd'hui, sans envoi", async () => {
  await ouvrirBois()
  fireEvent.click(await screen.findByRole("button", { name: /Nouvelle production/ }))
  const formulaire = document.querySelector("form")!
  fireEvent.change(formulaire.querySelector("input[type=date]")!, { target: { value: "2099-10-11" } })
  fireEvent.change(formulaire.querySelectorAll("input[inputmode=decimal]")[1], { target: { value: "40" } })
  fireEvent.submit(formulaire)
  await waitFor(() => expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Date de production à corriger" })))
  expect(envois).toEqual([])
})

it.each([
  ["le bois", "/api/arbres/bois", ouvrirBois, "Aucun bois en stock"],
  ["les récoltes", "/api/arbres/recoltes", async () => { render(createElement(ProductionsTab)) }, "Aucune récolte en stock"],
])("%s non chargé : l'écran le dit au lieu d'afficher une liste vide, puis se recharge", async (_nom, url, ouvrir, vide) => {
  etats = { [url]: 500 }
  await ouvrir()
  expect((await screen.findByRole("alert")).textContent).toContain("n’ont pas pu être chargé")
  expect(screen.queryByText(vide)).toBeNull()
  etats = {}
  fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
})

it("un lien vers le bois ouvre le bois, pas les récoltes de fruits (FB-I21D3Q)", async () => {
  window.history.replaceState(null, "", "/verger?tab=productions&sub=bois")
  render(createElement(ProductionsTab))
  expect((await screen.findByRole("tab", { name: /Production Bois/ })).getAttribute("aria-selected")).toBe("true")
  expect(await screen.findByText("En stock")).toBeTruthy()
  const fruits = screen.getByRole("tab", { name: /Récolte/ })
  fireEvent.mouseDown(fruits); fireEvent.click(fruits)
  await waitFor(() => expect(window.location.search).toBe("?tab=productions&sub=recoltes"))
})

it("un lot bloqué dit pourquoi, perd son raccourci de livraison, et ne se note vendu qu'avant le blocage", async () => {
  lots = [{ ...lot, blocage: { date: "2026-12-02", motif: "Bois traité par erreur" } }]
  await ouvrirBois()
  expect(await screen.findByText("Lot bloqué depuis le 02/12/2026 : Bois traité par erreur")).toBeTruthy()
  expect(screen.queryByRole("link", { name: "Préparer un BL" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Vendre" }))
  const jour = await screen.findByLabelText<HTMLInputElement>("Date de vente")
  expect(jour.value).toBe("")
  expect(screen.getByText(/Seule une vente faite avant ce jour peut être notée/)).toBeTruthy()
  fireEvent.change(jour, { target: { value: "2026-12-02" } })
  expect(await screen.findByText(/Il ne peut sortir que pour une perte/)).toBeTruthy()
  fireEvent.change(jour, { target: { value: "2026-12-01" } })
  await waitFor(() => expect(screen.queryByText(/Il ne peut sortir que pour une perte/)).toBeNull())
})
