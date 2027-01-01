// @vitest-environment jsdom
/** Une vente saisie par erreur s'annule dans l'onglet Vendu, comme au verger ; facturée, elle se corrige par un avoir (revue du 2026-12-25). */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { vueVente } from "@/lib/api/etat-vu"
import RecoltesPage from "./page"

const { toast, confirmDialog } = vi.hoisted(() => ({ toast: vi.fn(), confirmDialog: vi.fn<(question: string) => Promise<boolean>>(async () => true) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null, PageToolbar: () => null }))
vi.mock("@/components/avis/PartagerRecolte", () => ({ BoutonPartagerRecolte: () => null }))

const vendue = (id: number, client: string, factureId: number | null) => ({
  id, especeId: "carotte", cultureId: 5, date: "2026-12-01T00:00:00.000Z", quantite: 10, unite: "kg", statut: "vendu",
  dateVente: "2026-12-05T00:00:00.000Z", prixKg: 3, prixTotal: 30, clientId: id + 900, clientNom: client, factureId, datePeremption: null, notes: null, version: 2,
  valorisation: null, espece: { id: "carotte", nom: "Carotte fictive", prixKg: null, famille: null }, culture: { id: 5, variete: null, planche: null },
})
const envois: Array<Record<string, unknown>> = []
let reponse: () => Response

beforeEach(() => {
  confirmDialog.mockClear()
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
  // L'empreinte de la vente affichée part avec la réponse (fiche du 2026-12-31) : une vente refaite
  // ailleurs pour un autre client n'est pas celle que la question nommait.
  const vu = vueVente({ statut: "vendu", version: 2, clientId: 931, clientNom: "Camille", dateVente: "2026-12-05T00:00:00.000Z", montant: 30, factureId: null })
  expect(envois).toEqual([{ url: "/api/recoltes/31", statut: "en_stock", prixKg: null, prixTotal: null, dateVente: null, clientId: null, clientNom: null, vu }])
  expect(confirmDialog.mock.calls.at(-1)![0]).toContain("la vente de 10 kg de Carotte fictive à Camille, du 05/12/2026")
})

it("vente refaite ailleurs : le refus est montré et la liste est relue", async () => {
  reponse = () => Response.json({ error: "Cette vente a changé depuis que la question s’est affichée : rien n’a été annulé.", code: "FICHE_CHANGEE" }, { status: 409 })
  fireEvent.click((await ligne("Camille")).getByRole("button", { name: "Annuler la vente" }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Annulation refusée" })))
  const lectures = () => vi.mocked(fetch).mock.calls.filter(([url, init]) => String(url).startsWith("/api/recoltes") && !init?.method).length
  await waitFor(() => expect(lectures()).toBeGreaterThan(2))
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
