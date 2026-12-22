// @vitest-environment jsdom
/**
 * Revue du 2026-12-19 : deux clients du même nom se confondaient aussi dans la
 * vente des fruits du verger (voir `app/maraichage/recoltes/vente-homonymes.test.ts`).
 */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { CLIENT_HOMONYME_A_CHOISIR } from "@/lib/comptabilite/rattachement-client"
import { ProductionsTab } from "./ProductionsTab"

const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))

const arbre = { id: 4, nom: "Pommier fictif", type: "fruitier", espece: "Pommier" }
const recolte = {
  id: 51, arbreId: 4, arbre, date: "2026-12-01T00:00:00.000Z", quantite: 8, qualite: null, prixKg: 2.5, statut: "en_stock",
  dateVente: null, prixTotal: null, clientId: null, clientNom: null, factureId: null, datePeremption: null, notes: null, numLot: "LOT-FICTIF",
}
const clients = [
  { id: 901, nom: "Camille Martin", ville: "Pau" },
  { id: 902, nom: "Camille Martin", ville: "Lyon" },
]
const envois: Array<Record<string, unknown>> = []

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
      return Response.json({ id: 51 })
    }
    if (url === "/api/arbres/recoltes") return Response.json([recolte])
    if (url === "/api/arbres") return Response.json([arbre])
    return Response.json({ data: url.startsWith("/api/comptabilite/clients") ? clients : [] })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

async function ouvrirVente() {
  render(createElement(ProductionsTab))
  fireEvent.click(await screen.findByTitle("Vendre"))
  fireEvent.change(screen.getByLabelText(/^Mode du règlement/), { target: { value: "Espèces" } })
  // Le champ, puis la recherche de sa liste ouverte, qui porte le même texte.
  return screen.getAllByPlaceholderText("Nom du client")[0]
}

describe("vendre des fruits à un client homonyme", () => {
  it("la fiche choisie dans la liste part par son identifiant", async () => {
    fireEvent.focus(await ouvrirVente())
    fireEvent.click(screen.getByRole("option", { name: /Lyon/ }))
    fireEvent.click(screen.getByRole("button", { name: "Valider la vente" }))
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0]).toMatchObject({ url: "/api/arbres/recoltes/51", statut: "vendu", clientId: 902, clientNom: "Camille Martin", prixTotal: 20 })
  })

  it("le nom seul, porté par deux fiches, n'envoie rien et demande de choisir", async () => {
    fireEvent.change(await ouvrirVente(), { target: { value: "camille martin" } })
    fireEvent.click(screen.getByRole("button", { name: "Valider la vente" }))
    expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ description: CLIENT_HOMONYME_A_CHOISIR }))
    expect(envois).toEqual([])
  })
})
