// @vitest-environment jsdom
/** Fiches du 2026-12-27 : travaux et récoltes sur un lot d'arbres, et greffe prévue distinguée d'une greffe faite. */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { LienCible } from "./ChoixCible"
import { OperationsTab } from "./OperationsTab"
import { ProductionsTab } from "./ProductionsTab"
import { requeteNoterSurLot } from "@/lib/verger/noter-sur-lot"

const m = vi.hoisted(() => ({ toast: vi.fn(), confirmer: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: m.confirmer }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/verger", useSearchParams: () => new URLSearchParams() }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))

const arbre = { id: 3, nom: "Vieux pommier", type: "fruitier", espece: "Pommier", variete: null, parcelleGeo: { id: "p-sud", nom: "Verger sud" } }
const lot = { id: 3, nom: "Rang B", espece: "Pommier", variete: "Golden", effectif: 20, parcelleGeoId: "p-nord", parcelleGeo: { id: "p-nord", nom: "Verger nord" }, datePlantation: "2015-11-20T00:00:00.000Z", periodeRecolteVariete: null }
const ligneLot = { arbreId: null, arbre: null, lotArbresId: 3, lotArbres: lot, effectifConcerne: 20 }
const operationLot = { id: 8, ...ligneLot, date: "2026-02-12T00:00:00.000Z", type: "taille", description: null, produit: null, quantite: null, unite: null, cout: null, datePrevue: null, fenetreDebut: null, dateLimite: null, abandonneeLe: null, fait: true, notes: null }
const recolteLot = { id: 51, ...ligneLot, date: "2026-09-20T00:00:00.000Z", quantite: 85, qualite: null, prixKg: 2, statut: "en_stock", dateVente: null, prixTotal: null, clientId: null, clientNom: null, factureId: null, datePeremption: null, notes: null, parcelleId: "p-nord", numLot: "LOT-1" }

/** Greffe prévue dans un mois, 60 € : servie seulement par les essais de la case « Fait ». */
let operations: object[] = []
const envois: { url: string; methode: string; corps: Record<string, unknown> }[] = []
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})
beforeEach(() => {
  // Les échéances passées et à J+30 doivent appartenir au même exercice que la liste.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 9, 15, 12) })
  envois.length = 0
  operations = [operationLot]
  window.localStorage.clear()
  m.toast.mockClear()
  m.confirmer.mockReset().mockResolvedValue(true)
  window.history.replaceState(null, "", "/verger")
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method) { envois.push({ url, methode: init.method, corps: JSON.parse(String(init.body)) }); return Response.json({ id: 99 }, { status: 201 }) }
    if (url === "/api/arbres/lots") return Response.json([lot])
    if (url === "/api/arbres") return Response.json([arbre])
    if (url === "/api/arbres/operations?annee=2026") return Response.json(operations)
    if (url === "/api/arbres/recoltes") return Response.json([recolteLot])
    if (url === "/api/carte") return Response.json([{ id: "p-nord", nom: "Verger nord" }, { id: "p-sud", nom: "Verger sud" }])
    return Response.json({ data: [] })
  }))
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

const saisir = (champ: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(champ), { target: { value } })
const envoyer = () => fireEvent.submit(document.querySelector("[role=dialog] form")!)
const dansUnMois = () => { const d = new Date(); d.setDate(d.getDate() + 30); return d.toLocaleDateString("sv-SE") }
const aujourdhui = () => new Date().toLocaleDateString("sv-SE")

const ouvrirOperation = async () => {
  render(createElement(OperationsTab, { annee: 2026 }))
  await screen.findByText("Rang B (20 arbres)")
  fireEvent.click(screen.getByRole("button", { name: /Ajouter/ }))
  await screen.findByRole("dialog")
}

