// @vitest-environment jsdom
/**
 * Fiche du 2026-12-31 : la vente d'un lot pesé pendant un délai avant récolte
 * est refusée, son don passait sans un mot. Le serveur montre le délai ; l'écran
 * ne renvoie la sortie qu'une fois la décision confirmée.
 */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import RecoltesPage from "./page"

const { toast, confirmDialog } = vi.hoisted(() => ({
  toast: vi.fn(),
  confirmDialog: vi.fn<(question: string, options?: { title?: string; confirmLabel?: string; cancelLabel?: string }) => Promise<boolean>>(async () => true),
}))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null, PageToolbar: () => null }))
vi.mock("@/components/avis/PartagerRecolte", () => ({ BoutonPartagerRecolte: () => null }))

const DELAI = "Délai avant récolte en cours sur ce lot. DAR : récolte du 26/03/2026 avant la fin du délai saisi pour Produit fictif. Sa mise en vente serait refusée ; le donner reste votre décision, à confirmer."
const enStock = {
  id: 41, especeId: "radis", cultureId: 5, date: "2026-03-26T00:00:00.000Z", quantite: 2, unite: "kg", statut: "en_stock",
  datePeremption: null, notes: null, version: 0, valorisation: null, espece: { id: "radis", nom: "Radis fictif", prixKg: null, famille: null }, culture: { id: 5, variete: null, planche: null },
}
const envois: Array<Record<string, unknown>> = []

beforeEach(() => {
  envois.length = 0
  toast.mockClear()
  confirmDialog.mockReset()
  confirmDialog.mockResolvedValue(true)
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method !== "PATCH") return Response.json({ data: url.includes("statut=en_stock") ? [enStock] : [], total: 1 })
    const corps = JSON.parse(String(init.body))
    envois.push({ url, ...corps })
    return corps.confirmerDar
      ? Response.json({ id: 41 })
      : Response.json({ error: DELAI, code: "DAR_A_CONFIRMER", traitements: [{ produit: "Produit fictif" }], darVu: "1:fictif" }, { status: 409 })
  }))
})
afterEach(() => { cleanup(); window.localStorage.clear(); vi.unstubAllGlobals() })

async function donner() {
  render(createElement(RecoltesPage))
  fireEvent.click(within((await screen.findByText("Radis fictif")).closest("tr")!).getByRole("button", { name: "Don" }))
  fireEvent.submit((await screen.findByLabelText(/Quantité/)).closest("form")!)
}

it("le délai est montré avant d'enregistrer ; confirmé, le don repart avec la confirmation", async () => {
  await donner()
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Don enregistré" })))
  expect(confirmDialog).toHaveBeenCalledWith(DELAI, expect.objectContaining({ title: "Délai avant récolte en cours", confirmLabel: "Enregistrer le don", cancelLabel: "Ne rien enregistrer" }))
  expect(envois).toEqual([
    { url: "/api/recoltes/41", statut: "don", versionLue: 0, quantiteSortie: 2 },
    // La confirmation renvoie l'empreinte des délais montrés : elle ne vaut que pour eux.
    { url: "/api/recoltes/41", statut: "don", versionLue: 0, quantiteSortie: 2, confirmerDar: true, darVu: "1:fictif" },
  ])
})

it("sans confirmation, rien n'est enregistré et la saisie reste ouverte", async () => {
  confirmDialog.mockResolvedValue(false)
  await donner()
  await waitFor(() => expect(confirmDialog).toHaveBeenCalled())
  expect(envois).toEqual([{ url: "/api/recoltes/41", statut: "don", versionLue: 0, quantiteSortie: 2 }])
  expect(toast).not.toHaveBeenCalled()
  expect(screen.getByLabelText(/Quantité/)).toBeTruthy()
})
