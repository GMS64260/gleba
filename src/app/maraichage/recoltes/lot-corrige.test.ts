// @vitest-environment jsdom
/**
 * Fiche du 2027-01-01 : la fenêtre « Radis - 2,5 kg » restait ouverte pendant qu'un autre poste rattachait le lot
 * aux poireaux, et sa confirmation vendait les poireaux au prix des radis. La vente et la sortie disent la version
 * qu'elles montrent ; refusées, la fenêtre reprend le lot du moment et le prix se redonne.
 */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"

const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null, PageToolbar: () => null }))
vi.mock("@/components/avis/PartagerRecolte", () => ({ BoutonPartagerRecolte: () => null }))
import RecoltesPage from "./page"

const radis = {
  id: 31, version: 0, especeId: "radis", cultureId: 5, date: "2026-12-01T00:00:00.000Z", quantite: 2.5, unite: "kg", statut: "en_stock",
  dateVente: null, prixKg: null, prixTotal: null, clientId: null, clientNom: null, factureId: null, datePeremption: null, notes: null,
  valorisation: null, espece: { id: "radis", nom: "Radis fictif", prixKg: null, famille: null },
  culture: { id: 5, variete: null, planche: null },
}
const poireau = { ...radis, version: 1, especeId: "poireau", cultureId: 6, espece: { id: "poireau", nom: "Poireau fictif", prixKg: null, famille: null }, culture: { id: 6, variete: null, planche: null } }
const MESSAGE = "Ce lot a été corrigé depuis l’ouverture de cette fenêtre : c’est maintenant Poireau fictif, 2,5 kg."
const envois: Array<Record<string, unknown>> = []
let enBase: Record<string, unknown> | null = radis

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-03T11:00:00Z"))
  envois.length = 0
  enBase = radis
  stables.toast.mockClear()
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      const corps = JSON.parse(String(init.body))
      envois.push(corps)
      return corps.versionLue === enBase?.version ? Response.json({ id: 31 }) : Response.json({ error: MESSAGE, code: "LOT_CHANGE" }, { status: 409 })
    }
    if (url === "/api/recoltes/31") return enBase ? Response.json(enBase) : Response.json({ error: "Récolte #31 non trouvée" }, { status: 404 })
    if (url.startsWith("/api/comptabilite/clients")) return Response.json({ data: [] })
    return Response.json({ data: url.includes("en_stock") && enBase ? [enBase] : [], total: 0 })
  }))
})
afterEach(() => {
  cleanup()
  window.localStorage.clear()
  window.sessionStorage.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const champ = (nom: RegExp | string) => screen.getByLabelText(nom) as HTMLInputElement
async function ouvrirVente() {
  render(createElement(RecoltesPage))
  fireEvent.click(await screen.findByRole("button", { name: "Vendre" }))
  fireEvent.change(champ(/^Prix/), { target: { value: "4" } })
  fireEvent.change(champ("Client"), { target: { value: "Marché" } })
}
const confirmer = () => fireEvent.click(screen.getByRole("button", { name: "Confirmer la vente" }))

it("lot devenu une autre espèce : rien n'est vendu, la fenêtre la nomme et redemande le prix avant une nouvelle confirmation", async () => {
  await ouvrirVente()
  enBase = poireau
  confirmer()
  await waitFor(() => expect(screen.getByText(/Poireau fictif - 2,5 kg/)).toBeTruthy())
  expect(envois).toEqual([expect.objectContaining({ statut: "vendu", versionLue: 0 })])
  expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Lot modifié", description: MESSAGE }))
  expect(champ(/^Prix/).value).toBe("")
  expect(champ("Client").value).toBe("Marché")

  await waitFor(() => expect((screen.getByRole("button", { name: "Confirmer la vente" }) as HTMLButtonElement).disabled).toBe(false))
  confirmer()
  expect(stables.toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Prix manquant" }))
  expect(envois).toHaveLength(1)
  fireEvent.change(champ(/^Prix/), { target: { value: "3" } })
  confirmer()
  await waitFor(() => expect(envois).toHaveLength(2))
  expect(envois[1]).toMatchObject({ versionLue: 1, prixKg: 3, prixTotal: 7.5, quantiteVendue: 2.5 })
})

it("même espèce, poids corrigé : le prix reste, la quantité suit le lot entier", async () => {
  await ouvrirVente()
  enBase = { ...radis, version: 1, quantite: 3 }
  confirmer()
  await waitFor(() => expect(screen.getByText(/Radis fictif - 3 kg/)).toBeTruthy())
  expect(champ(/^Prix/).value).toBe("4")
  expect(champ(/^Quantité vendue/).value).toBe("3")
})

it("lot qui n'est plus en stock à la relecture : la fenêtre se ferme, sans rien vendre", async () => {
  await ouvrirVente()
  enBase = { ...poireau, statut: "vendu" }
  confirmer()
  await waitFor(() => expect(screen.queryByRole("button", { name: "Confirmer la vente" })).toBeNull())
  expect(envois).toHaveLength(1)
})

it("la sortie suit la même règle : elle nomme le lot du moment et se valide à nouveau", async () => {
  render(createElement(RecoltesPage))
  fireEvent.click(await screen.findByRole("button", { name: "Perte" }))
  const enregistrer = () => fireEvent.click(screen.getByRole("button", { name: "Enregistrer la sortie" }))
  enBase = poireau
  enregistrer()
  await waitFor(() => expect(screen.getByText(/Poireau fictif - 2,5 kg en stock/)).toBeTruthy())
  expect(envois).toEqual([expect.objectContaining({ versionLue: 0, quantiteSortie: 2.5 })])
  await waitFor(() => expect((screen.getByRole("button", { name: "Enregistrer la sortie" }) as HTMLButtonElement).disabled).toBe(false))
  enregistrer()
  await waitFor(() => expect(envois).toHaveLength(2))
  expect(envois[1]).toMatchObject({ versionLue: 1, quantiteSortie: 2.5 })
})
