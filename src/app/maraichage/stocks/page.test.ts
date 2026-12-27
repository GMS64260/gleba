// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import StocksPage from "./page"

const m = vi.hoisted(() => ({ onglet: "recoltes", toast: vi.fn() }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(`tab=${m.onglet}`), usePathname: () => "/maraichage/stocks" }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "authenticated" }) }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null, PageToolbar: () => null }))
vi.mock("@/components/stocks/ConsommationsTab", () => ({
  ConsommationsTab: ({ onStockModifie }: { onStockModifie?: () => void }) => createElement("button", { onClick: onStockModifie }, "Sortie fictive"),
}))

const recolte = (id: string, inventaire: number | null, plus: object = {}) => ({
  id, nom: id, inventaire, dateInventaire: null, uniteStock: "kg", couleur: null, autresUnites: {}, totalRecolte: 0, ...plus,
})
let recoltes: object[]
const fetchMock = vi.fn(async () => Response.json({ graines: [], plants: [], fertilisants: [], recoltes }))

beforeEach(() => {
  m.onglet = "recoltes"
  recoltes = [recolte("Carotte", 12.5), recolte("Statice", 0), recolte("Panais", null), recolte("Dahlia", 0, { autresUnites: { tige: 8 } })]
  fetchMock.mockClear()
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const tuile = () => screen.getByText(/espèces en stock/).parentElement!.textContent

describe("Stocks du maraîchage", () => {
  it("la tuile Récoltes ne compte que ce qui est vraiment en stock (FB-7Y03R1)", async () => {
    render(createElement(StocksPage))
    await waitFor(() => expect(tuile()).toBe("2espèces en stock sur 4 listées"))
  })

  it("une sortie relit l'inventaire de l'onglet Récoltes (FB-Q00ECF)", async () => {
    m.onglet = "consommations"
    render(createElement(StocksPage))
    fireEvent.click(await screen.findByText("Sortie fictive"))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  })

  it("une recherche sans résultat ne dit pas le stock vide", async () => {
    render(createElement(StocksPage))
    await screen.findByText("Carotte")
    fireEvent.change(screen.getByPlaceholderText(/Rechercher/), { target: { value: "zzz" } })
    expect(await screen.findByText("Aucune ligne ne correspond à cette recherche")).toBeTruthy()
    expect(screen.queryByText("Aucune récolte en stock")).toBeNull()
  })
})
