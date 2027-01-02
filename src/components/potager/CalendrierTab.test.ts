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
let taches: Record<string, unknown> = tachesVides
let evenements: unknown[] = []
let enPanne = ""
let demandes: Array<{ url: string; corps?: unknown }> = []
let refus: { status: number; error: string } | null = null
let warnings: string[] = []
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})
beforeEach(() => {
  taches = tachesVides; evenements = []
  enPanne = ""; demandes = []; refus = null; warnings = []; toast.mockReset()
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: RequestInit) => {
    demandes.push({ url, corps: options?.body ? JSON.parse(String(options.body)) : undefined })
    if (enPanne && url.startsWith(enPanne)) return Response.json({ error: "Indisponible" }, { status: 500 })
    if (options?.method === "PATCH" && refus) return Response.json({ error: refus.error }, { status: refus.status })
    if (url.startsWith("/api/dashboard")) return Response.json({ stats: chiffres })
    if (url.startsWith("/api/taches")) return Response.json(taches)
    if (url.startsWith("/api/calendrier")) return Response.json({ events: evenements })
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
const versions = { retenir: vi.fn(), adopter: vi.fn(), oublier: vi.fn(), joindre: () => ({ versionLue: 4 }), enFile: async (_id: number, geste: () => Promise<void>) => geste() }
const ouvrir = (type: "semis" | "plantation" | "recolte", fait: boolean, onOpenChange: (ouvert: boolean) => void = () => {}, plus: object = {}) =>
  render(createElement(EventDialog, { event: { ...evenement, type, fait, ...plus }, open: true, onOpenChange, onUpdate: () => {}, versions }))
const noterDeuxKilos = () => {
  fireEvent.change(screen.getByLabelText("Quantité récoltée"), { target: { value: "2" } })
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer la récolte" }))
}

/** Lectures d'une adresse depuis le début du test. */
const lectures = (debut: string) => demandes.filter((d) => d.url.startsWith(debut) && !d.corps).length

it("une tâche cochée dans la semaine relit le mois et les chiffres affichés avec elle (FB-21SQQS)", async () => {
  taches = { ...tachesVides, semis: [{ id: 12, especeId: "poireau", especeNom: "Poireau", varieteId: null, plancheId: "P1", couleur: null, date: new Date().toISOString(), fait: false, retardJours: 0 }] }
  render(createElement(CalendrierTab, { year: annee }))
  await screen.findByText("Poireau")
  fireEvent.click(screen.getByRole("button", { name: /^Fait/ }))
  await waitFor(() => expect(demandes.some((d) => d.url === "/api/cultures/12")).toBe(true))
  await waitFor(() => expect([lectures("/api/calendrier"), lectures("/api/dashboard")]).toEqual([2, 2]))
})

it("un arrosage noté ou annulé ailleurs se relit dans la semaine et dans le mois", async () => {
  render(createElement(CalendrierTab, { year: annee }))
  await screen.findByText("Lun")
  await waitFor(() => expect([lectures("/api/taches"), lectures("/api/calendrier")]).toEqual([1, 1]))
  window.dispatchEvent(new CustomEvent("gleba:irrigation-updated"))
  await waitFor(() => expect([lectures("/api/taches"), lectures("/api/calendrier")]).toEqual([2, 2]))
})

it("une saisie faite dans le mois prévient la semaine et les chiffres", async () => {
  const prevenir = vi.fn()
  evenements = [{ ...evenement, type: "semis", fait: false }]
  render(createElement(CalendarView, { year: annee, onModifie: prevenir }))
  // Le jour, puis sa ligne (bouton d'ordinateur, en tête des deux).
  fireEvent.click((await screen.findAllByRole("button", { name: /semis/ }))[0])
  fireEvent.click(await screen.findByRole("button", { name: /Poireau/ }))
  fireEvent.click(await screen.findByRole("button", { name: "Marquer comme fait" }))
  await waitFor(() => expect(prevenir).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(lectures("/api/calendrier")).toBe(2))
})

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
  await waitFor(() => expect(demandes.find((d) => d.url === "/api/recoltes")?.corps).toMatchObject({ cultureId: 12, quantite: 2.5, date: "2026-01-15" }))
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

/** Réponse de la pesée tenue jusqu'à `repondre`, comme sur une connexion lente. */
const peseeLente = () => {
  let repondre: (r: Response) => void = () => {}
  const suite = vi.mocked(fetch).getMockImplementation()!
  vi.mocked(fetch).mockImplementation(async (url, options) => {
    const reponse = suite(url, options)
    return String(url) === "/api/recoltes" ? new Promise<Response>((fin) => { repondre = fin }) : reponse
  })
  return (r: Response) => repondre(r)
}
const pesees = () => demandes.filter((d) => d.url === "/api/recoltes").map((d) => d.corps)

// Fiche du 2027-01-01 : Entrée pressée deux fois pendant une réponse lente enregistrait 2,375 kg deux fois.
it("Entrée pressée de nouveau pendant l'envoi n'enregistre qu'une pesée, et la fenêtre ne se ferme pas avant la réponse", async () => {
  const repondre = peseeLente(), onOpenChange = vi.fn()
  ouvrir("recolte", false, onOpenChange)
  const champ = screen.getByLabelText("Quantité récoltée")
  fireEvent.change(champ, { target: { value: "2,375" } })
  fireEvent.keyDown(champ, { key: "Enter" })
  fireEvent.keyDown(champ, { key: "Enter" })
  fireEvent.keyDown(champ, { key: "Escape" })
  await waitFor(() => expect(pesees()).toHaveLength(1))
  fireEvent.keyDown(champ, { key: "Enter" })
  expect(onOpenChange).not.toHaveBeenCalled()
  repondre(Response.json({ id: 1, unite: "kg" }, { status: 201 }))
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  expect(pesees()).toMatchObject([{ quantite: 2.375, uniteAttendue: "kg" }])
  // La pesée a fait avancer la culture : la prochaine étape attend la relecture du mois.
  expect(versions.oublier).toHaveBeenCalledWith(12)
})

// Fiche du 2027-01-01 : neuf tiges affichées devenaient neuf bottes en stock.
it("l'unité affichée part avec la pesée ; changée ailleurs, elle se montre et la quantité reste à confirmer", async () => {
  const onOpenChange = vi.fn(), suite = vi.mocked(fetch).getMockImplementation()!
  let unite = "botte"
  vi.mocked(fetch).mockImplementation(async (url, options) => {
    const reponse = await suite(url, options)
    return String(url) === "/api/recoltes" && JSON.parse(String(options!.body)).uniteAttendue !== unite
      ? Response.json({ error: "Cette culture se récolte en botte.", unite }, { status: 400 }) : reponse
  })
  ouvrir("recolte", false, onOpenChange, { unite: "tige" })
  const champ = screen.getByLabelText("Quantité récoltée") as HTMLInputElement
  expect(screen.getByText("tiges")).toBeTruthy()
  fireEvent.change(champ, { target: { value: "9" } })
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer la récolte" }))
  expect(await screen.findByText("bottes")).toBeTruthy()
  expect(champ.value).toBe("9")
  expect(onOpenChange).not.toHaveBeenCalled()
  fireEvent.change(champ, { target: { value: "2" } })
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer la récolte" }))
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  expect(pesees()).toMatchObject([{ quantite: 9, uniteAttendue: "tige" }, { quantite: 2, uniteAttendue: "botte" }])
  unite = "kg"
})

it("une étape se coche avec la version de la culture affichée ; remplacée ailleurs, la fenêtre se ferme et le dit", async () => {
  const onOpenChange = vi.fn()
  ouvrir("semis", false, onOpenChange)
  fireEvent.click(screen.getByRole("button", { name: "Marquer comme fait" }))
  await waitFor(() => expect(demandes.at(-1)).toMatchObject({ url: "/api/cultures/12", corps: { semisFait: true, versionLue: 4 } }))
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  cleanup(); onOpenChange.mockClear()
  vi.mocked(fetch).mockImplementation(async () => Response.json({ error: "Modifiée", code: "MODIFIE_AILLEURS" }, { status: 409 }))
  ouvrir("semis", false, onOpenChange)
  fireEvent.click(screen.getByRole("button", { name: "Marquer comme fait" }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining("remplacée sur un autre poste") })))
  expect(onOpenChange).toHaveBeenCalledWith(false)
})