describe("greffe prévue ou greffe faite", () => {
  it("le choix précède les dates : planifiée avec la seule échéance, elle part à faire", async () => {
    await ouvrirOperation()
    saisir("Arbre ou lot *", "3")
    saisir("Type *", "greffe")
    const planifier = screen.getByRole("radio", { name: "Planifier" })
    expect(planifier.compareDocumentPosition(screen.getByLabelText("Date de réalisation *")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(planifier)
    expect(screen.queryByLabelText(/Date de réalisation/)).toBeNull()
    expect(screen.queryByLabelText(/Temps de travail/)).toBeNull()
    expect(screen.getByLabelText("Coût prévu (€)")).toBeTruthy()
    saisir("Date prévue *", dansUnMois())
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0].corps).toMatchObject({ arbreId: 3, type: "greffe", fait: false, date: dansUnMois(), datePrevue: dansUnMois() })
    expect(envois[0].corps).not.toHaveProperty("lotArbresId")
    expect(m.confirmer).not.toHaveBeenCalled()
  })

  it("déjà réalisée avec une échéance à venir : question posée, et rien ne part si l'on revient au formulaire", async () => {
    await ouvrirOperation()
    saisir("Arbre ou lot *", "3")
    saisir("Type *", "greffe")
    saisir("Date prévue au départ", dansUnMois())
    expect(screen.getByText(/Détails facultatifs/).textContent).toContain("date prévue")
    m.confirmer.mockResolvedValueOnce(false)
    envoyer()
    await waitFor(() => expect(m.confirmer).toHaveBeenCalledTimes(1))
    expect(m.confirmer.mock.calls[0][1].title).toMatch(/avant la date prévue/)
    await waitFor(() => expect((screen.getByRole("button", { name: /Enregistrer/ }) as HTMLButtonElement).disabled).toBe(false))
    expect(envois).toHaveLength(0)
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0].corps).toMatchObject({ fait: true, date: aujourdhui(), datePrevue: dansUnMois() })
  })

  it("le conseil de saison lit l'échéance quand on planifie", async () => {
    await ouvrirOperation()
    saisir("Arbre ou lot *", "lot-3")
    fireEvent.click(screen.getByRole("radio", { name: "Planifier" }))
    const dialogue = within(screen.getByRole("dialog"))
    saisir("Type *", "greffe")
    saisir("Date prévue *", "2027-12-10")
    expect(dialogue.getByText(/La greffe du pommier est habituellement recommandée/)).toBeTruthy()
    saisir("Date prévue *", "2027-03-10")
    expect(dialogue.queryByText(/habituellement recommandée/)).toBeNull()
  })
})

describe("la case « Fait » d'une opération prévue plus tard", () => {
  const prevue = (plus: object = {}) => ({ ...operationLot, id: 9, type: "greffe", fait: false, cout: 60, date: dansUnMois(), datePrevue: dansUnMois(), ...plus })
  const cocher = async () => fireEvent.click(await screen.findByRole("button", { name: /^Fait :/ }))

  it("demande confirmation avant de la noter faite et d'en faire une dépense", async () => {
    operations = [prevue()]
    render(createElement(OperationsTab, { annee: new Date().getFullYear() }))
    m.confirmer.mockResolvedValueOnce(false)
    await cocher()
    await waitFor(() => expect(m.confirmer).toHaveBeenCalledTimes(1))
    expect(m.confirmer.mock.calls[0][0]).toMatch(/prévue le .*Le coût prévu deviendra une dépense/)
    expect(envois).toHaveLength(0)
    await cocher()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0]).toMatchObject({ url: "/api/arbres/operations/9", methode: "PUT", corps: { fait: true, date: aujourdhui() } })
  })

  it.each([["l'échéance est passée", { datePrevue: "2026-01-15", date: "2026-01-15" }], ["la fenêtre de saison est ouverte", { fenetreDebut: "2026-01-01", dateLimite: "2099-12-31" }]])("ne demande rien quand %s", async (_cas, plus) => {
    operations = [prevue(plus)]
    render(createElement(OperationsTab, { annee: new Date().getFullYear() }))
    await cocher()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(m.confirmer).not.toHaveBeenCalled()
  })
})

