// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ toast: vi.fn(), router: { push: vi.fn() }, params: { id: "12" }, session: { data: { user: { id: "eleveur-fictif" } }, status: "authenticated" } }))
vi.mock("next/navigation", () => ({
  useParams: () => m.params,
  useRouter: () => m.router,
  usePathname: () => "/elevage/animaux/12",
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("next-auth/react", () => ({ useSession: () => m.session }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null }))
vi.mock("@/components/elevage/GenealogyTree", () => ({ GenealogyTree: () => null }))
vi.mock("@/components/elevage/StatutsSanitairesAnimal", () => ({ StatutsSanitairesAnimal: () => null }))

import AnimalDetailPage from "./page"

const soin = (finAttenteOeufs: string | null) => ({
  id: 1, date: "2026-06-01T12:00:00.000Z", type: "Vermifuge", description: null, produit: "Vermifuge fictif",
  dose: null, motif: null, notes: null, datePrevue: null, cout: null, fait: true,
  finAttenteLait: null, finAttenteViande: null, finAttenteOeufs,
})
const poule = (finAttenteOeufs: string | null) => ({
  id: 12, nom: "Roussette", identifiant: "P-12", race: null, sexe: "femelle", statut: "actif",
  dateNaissance: null, dateArrivee: null, provenance: null, prixAchat: null, poidsActuel: null, notes: null,
  statutSanitaire: [], especeAnimale: { id: "poule", nom: "Poule", type: "volaille", couleur: null, filiere: "rente" },
  lot: null, mere: null, pere: null, naissanceEnfant: null, enfants: [], naissancesMere: [], sailliesFemelle: [],
  productionsOeufs: [], soins: [soin(finAttenteOeufs)], abattages: [],
})

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-06-03T09:00:00.000Z") }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const ouvrir = async (finAttenteOeufs: string | null) => {
  vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL) =>
    // Les pesées et autres encarts se lisent à part : aucune ici.
    Response.json({ data: String(url) === "/api/elevage/animaux/12" ? poule(finAttenteOeufs) : [] })))
  render(createElement(AnimalDetailPage))
  await screen.findAllByText(/Roussette/)
}

describe("fiche animal : délai d'attente des œufs", () => {
  it("annonce la date de remise en vente des œufs d'une poule traitée", async () => {
    await ouvrir("2026-06-08T00:00:00.000Z")
    expect(screen.getByText(/Délai d'attente vétérinaire en cours/)).toBeTruthy()
    expect(screen.getByText("09/06/2026")).toBeTruthy()
  })

  it("n'affiche plus rien une fois le délai passé", async () => {
    await ouvrir("2026-06-02T00:00:00.000Z")
    expect(screen.queryByText(/Délai d'attente vétérinaire en cours/)).toBeNull()
  })
})
