// @vitest-environment jsdom
/**
 * Fiche du 2027-01-01 : une pesée corrigée à 5 kg laissait 6 kg en caisse et la commande « Prête ». Le serveur
 * demande (422), la fiche pose la question ; refusée, la saisie reste ; confirmée, la caisse à refaire est dite.
 */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"

const stables = vi.hoisted(() => ({ toast: vi.fn(), confirmer: vi.fn(), routeur: { push: vi.fn() } }))
vi.mock("next/navigation", () => ({ useRouter: () => stables.routeur, useParams: () => ({ id: "31" }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null, PageToolbar: () => null }))
vi.mock("@/components/avis/PartagerRecolte", () => ({ BoutonPartagerRecolte: () => null }))
vi.mock("@/components/blocage/LienSuiviLot", () => ({ LienSuiviLot: () => null }))
vi.mock("@/lib/global-dialog", async (original) => ({ ...(await original<object>()), confirmDialog: stables.confirmer }))
import EditRecoltePage from "./page"

const recolte = {
  id: 31, especeId: "radis", cultureId: 5, date: "2026-12-30T12:00:00.000Z", quantite: 10, unite: "kg", statut: "en_stock", version: 2,
  dateVente: null, datePeremption: null, notes: null, factureId: null, espece: { id: "radis", nom: "Radis fictif" }, culture: { id: 5, variete: null, planche: null },
}
const QUESTION = "Dans ce lot de « Radis fictif », vous avez mis de côté 6 kg pour Restaurant fictif. Après cette correction, il n’y resterait que 5 kg."
const envois: Array<Record<string, unknown>> = []
beforeAll(() => { globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver })
beforeEach(() => {
  envois.length = 0
  stables.toast.mockClear(); stables.confirmer.mockReset(); stables.routeur.push.mockClear()
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method !== "PUT") return Response.json(recolte)
    const corps = JSON.parse(String(init.body)); envois.push(corps)
    return corps.confirmerMisDeCote === true
      ? Response.json({ ...recolte, quantite: corps.quantite, caissesARefaire: ["Restaurant fictif"] })
      : Response.json({ error: QUESTION, code: "STOCK_MIS_DE_COTE" }, { status: 422 })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const corrigerACinq = async () => {
  render(createElement(EditRecoltePage))
  fireEvent.change(await screen.findByLabelText(/Quantité/), { target: { value: "5" } })
  fireEvent.click(screen.getByRole("button", { name: /Enregistrer/ }))
}

it("confirmée, la correction repart avec la décision et nomme la caisse à refaire", async () => {
  stables.confirmer.mockResolvedValue(true)
  await corrigerACinq()
  await waitFor(() => expect(envois).toHaveLength(2))
  expect(stables.confirmer).toHaveBeenCalledWith(QUESTION, expect.objectContaining({ title: "Mis de côté pour une commande" }))
  expect(envois.map((e) => [e.quantite, e.confirmerMisDeCote])).toEqual([[5, undefined], [5, true]])
  await waitFor(() => expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Récolte modifiée", description: expect.stringContaining("Caisse à refaire pour Restaurant fictif : sa préparation est à reprendre.") })))
})

it("refusée, rien ne repart et la fiche reste ouverte avec sa saisie", async () => {
  stables.confirmer.mockResolvedValue(false)
  await corrigerACinq()
  expect(await screen.findByText(/Rien n’a été enregistré : une commande compte encore sur ce lot/)).toBeTruthy()
  expect(envois).toHaveLength(1)
  expect(stables.routeur.push).not.toHaveBeenCalled()
})