describe("travaux et récoltes sur un lot de 20 pommiers", () => {
  it("le temps passé se lit dans la liste et se corrige, même pour une opération d'abord planifiée", async () => {
    render(createElement(OperationsTab, { annee: 2026 }))
    fireEvent.click(await screen.findByRole("button", { name: /^Saisir le temps, / }))
    expect(screen.getByRole("dialog").textContent).toContain("Coût et temps de l’opération")
    saisir("Temps de travail (h)", "2")
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0]).toMatchObject({ url: "/api/arbres/operations/8", methode: "PUT", corps: { tempsHeures: 2 } })
    // Le coût, laissé tel quel, ne part pas : un autre écran a pu le corriger.
    expect(envois[0].corps).not.toHaveProperty("cout")
    expect(await screen.findByRole("button", { name: /^Modifier le temps : 2 h, / })).toBeTruthy()
  })

  it("la recherche trouve la variété et la parcelle écrites sous le nom du lot", async () => {
    render(createElement(OperationsTab, { annee: 2026 }))
    await screen.findByText("Rang B (20 arbres)")
    for (const mot of ["golden", "verger nord"]) {
      fireEvent.change(screen.getByPlaceholderText(/Rechercher une opération/), { target: { value: mot } })
      expect(screen.getByText("Rang B (20 arbres)")).toBeTruthy()
    }
    fireEvent.change(screen.getByPlaceholderText(/Rechercher une opération/), { target: { value: "poirier" } })
    await waitFor(() => expect(screen.queryByText("Rang B (20 arbres)")).toBeNull())
  })

  it("« Noter une récolte » s'ouvre même si le dernier sous-onglet consulté est le bois", async () => {
    window.history.replaceState(null, "", `/verger?${requeteNoterSurLot("?tab=arbres", "productions", 3)}`)
    render(createElement(ProductionsTab))
    fireEvent.mouseDown(await screen.findByRole("tab", { name: /Production Bois/ }))
    cleanup()
    expect(Object.values({ ...window.localStorage })).toContain("bois")
    window.history.replaceState(null, "", `/verger?${requeteNoterSurLot("?tab=arbres&sub=bois", "productions", 3)}`)
    render(createElement(ProductionsTab))
    expect(((await screen.findByLabelText("Arbre ou lot *")) as HTMLSelectElement).value).toBe("lot-3")
  })

  it("un lot supprimé entre-temps se dit, au lieu de ne rien ouvrir", async () => {
    window.history.replaceState(null, "", "/verger?tab=x&noter=lot-999")
    render(createElement(OperationsTab, { annee: 2026 }))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Lot d’arbres introuvable" })))
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("fermé puis rouvert, le formulaire ne garde pas le lot précédent", async () => {
    window.history.replaceState(null, "", "/verger?tab=x&noter=lot-3")
    render(createElement(OperationsTab, { annee: 2026 }))
    expect(((await screen.findByLabelText("Arbre ou lot *")) as HTMLSelectElement).value).toBe("lot-3")
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    fireEvent.click(screen.getByRole("button", { name: /Ajouter/ }))
    expect(((await screen.findByLabelText("Arbre ou lot *")) as HTMLSelectElement).value).toBe("")
  })

  it("passer à « Planifier » dit ce qui ne sera pas gardé", async () => {
    await ouvrirOperation()
    saisir("Temps de travail (h)", "2")
    fireEvent.click(screen.getByRole("radio", { name: "Planifier" }))
    expect(screen.getByText("Non gardé pour une opération à venir : temps de travail.")).toBeTruthy()
    fireEvent.click(screen.getByRole("radio", { name: "Déjà réalisée" }))
    expect((screen.getByLabelText("Temps de travail (h)") as HTMLInputElement).value).toBe("2")
    expect(screen.queryByText(/Non gardé/)).toBeNull()
  })

  it("récolte modifiée : l'effectif affiché est celui envoyé, et un champ vidé est refusé", async () => {
    render(createElement(ProductionsTab))
    fireEvent.click(await screen.findByTitle(/^Modifier/))
    saisir("Arbres concernés", "")
    envoyer()
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Arbres concernés à corriger" })))
    expect(envois).toHaveLength(0)
    // Un arbre choisi par erreur, puis retour au lot : le champ affiche tout le lot.
    saisir("Arbres concernés", "12")
    saisir("Arbre ou lot *", "3")
    saisir("Arbre ou lot *", "lot-3")
    expect((screen.getByLabelText("Arbres concernés") as HTMLInputElement).value).toBe("20")
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0].corps).toMatchObject({ lotArbresId: 3, effectifConcerne: 20 })
  })

  it("la liste nomme le lot, sa variété et sa parcelle", async () => {
    render(createElement(OperationsTab, { annee: 2026 }))
    expect((await screen.findByText("Rang B (20 arbres)")).closest("tr")!.textContent).toContain("Pommier Golden, Verger nord")
  })

  it("deux heures de taille sur le lot : une seule opération de deux heures", async () => {
    await ouvrirOperation()
    saisir("Arbre ou lot *", "lot-3")
    expect(screen.getByText("sur 20 arbres, Pommier Golden, Verger nord")).toBeTruthy()
    saisir("Temps de travail (h)", "2")
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0].corps).toMatchObject({ lotArbresId: 3, type: "taille", fait: true, tempsHeures: "2" })
    expect(envois[0].corps).not.toHaveProperty("arbreId")
  })

  it("85 kg récoltés sur 12 arbres du lot : une seule récolte, sur la parcelle du lot", async () => {
    render(createElement(ProductionsTab))
    await screen.findByText("Rang B (20 arbres)")
    fireEvent.click(screen.getByRole("button", { name: /Nouvelle récolte/ }))
    saisir("Arbre ou lot *", "lot-3")
    saisir("Quantité (kg) *", "85")
    saisir("Arbres concernés", "21")
    envoyer()
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining("de 1 à 20") })))
    expect(envois).toHaveLength(0)
    saisir("Arbres concernés", "12")
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0]).toMatchObject({ url: "/api/arbres/recoltes", methode: "POST", corps: { lotArbresId: 3, effectifConcerne: 12, quantite: 85, parcelleId: "p-nord" } })
    expect(envois[0].corps).not.toHaveProperty("arbreId")
  })

  it("modifier la récolte d'un lot la garde sur ce lot", async () => {
    render(createElement(ProductionsTab))
    fireEvent.click(await screen.findByTitle(/^Modifier/))
    expect((screen.getByLabelText("Arbre ou lot *") as HTMLSelectElement).value).toBe("lot-3")
    saisir("Quantité (kg) *", "80")
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0]).toMatchObject({ url: "/api/arbres/recoltes/51", methode: "PUT", corps: { lotArbresId: 3, effectifConcerne: 20, quantite: 80 } })
  })

  it.each([["Opérations", () => createElement(OperationsTab, { annee: 2026 })], ["Productions", () => createElement(ProductionsTab)]])("depuis la carte du lot, %s s'ouvre sur ce lot et l'URL redevient propre", async (_onglet, vue) => {
    window.history.replaceState(null, "", "/verger?tab=x&noter=lot-3")
    render(vue())
    expect(((await screen.findByLabelText("Arbre ou lot *")) as HTMLSelectElement).value).toBe("lot-3")
    expect(window.location.search).toBe("?tab=x")
  })

  it("un lot mène à sa carte, un arbre à sa fiche", () => {
    render(createElement("div", null, createElement(LienCible, { ligne: { lotArbres: lot } }), createElement(LienCible, { ligne: { arbre } })))
    expect(screen.getByRole("link", { name: "Rang B (20 arbres)" }).getAttribute("href")).toBe("/verger?tab=arbres#lot-3")
    expect(screen.getByRole("link", { name: "Vieux pommier" }).getAttribute("href")).toBe("/verger/3")
  })
})
