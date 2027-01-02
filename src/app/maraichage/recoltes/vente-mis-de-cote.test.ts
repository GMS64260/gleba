// @vitest-environment jsdom
/**
 * Fiche du 2026-12-31 : la vente depuis Récoltes prenait les 6 kg d'un lot mis de côté pour une commande prête,
 * sans un mot. Comme à la livraison, le serveur demande (422) et l'écran pose la question ; confirmée, la
 * vente dit la caisse à refaire.
 */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"

const stables = vi.hoisted(() => ({ toast: vi.fn(), confirmer: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null, PageToolbar: () => null }))
vi.mock("@/components/avis/PartagerRecolte", () => ({ BoutonPartagerRecolte: () => null }))
vi.mock("@/lib/global-dialog", async (original) => ({ ...(await original<object>()), confirmDialog: stables.confirmer }))
import RecoltesPage from "./page"

const recolte = {
  id: 31, especeId: "radis", cultureId: 5, date: "2026-12-01T00:00:00.000Z", quantite: 10, unite: "kg", statut: "en_stock",
  dateVente: null, prixKg: null, prixTotal: null, clientId: null, clientNom: null, factureId: null, datePeremption: null, notes: null,
  valorisation: null, espece: { id: "radis", nom: "Radis fictif", prixKg: null, famille: null },
  culture: { id: 5, variete: null, planche: null },
}
const QUESTION = "Dans ce lot de « Radis fictif », vous avez mis de côté 6 kg pour Restaurant fictif. Cette sortie en prend une partie."
const envois: Array<Record<string, unknown>> = []

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-03T11:00:00Z"))
  envois.length = 0
  stables.toast.mockClear()
  stables.confirmer.mockReset()
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      const corps = JSON.parse(String(init.body))
      envois.push(corps)
      return corps.confirmerMisDeCote === true
        ? Response.json({ id: 31, caissesARefaire: ["Restaurant fictif"] })
        : Response.json({ error: QUESTION, code: "STOCK_MIS_DE_COTE" }, { status: 422 })
    }
    if (url.startsWith("/api/comptabilite/clients")) return Response.json({ data: [] })
    return Response.json({ data: url.includes("en_stock") ? [recolte] : [], total: 0 })
  }))
})
afterEach(() => {
  cleanup()
  window.localStorage.clear()
  window.sessionStorage.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function vendre() {
  render(createElement(RecoltesPage))
  fireEvent.click(await screen.findByRole("button", { name: "Vendre" }))
  fireEvent.change(screen.getByLabelText(/^Prix/), { target: { value: "3" } })
  fireEvent.change(screen.getByLabelText("Client"), { target: { value: "Marché" } })
  fireEvent.click(screen.getByRole("button", { name: "Confirmer la vente" }))
  await waitFor(() => expect(stables.confirmer).toHaveBeenCalledTimes(1))
}

it("la vente d'un lot mis de côté pose la question du serveur ; « Garder pour la commande » ne vend rien", async () => {
  stables.confirmer.mockResolvedValue(false)
  await vendre()
  expect(stables.confirmer).toHaveBeenCalledWith(QUESTION, expect.objectContaining({ title: "Mis de côté pour une commande", confirmLabel: "Vendre quand même", cancelLabel: "Garder pour la commande" }))
  await waitFor(() => expect(screen.getByRole("button", { name: "Confirmer la vente" })).toBeTruthy())
  expect(envois).toHaveLength(1)
  expect(envois[0]).not.toHaveProperty("confirmerMisDeCote")
  expect(stables.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Vente enregistrée" }))
})

it("« Vendre quand même » renvoie la vente avec la décision, et dit la caisse à refaire", async () => {
  stables.confirmer.mockResolvedValue(true)
  await vendre()
  await waitFor(() => expect(envois).toHaveLength(2))
  expect(envois[1]).toMatchObject({ statut: "vendu", quantiteVendue: 10, prixTotal: 30, clientNom: "Marché", confirmerMisDeCote: true })
  await waitFor(() => expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Vente enregistrée", description: "Caisse à refaire pour Restaurant fictif : la commande est repassée « à préparer »." })))
})
