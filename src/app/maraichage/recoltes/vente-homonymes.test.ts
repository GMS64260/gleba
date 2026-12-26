// @vitest-environment jsdom
/**
 * Revue du 2026-12-19 : deux clients du même nom se confondaient dans la liste
 * de la vente d'une récolte, et la facture partait toujours à la première fiche.
 */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { CLIENT_HOMONYME_A_CHOISIR } from "@/lib/comptabilite/rattachement-client"
import RecoltesPage from "./page"

const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null, PageToolbar: () => null }))
vi.mock("@/components/avis/PartagerRecolte", () => ({ BoutonPartagerRecolte: () => null }))

const recolte = {
  id: 31, especeId: "carotte", cultureId: 5, date: "2026-12-01T00:00:00.000Z", quantite: 10, unite: "kg", statut: "en_stock",
  dateVente: null, prixKg: null, prixTotal: null, clientId: null, clientNom: null, factureId: null, datePeremption: null, notes: null,
  valorisation: null, espece: { id: "carotte", nom: "Carotte fictive", prixKg: null, famille: null },
  culture: { id: 5, variete: null, planche: null },
}
const clients = [
  { id: 901, nom: "Camille Martin", ville: "Pau" },
  { id: 902, nom: "Camille Martin", ville: "Lyon" },
]
const envois: Array<Record<string, unknown>> = []

// jsdom n'a ni ResizeObserver ni scrollIntoView, que la liste (cmdk) appelle.
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})
beforeEach(() => {
  envois.length = 0
  stables.toast.mockClear()
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      envois.push({ url, ...JSON.parse(String(init.body)) })
      return Response.json({ id: 31 })
    }
    if (url.startsWith("/api/comptabilite/clients")) return Response.json({ data: clients })
    return Response.json({ data: url.includes("en_stock") ? [recolte] : [], total: 0 })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

async function ouvrirVente() {
  render(createElement(RecoltesPage))
  fireEvent.click(await screen.findByRole("button", { name: "Vendre" }))
  fireEvent.change(screen.getByLabelText(/^Prix/), { target: { value: "3" } })
  return screen.getByLabelText("Client") as HTMLInputElement
}

describe("vendre une récolte à un client homonyme", () => {
  it("la fiche choisie dans la liste part par son identifiant", async () => {
    fireEvent.focus(await ouvrirVente())
    fireEvent.click(screen.getByRole("option", { name: /Lyon/ }))
    fireEvent.click(screen.getByRole("button", { name: "Confirmer la vente" }))
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0]).toMatchObject({ url: "/api/recoltes/31", statut: "vendu", clientId: 902, clientNom: "Camille Martin", prixTotal: 30 })
  })

  it("la quantité préremplie se lit avec la virgule, et la corbeille dit ce qu'elle supprime", async () => {
    recolte.quantite = 9.715
    try {
      render(createElement(RecoltesPage))
      expect(await screen.findByRole("button", { name: "Supprimer la récolte : Carotte fictive, 01/12/2026" })).toBeTruthy()
      fireEvent.click(screen.getByRole("button", { name: "Vendre" }))
      expect(screen.getByLabelText<HTMLInputElement>(/^Quantité vendue/).value).toBe("9,715")
    } finally { recolte.quantite = 10 }
  })

  it("le nom seul, porté par deux fiches, n'envoie rien et demande de choisir", async () => {
    fireEvent.change(await ouvrirVente(), { target: { value: "camille martin" } })
    fireEvent.click(screen.getByRole("button", { name: "Confirmer la vente" }))
    expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ description: CLIENT_HOMONYME_A_CHOISIR }))
    expect(envois).toEqual([])
  })
})
