// @vitest-environment jsdom
/** Calendrier du verger : un lot par échéance, une saison soldée à la fois, une grille qui met les listes à jour. */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import { CalendrierTab } from "./CalendrierTab"
import { OperationsTab } from "./OperationsTab"
import { todayLocalISO } from "@/lib/format-utils"

const stables = vi.hoisted(() => ({ toast: vi.fn(), confirmer: vi.fn(async () => true), grille: null as null | (() => void) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: stables.confirmer }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/verger", useSearchParams: () => new URLSearchParams() }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))
vi.mock("./VergerCalendarView", () => ({ VergerCalendarView: ({ onToggleFait }: { onToggleFait: () => void }) => { stables.grille = onToggleFait; return null } }))
vi.mock("./TreeCareGantt", () => ({ TreeCareGantt: () => null }))

const jour = (decalage: number) => { const d = new Date(); d.setDate(d.getDate() + decalage); d.setHours(12, 0, 0, 0); return d.toISOString() }
const arbre = { id: 9, nom: "Pommier fictif", type: "fruitier", espece: "Pommier", parcelleGeo: { nom: "Verger nord" } }
const operation = (id: number, plus: object) => ({
  id, arbreId: 9, arbre, type: "greffe", description: "Contrôle de reprise", date: jour(0), datePrevue: jour(7), fenetreDebut: null, dateLimite: null,
  abandonneeLe: null, fait: false, cout: null, produit: null, quantite: null, unite: null, notes: null, ...plus,
})
const fenetre = (id: number, annee: number) => operation(id, {
  type: "taille", description: "Taille en vert", datePrevue: `${annee}-06-10T10:00:00.000Z`, fenetreDebut: `${annee}-06-01T10:00:00.000Z`, dateLimite: `${annee}-06-30T10:00:00.000Z`,
})
const stats = { arbresTotal: 21, arbresFruitiers: 1, arbresEnLot: 20, nbLots: 1, surfaceVergerHa: 0.004, arbresLianes: 0, productionBoisAnnee: 0, productionBoisKg: 0, venteBoisAnnee: 0 }

let operations: object[] = []
const envois: { ids: number[]; action: string; jour?: string }[] = []
const rang = (id: number, nom: string) => ({ arbreId: null, arbre: null, lotArbresId: id, effectifConcerne: null, lotArbres: { id, nom, espece: "Pommier", variete: null, effectif: 20, parcelleGeo: { nom: "Verger nord" } } })
const traitement = (id: number, plus: object) => operation(id, { type: "traitement", description: "Tavelure", produit: "Produit fictif", datePrevue: jour(0), ...plus })
beforeAll(() => { globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver })
beforeEach(() => {
  envois.length = 0
  stables.confirmer.mockClear().mockResolvedValue(true)
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/operations/bulk")) {
      const corps = JSON.parse(String(init!.body)); envois.push(corps)
      // Comme le serveur : ce qui est validé ou soldé ne revient pas à la relecture.
      operations = operations.filter((o) => !corps.ids.includes((o as { id: number }).id))
      return Response.json({ count: corps.ids.length })
    }
    if (url.includes("/arbres/stats")) return Response.json({ stats, charts: {}, activity: { prochainesOperations: [], arbresAttention: [] }, meta: {} })
    if (url.startsWith("/api/arbres/operations")) return Response.json(operations)
    return Response.json([])
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("deux contrôles de reprise sur un arbre se valident séparément", async () => {
  operations = [operation(1, {}), operation(2, { datePrevue: jour(28) })]
  render(createElement(CalendrierTab, { year: 2026 }))
  const boutons = await screen.findAllByRole("button", { name: /^Fait$/ })
  expect(boutons).toHaveLength(2)
  expect(screen.queryByRole("button", { name: /Fait sur les 2/ })).toBeNull()
  expect(document.body.textContent).toContain("Verger nord")
  fireEvent.click(boutons[0])
  await waitFor(() => expect(envois).toEqual([{ ids: [1], action: "fait", jour: todayLocalISO() }]))
})

it("solder une saison laisse les autres, après confirmation", async () => {
  const an = new Date().getFullYear() - 1
  operations = [fenetre(1, an - 1), fenetre(2, an), fenetre(3, an)]
  render(createElement(CalendrierTab, { year: an }))
  const bouton = await screen.findByRole("button", { name: `Solder ${an} (2)` })
  expect(screen.getByRole("button", { name: `Solder ${an - 1} (1)` })).toBeTruthy()

  stables.confirmer.mockResolvedValueOnce(false)
  fireEvent.click(bouton)
  await waitFor(() => expect(stables.confirmer).toHaveBeenCalledTimes(1))
  expect(String((stables.confirmer.mock.calls as unknown[][])[0][0])).toContain(`2 interventions seront closes sans être notées comme faites : Taille en vert (juin ${an}`)
  await waitFor(() => expect((bouton as HTMLButtonElement).disabled).toBe(false))
  expect(envois).toEqual([])

  fireEvent.click(bouton)
  await waitFor(() => expect(envois).toEqual([{ ids: [2, 3], action: "solder", jour: todayLocalISO() }]))
  await waitFor(() => expect(screen.queryByRole("button", { name: `Solder ${an} (2)` })).toBeNull())
  expect(screen.getByRole("button", { name: `Solder ${an - 1} (1)` })).toBeTruthy()
})

it("une tâche cochée dans la grille quitte la liste, décochée elle y revient", async () => {
  operations = [operation(1, { datePrevue: jour(0) })]
  render(createElement(CalendrierTab, { year: 2026 }))
  await screen.findByText("À faire maintenant (1)")
  operations = []
  stables.grille!()
  await screen.findByText("À faire maintenant (0)")
  operations = [operation(1, { datePrevue: jour(0) })]
  stables.grille!()
  await screen.findByText("À faire maintenant (1)")
})

it("les arbres en lot comptent dans le total, et 40 m² ne font pas 0 ha", async () => {
  operations = []
  render(createElement(CalendrierTab, { year: 2026 }))
  expect(await screen.findByText("dont 20 en lot (1 lot)")).toBeTruthy()
  expect(screen.getByText("21")).toBeTruthy()
  expect(await screen.findByText("0,004 ha")).toBeTruthy()
})

it("une opération soldée quitte « À faire » et le coût prévu, pas l'historique", async () => {
  operations = [operation(1, { cout: 15, abandonneeLe: jour(-3), datePrevue: jour(-30) })]
  render(createElement(OperationsTab, { annee: new Date().getFullYear() }))
  expect(await screen.findByText("Soldée")).toBeTruthy()
  expect(screen.getByTestId("cout-operations-annee").textContent).toMatch(/^0,00/)
  const onglet = screen.getByRole("tab", { name: "À faire" })
  fireEvent.mouseDown(onglet); fireEvent.click(onglet)
  await waitFor(() => expect(screen.queryByText("Soldée")).toBeNull())
})

it("une lecture partie avant la validation ne ramène pas l'opération validée, et rien d'autre ne se perd", async () => {
  operations = [operation(1, {}), operation(2, { datePrevue: jour(28) })]
  render(createElement(CalendrierTab, { year: 2026 }))
  const boutons = await screen.findAllByRole("button", { name: /^Fait$/ })
  const reponses: ((lignes: object[]) => void)[] = []
  const reseau = globalThis.fetch
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => url.startsWith("/api/arbres/operations?")
    ? new Promise<Response>((ok) => { reponses.push((lignes) => ok(Response.json(lignes))) }) : reseau(url, init)))
  // L'opération 3 vient d'être décochée dans la grille : la relecture demandée part avant la validation de la 1.
  const [un, deux, trois] = [operations[0], operations[1], operation(3, { datePrevue: jour(14) })]
  stables.grille!()
  fireEvent.click(boutons[0])
  await waitFor(() => expect(reponses).toHaveLength(2))
  await waitFor(() => expect(screen.getAllByRole("button", { name: /^Fait$/ })).toHaveLength(1))
  reponses[1]([deux, trois])
  await waitFor(() => expect(screen.getAllByRole("button", { name: /^Fait$/ })).toHaveLength(2))
  reponses[0]([un, deux, trois])
  await new Promise((r) => setTimeout(r, 50))
  expect(screen.getAllByRole("button", { name: /^Fait$/ })).toHaveLength(2)
})

it("un traitement de lot d'arbres ouvre le registre au lieu de se cocher incomplet", async () => {
  operations = [traitement(1, rang(3, "Rang B"))]
  render(createElement(CalendrierTab, { year: 2026 }))
  fireEvent.click(await screen.findByRole("button", { name: /^Fait$/ }))
  expect(await screen.findByText("Traitement fait sur « Rang B »")).toBeTruthy()
  expect(envois).toEqual([])
  fireEvent.click(screen.getByRole("button", { name: "Remplir le registre" }))
  await waitFor(() => expect(new URLSearchParams(window.location.search).get("noter")).toBe("lot-3"))
  expect(envois).toEqual([])
  window.history.replaceState(null, "", "/verger")
})

it("groupé avec des arbres : les arbres se cochent, le lot reste à noter et on le dit", async () => {
  operations = [traitement(1, {}), traitement(2, rang(3, "Rang B"))]
  render(createElement(CalendrierTab, { year: 2026 }))
  fireEvent.click(await screen.findByRole("button", { name: /^Fait \(2|^Fait sur les/ }))
  await waitFor(() => expect(envois).toEqual([{ ids: [1], action: "fait", jour: todayLocalISO() }]))
  await waitFor(() => expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining("1 lot d’arbres se note à part") })))
})