// Fiche du 2027-01-01 : la plantation du 31 décembre, corrigée au bureau, redevenait à faire depuis la fenêtre qui montrait le 1er janvier.
it("une plantation faite ne s'annule qu'avec la version affichée : corrigée ailleurs, le mois se relit", async () => {
  const onUpdate = vi.fn(), onOpenChange = vi.fn()
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    demandes.push({ url: String(url), corps: JSON.parse(String(init?.body)) })
    return Response.json({ error: "Modifiée", code: "MODIFIE_AILLEURS" }, { status: 409 })
  })
  render(createElement(EventDialog, { event: { ...evenement, type: "plantation", fait: true }, open: true, onOpenChange, onUpdate, versions }))
  fireEvent.click(screen.getByRole("button", { name: "Marquer comme non faite" }))
  await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1))
  expect(demandes.at(-1)).toEqual({ url: "/api/cultures/12", corps: { plantationFaite: false, versionLue: 4 } })
  expect(onOpenChange).toHaveBeenCalledWith(false)
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining("remplacée sur un autre poste") }))
})

// Contre-relecture du 2027-01-01 : le mois relu retenait la version des navets, et le semis de radis resté dans la semaine les validait.
it("le mois relu ne rajeunit pas une ligne restée dans la semaine", async () => {
  taches = { ...tachesVides, semis: [{ id: 12, especeId: "radis", especeNom: "Radis", varieteId: null, plancheId: "P1", couleur: null, date: new Date().toISOString(), fait: false, retardJours: 0, version: 4 }] }
  render(createElement(CalendrierTab, { year: annee }))
  await screen.findByText("Radis")
  await waitFor(() => expect(lectures("/api/calendrier")).toBe(1))
  // Remplacés par des navets au bureau ; ici, seul le mois se relit.
  const moisSuivant = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 10, 12).toISOString()
  evenements = [{ ...evenement, especeId: "navet", especeNom: "Navet", type: "semis", fait: false, date: moisSuivant, version: 6 }]
  fireEvent.click(screen.getByRole("button", { name: /mois suivant/i }))
  await waitFor(() => expect(lectures("/api/calendrier")).toBe(2))
  await screen.findAllByRole("button", { name: /semis/ })
  fireEvent.click(screen.getByRole("button", { name: /^Fait/ }))
  await waitFor(() => expect(demandes.find((d) => d.url === "/api/cultures/12")?.corps).toEqual({ semisFait: true, versionLue: 4 }))
})

