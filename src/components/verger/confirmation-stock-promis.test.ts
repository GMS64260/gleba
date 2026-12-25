// @vitest-environment jsdom
/** Vendre ou transformer des fruits promis à la boutique : l'écran pose la question et repart avec la réponse. */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import { ProductionsTab } from "./ProductionsTab"
import { TransformationDialog } from "./ProduitsTransformes"

const stables = vi.hoisted(() => ({ toast: vi.fn(), confirmer: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))
vi.mock("@/lib/global-dialog", async (original) => ({ ...(await original<object>()), confirmDialog: stables.confirmer }))

const arbre = { id: 4, nom: "Pommier fictif", type: "fruitier", espece: "Pommier" }
const lot = {
  id: 51, arbreId: 4, arbre, date: "2026-12-01T00:00:00.000Z", quantite: 8, qualite: null, prixKg: 2.5, statut: "en_stock",
  dateVente: null, prixTotal: null, clientId: null, clientNom: null, factureId: null, datePeremption: null, notes: null, numLot: "LOT-FICTIF",
}
const envois: Array<Record<string, unknown>> = []
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})
beforeEach(() => {
  envois.length = 0
  vi.clearAllMocks()
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method) {
      const corps = JSON.parse(String(init.body))
      envois.push(corps)
      return corps.confirmerStockPromis
        ? Response.json({ id: 51, produit: "Jus", numLot: "TR-1", quantite: 5, unite: "bouteille" })
        : Response.json({ code: "STOCK_PROMIS_BOUTIQUE", error: "Ce stock est promis à la commande CMD-1 de la boutique." }, { status: 422 })
    }
    if (url.startsWith("/api/arbres/recoltes")) return Response.json([lot])
    if (url === "/api/arbres") return Response.json([arbre])
    return Response.json({ data: [] })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const vendre = async () => {
  render(createElement(ProductionsTab))
  fireEvent.click(await screen.findByTitle("Vendre"))
  fireEvent.change(screen.getByLabelText(/^Mode du règlement/), { target: { value: "Espèces" } })
  fireEvent.click(screen.getByRole("button", { name: "Valider la vente" }))
}
const transformer = async () => {
  render(createElement(TransformationDialog, { open: true, onOpenChange: () => {}, lotInitialId: 51 }))
  await waitFor(() => expect((screen.getByLabelText("Kilos") as HTMLInputElement).value).toBe("8"))
  fireEvent.change(screen.getByLabelText("Produit obtenu *"), { target: { value: "Jus" } })
  fireEvent.change(screen.getByLabelText("Quantité obtenue *"), { target: { value: "5" } })
  fireEvent.click(screen.getByRole("button", { name: "Mettre le produit en stock" }))
}

it.each([["vente", vendre, "Vente enregistrée"], ["transformation", transformer, "Produit transformé en stock"]])("%s confirmée : la même demande repart avec l'accord", async (_nom, agir, succes) => {
  stables.confirmer.mockResolvedValue(true)
  await agir()
  await waitFor(() => expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ title: succes })))
  expect(stables.confirmer.mock.calls[0][0]).toContain("CMD-1")
  expect(envois).toHaveLength(2)
  expect(envois[1]).toEqual({ ...envois[0], confirmerStockPromis: true })
})

it.each([["vente", vendre], ["transformation", transformer]])("%s refusée par l'utilisateur : rien d'autre ne part et aucun succès n'est annoncé", async (_nom, agir) => {
  stables.confirmer.mockResolvedValue(false)
  await agir()
  await waitFor(() => expect(stables.confirmer).toHaveBeenCalledTimes(1))
  expect(envois).toHaveLength(1)
  expect(stables.toast).not.toHaveBeenCalled()
})
