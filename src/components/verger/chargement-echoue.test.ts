// @vitest-environment jsdom
/** Verger : une lecture en échec se dit ; elle ne se lit pas « rien à faire », « aucun traitement » ou « aucun lot ». */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import { CalendrierTab } from "./CalendrierTab"
import { PlantationsTab } from "./PlantationsTab"
import { TransformationDialog } from "./ProduitsTransformes"
import { SanteTab } from "./SanteTab"

const stables = vi.hoisted(() => ({ toast: vi.fn(), push: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: stables.push }), usePathname: () => "/verger", useSearchParams: () => new URLSearchParams() }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))
vi.mock("./VergerCalendarView", () => ({ VergerCalendarView: () => null }))
vi.mock("@/components/phyto/CuivreCounterCard", () => ({ CuivreCounterCard: () => null }))
vi.mock("./TreeCareGantt", () => ({ TreeCareGantt: () => null }))

let enPanne = ""
const chiffres = { stats: { arbresTotal: 1, arbresLianes: 0, productionBoisAnnee: 0, productionBoisKg: 0, venteBoisAnnee: 0 }, charts: {}, activity: { prochainesOperations: [], arbresAttention: [] }, meta: {} }
const famille = { total: 0, aCompleter: 0 }
const registreVide = { lignes: [], page: 1, pages: 1, nombre: 0, stats: { total: 0, aCompleter: 0, futurs: 0, familles: { chimique: famille, biologique: famille, mecanique: famille, autre: famille } } }
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})
beforeEach(() => {
  enPanne = ""
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (enPanne && url.startsWith(enPanne)) return Response.json({ error: "Indisponible" }, { status: 500 })
    if (url.includes("/arbres/stats")) return Response.json(chiffres)
    if (url.startsWith("/api/verger/registre-phyto")) return Response.json(registreVide)
    return Response.json(/interventions|parcelles|phyto/.test(url) ? { data: [] } : [])
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const ongletPhyto = async () => {
  render(createElement(SanteTab))
  const onglet = screen.getByRole("tab", { name: /phyto/i })
  fireEvent.mouseDown(onglet); fireEvent.click(onglet)
}

it.each([
  ["les tâches du jour", "/api/arbres/operations", async () => { render(createElement(CalendrierTab, { year: 2026 })) }, /Rien à faire aujourd/],
  ["les campagnes de plantation", "/api/arbres/campagnes", async () => { render(createElement(PlantationsTab)) }, /Aucune campagne de plantation/],
  ["les observations de santé", "/api/arbres/observations", async () => { render(createElement(SanteTab)) }, /Aucune observation/],
  ["le registre phyto du verger", "/api/verger/registre-phyto", ongletPhyto, /Aucun traitement enregistré/],
])("%s : l'échec s'affiche, puis « Réessayer » recharge", async (_nom, url, ouvrir, vide) => {
  enPanne = url
  await ouvrir()
  expect((await screen.findByRole("alert")).textContent).toContain("n’ont pas pu être chargé")
  expect(screen.queryByText(vide)).toBeNull()
  enPanne = ""
  fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))
  expect(await screen.findByText(vide)).toBeTruthy()
  expect(screen.queryByRole("alert")).toBeNull()
})

it("les lots à transformer : l'échec ne se lit pas « aucun lot »", async () => {
  enPanne = "/api/arbres/recoltes"
  render(createElement(TransformationDialog, { open: true, onOpenChange: () => {} }))
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("n’ont pas pu être chargé"))
  expect(screen.queryByText("Aucun lot de fruits en stock.")).toBeNull()
})

it("un bois mesuré au poids se lit en kilos sur le tableau de bord", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.includes("/stats") ? { ...chiffres, stats: { ...chiffres.stats, productionBoisKg: 350 } } : [])))
  render(createElement(CalendrierTab, { year: 2026 }))
  expect(await screen.findByText("350 kg")).toBeTruthy()
  expect(screen.queryByText("0 m³")).toBeNull()
})
