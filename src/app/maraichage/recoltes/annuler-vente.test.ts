// @vitest-environment jsdom
/** Une vente saisie par erreur s'annule dans l'onglet Vendu, comme au verger ; facturée, elle se corrige par un avoir (revue du 2026-12-25). */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import RecoltesPage from "./page"

const { toast, confirmDialog } = vi.hoisted(() => ({ toast: vi.fn(), confirmDialog: vi.fn(async () => true) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null, PageToolbar: () => null }))
vi.mock("@/components/avis/PartagerRecolte", () => ({ BoutonPartagerRecolte: () => null }))

const vendue = (id: number, client: string, factureId: number | null) => ({
  id, especeId: "carotte", cultureId: 5, date: "2026-12-01T00:00:00.000Z", quantite: 10, unite: "kg", statut: "vendu",
  dateVente: "2026-12-05T00:00:00.000Z", prixKg: 3, prixTotal: 30, clientId: null, clientNom: client, factureId, datePeremption: null, notes: null,
  valorisation: null, espece: { id: "carotte", nom: "Carotte fictive", prixKg: null, famille: null }, culture: { id: 5, variete: null, planche: null },
})
const envois: Array<Record<string, unknown>> = []
let reponse: () => Response

beforeEach(() => {
  envois.length = 0
  reponse = () => Response.json({ id: 31 })
  toast.mockClear()
  confirmDialog.mockResolvedValue(true)
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method !== "PATCH") return Response.json({ data: url.includes("statut=vendu") ? [vendue(31, "Camille", null), vendue(32, "Mairie", 7)] : [], total: 2 })
    envois.push({ url, ...JSON.parse(String(init.body)) })
    return reponse()
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

async function ligne(client: string) {
  render(createElement(RecoltesPage))
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Vendu (2)" }), { button: 0 })
  return within((await screen.findByText(client)).closest("tr")!)
}

it("rend le lot au stock sans rien garder de la vente", async () => {
  fireEvent.click((await ligne("Camille")).getByRole("button", { name: "Annuler la vente" }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Vente annulée" })))
  expect(envois).toEqual([{ url: "/api/recoltes/31", statut: "en_stock", prixKg: null, prixTotal: null, dateVente: null, clientId: null, clientNom: null }])
})

it("facturée, elle n'a pas ce bouton", async () => {
  expect((await ligne("Mairie")).queryByRole("button", { name: "Annuler la vente" })).toBeNull()
})

it("sans accord, rien ne part ; un refus de Gleba est montré", async () => {
  confirmDialog.mockResolvedValueOnce(false)
  const bouton = (await ligne("Camille")).getByRole("button", { name: "Annuler la vente" })
  fireEvent.click(bouton)
  await waitFor(() => expect(confirmDialog).toHaveBeenCalled())
  expect(envois).toEqual([])
  reponse = () => Response.json({ error: "Cette pièce a des règlements." }, { status: 409 })
  fireEvent.click(bouton)
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Annulation refusée", description: "Cette pièce a des règlements." })))
})

it("lecture en panne : aucun « 0 kg en stock », la page dit qu'elle n'a pas pu lire", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.startsWith("/api/recoltes") ? Response.json({ error: "Indisponible" }, { status: 503 }) : Response.json({ data: [] }))))
  render(createElement(RecoltesPage))
  expect((await screen.findByRole("alert")).textContent).toContain("n'ont pas pu être chargées")
  expect(screen.queryByText("CA Ventes")).toBeNull()
})
