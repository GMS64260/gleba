// @vitest-environment jsdom
/** Calendrier du potager : une panne se dit (ni « 0 », ni mois vide), et la fenêtre d'un événement dit ce qu'elle fait. */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import { CalendrierTab } from "./CalendrierTab"
import { CalendarView } from "@/components/dashboard/CalendarView"
import { EventDialog } from "@/components/dashboard/EventDialog"
import { jourLocalISO } from "@/lib/jour-civil"

const toast = vi.hoisted(() => vi.fn())
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => "/maraichage", useSearchParams: () => new URLSearchParams() }))
vi.mock("@/components/meteo", () => ({ IrrigationAdvisor: () => null }))
vi.mock("@/components/dashboard/ItpCalendarView", () => ({ ItpCalendarView: () => null }))

const annee = new Date().getFullYear()
const tachesVides = { semis: [], plantations: [], recoltes: [], irrigation: [], stats: { enRetard: 0 } }
const chiffres = { culturesActives: 7, culturesTotal: 7, planches: 3, surfaceTotale: 42, recoltesAnnee: 0, recoltesAnneePrecedente: 0 }
let enPanne = ""
let demandes: Array<{ url: string; corps?: unknown }> = []
let refus: { status: number; error: string } | null = null
let warnings: string[] = []
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})
beforeEach(() => {
  enPanne = ""; demandes = []; refus = null; warnings = []; toast.mockReset()
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: RequestInit) => {
    demandes.push({ url, corps: options?.body ? JSON.parse(String(options.body)) : undefined })
    if (enPanne && url.startsWith(enPanne)) return Response.json({ error: "Indisponible" }, { status: 500 })
    if (options?.method === "PATCH" && refus) return Response.json({ error: refus.error }, { status: refus.status })
    if (url.startsWith("/api/dashboard")) return Response.json({ stats: chiffres })
    if (url.startsWith("/api/taches")) return Response.json(tachesVides)
    if (url.startsWith("/api/calendrier")) return Response.json({ events: [] })
    return Response.json({ id: 1, unite: "kg", ...(url === "/api/recoltes" ? { warnings } : {}) })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it.each([
  ["les tâches de la semaine", "/api/taches", /Les tâches de cette semaine n’ont pas pu être chargées/, "Aucun semis cette semaine"],
  ["les chiffres du potager", "/api/dashboard", /Les chiffres du potager en \d{4} n’ont pas pu être chargés/, "7"],
  ["le calendrier du mois", "/api/calendrier", /Le calendrier de .+ n’a pas pu être chargé/, "Lun"],
])("%s : la panne s'affiche, puis « Réessayer » recharge", async (_nom, url, message, attendu) => {
  enPanne = url
  render(createElement(CalendrierTab, { year: annee }))
  expect((await screen.findByRole("alert")).textContent).toMatch(message)
  // Aucun chiffre inventé pendant la panne.
  if (url !== "/api/calendrier") expect(screen.getAllByText("—").length).toBeGreaterThan(0)
  enPanne = ""
  fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))
  expect(await screen.findByText(attendu)).toBeTruthy()
  expect(screen.queryByRole("alert")).toBeNull()
})

it("le mois affiché lit aussi les jours voisins de sa grille", async () => {
  render(createElement(CalendarView, { year: annee }))
  await screen.findByText("Lun")
  const bornes = new URL(`http://x${demandes[0].url}`).searchParams
  const debut = new Date(bornes.get("start")!), fin = new Date(bornes.get("end")!)
  expect(debut.getDay()).toBe(1) // lundi
  expect(fin.getDay()).toBe(0) // dimanche
})

const evenement = { id: 12, especeId: "poireau", especeNom: "Poireau", varieteId: null, plancheName: "P1", ilot: null, couleur: null, date: new Date().toISOString() }
const ouvrir = (type: "semis" | "plantation" | "recolte", fait: boolean, onOpenChange: (ouvert: boolean) => void = () => {}) =>
  render(createElement(EventDialog, { event: { ...evenement, type, fait }, open: true, onOpenChange, onUpdate: () => {} }))
const noterDeuxKilos = () => {
  fireEvent.change(screen.getByLabelText("Quantité récoltée"), { target: { value: "2" } })
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer la récolte" }))
}

it("un semis fait se décoche par un bouton qui le dit, pas par « Annuler »", async () => {
  ouvrir("semis", true)
  expect(screen.queryByRole("button", { name: "Annuler" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Marquer comme non fait" }))
  await waitFor(() => expect(demandes.at(-1)).toMatchObject({ url: "/api/cultures/12", corps: { semisFait: false } }))
})

it("un refus du serveur dit pourquoi", async () => {
  refus = { status: 400, error: "La plantation précède le semis." }
  ouvrir("plantation", false)
  fireEvent.click(screen.getByRole("button", { name: "Marquer comme faite" }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: "La plantation précède le semis." })))
})

it("une récolte notée au calendrier porte le jour choisi, aujourd'hui par défaut", async () => {
  ouvrir("recolte", false)
  const jour = screen.getByLabelText("Jour de la récolte") as HTMLInputElement
  expect(jour.value).toBe(jourLocalISO(new Date()))
  fireEvent.change(screen.getByLabelText("Quantité récoltée"), { target: { value: "2,5" } })
  fireEvent.change(jour, { target: { value: "2026-01-15" } })
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer la récolte" }))
  await waitFor(() => expect(demandes.find((d) => d.url === "/api/recoltes")?.corps).toMatchObject({ cultureId: 12, quantite: 2.5, date: "2026-01-15T00:00:00.000Z" }))
})

it("une récolte enregistrée ferme la fenêtre même si la culture n'a pas pu être marquée", async () => {
  refus = { status: 500, error: "Erreur serveur" }
  const onOpenChange = vi.fn()
  ouvrir("recolte", false, onOpenChange)
  noterDeuxKilos()
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  expect(toast.mock.lastCall?.[0].description).toContain("Ne la saisissez pas une seconde fois")
})

it("le délai avant récolte reste à l'écran après la confirmation", async () => {
  warnings = ["Bouillie bordelaise : récolte possible à partir du 28/12."]
  ouvrir("recolte", false)
  noterDeuxKilos()
  await waitFor(() => expect(toast.mock.lastCall?.[0]).toMatchObject({ title: "Délai avant récolte", description: warnings[0] }))
})