// Contre-relectures du 2027-01-01 : réponse perdue, la liste reste lisible sans réseau, et le second essai dit encore la ligne affichée.
it("réponse perdue sur une étape : la semaine reste affichée ; recommencée, l'étape déjà écrite est refusée et la liste se relit", async () => {
  const semis = { id: 12, especeId: "radis", especeNom: "Radis", varieteId: null, plancheId: "P1", couleur: null, date: new Date().toISOString(), fait: false, retardJours: 0, version: 4 }
  taches = { ...tachesVides, semis: [semis] }
  render(createElement(CalendrierTab, { year: annee }))
  await screen.findByText("Radis")
  await waitFor(() => expect([lectures("/api/taches"), lectures("/api/calendrier")]).toEqual([1, 1]))
  const suite = vi.mocked(fetch).getMockImplementation()!
  vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"))
  fireEvent.click(screen.getByRole("button", { name: /^Fait/ }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Réponse perdue", description: expect.stringContaining("peut-être déjà enregistré") })))
  expect(screen.getByText("Radis")).toBeTruthy()
  // Le réseau revient ; la première demande avait été écrite.
  taches = { ...tachesVides, semis: [{ ...semis, fait: true, version: 5 }] }
  vi.mocked(fetch).mockImplementation(async (url, options) => {
    if (options?.method !== "PATCH") return suite(url, options)
    demandes.push({ url: String(url), corps: JSON.parse(String(options.body)) })
    return Response.json({ error: "Modifiée", code: "MODIFIE_AILLEURS" }, { status: 409 })
  })
  fireEvent.click(screen.getByRole("button", { name: /^Fait/ }))
  await waitFor(() => expect(demandes.find((d) => d.url === "/api/cultures/12")?.corps).toEqual({ semisFait: true, versionLue: 4 }))
  await waitFor(() => expect(toast).toHaveBeenLastCalledWith(expect.objectContaining({ description: expect.stringContaining("Si votre geste précédent était resté sans réponse") })))
  expect(await screen.findByRole("button", { name: /^Annuler/ })).toBeTruthy()
})

it("réponse perdue dans la fenêtre du mois : elle reste ouverte pour recommencer, et la version n'est pas oubliée", async () => {
  const onUpdate = vi.fn(), onOpenChange = vi.fn()
  versions.oublier.mockClear()
  vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"))
  render(createElement(EventDialog, { event: { ...evenement, type: "semis", fait: false }, open: true, onOpenChange, onUpdate, versions }))
  fireEvent.click(screen.getByRole("button", { name: "Marquer comme fait" }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Réponse perdue" })))
  expect([onUpdate, onOpenChange, versions.oublier].map((f) => f.mock.calls.length)).toEqual([0, 0, 0])
})

// Contre-relecture du 2027-01-01 : le second déplacement partait avec la version d'avant le premier.
it("deux étapes d'une culture glissées sans attendre : la seconde part avec la version que la première a rendue", async () => {
  const jour = (n: number) => `${annee}-${String(new Date().getMonth() + 1).padStart(2, "0")}-${String(n).padStart(2, "0")}T12:00:00.000Z`
  evenements = [{ ...evenement, type: "semis", fait: false, date: jour(10), version: 4 }, { ...evenement, type: "plantation", fait: false, date: jour(12), version: 4 }]
  const suite = vi.mocked(fetch).getMockImplementation()!, repondre: Array<() => void> = []
  let version = 4
  vi.mocked(fetch).mockImplementation(async (url, options) => {
    if (options?.method !== "PATCH") return suite(url, options)
    demandes.push({ url: String(url), corps: JSON.parse(String(options.body)) })
    await new Promise<void>((fin) => repondre.push(fin))
    return Response.json({ id: 12, version: ++version })
  })
  const { container } = render(createElement(CalendarView, { year: annee }))
  const dataTransfer = { effectAllowed: "", dropEffect: "" }
  // Le jour s'ouvre, sa ligne se saisit, puis se dépose sur une autre case de la grille.
  const glisser = async (jourDepart: RegExp, cible: number) => {
    fireEvent.click((await screen.findAllByRole("button", { name: jourDepart }))[0])
    const ligne = await waitFor(() => { const l = document.querySelector('[draggable="true"]'); expect(l).toBeTruthy(); return l! })
    fireEvent.dragStart(ligne, { dataTransfer })
    // Cases du mois affiché ; celles des mois voisins sont estompées.
    const cases = [...container.querySelectorAll('[class*="min-h-[60px]"]:not([class*="opacity-40"])')]
    fireEvent.drop(cases.find((c) => c.firstElementChild?.textContent === String(cible))!, { dataTransfer })
  }
  await glisser(/^10 .*semis/, 14)
  await glisser(/^12 .*plantation/, 16)
  const envois = () => demandes.filter((d) => (d.corps as { versionLue?: number } | undefined)?.versionLue !== undefined).map((d) => d.corps)
  await waitFor(() => expect(repondre).toHaveLength(1))
  repondre[0]()
  await waitFor(() => expect(repondre).toHaveLength(2))
  repondre[1]()
  expect(envois()).toMatchObject([{ dateSemis: expect.stringContaining("-14"), versionLue: 4 }, { datePlantation: expect.stringContaining("-16"), versionLue: 5 }])
})
