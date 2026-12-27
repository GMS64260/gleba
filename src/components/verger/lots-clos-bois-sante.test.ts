// @vitest-environment jsdom
/** Suite de la fiche du 2026-12-27 : clore un lot arraché, noter son bois et ses traitements depuis les écrans. */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { ArbresTab } from "./ArbresTab"
import { OperationsTab } from "./OperationsTab"
import { ProductionsTab } from "./ProductionsTab"
import { SanteTab } from "./SanteTab"
import { VergerCalendarView } from "./VergerCalendarView"

const m = vi.hoisted(() => ({ toast: vi.fn(), push: vi.fn(), confirmer: vi.fn<(texte: string) => Promise<boolean>>(async () => true) }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: m.confirmer }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: m.push }), usePathname: () => "/verger", useSearchParams: () => new URLSearchParams(window.location.search) }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))

const arbre = { id: 3, nom: "Vieux pommier", type: "fruitier", espece: "Pommier", variete: null, parcelleGeo: null }
const parcelleGeo = { id: "p-nord", nom: "Verger nord" }
const rang = { id: 3, nom: "Rang B", espece: "Pommier", variete: "Golden", effectif: 20, parcelleGeoId: "p-nord", parcelleGeo, closLe: null as string | null }
const arrache = { ...rang, id: 4, nom: "Rang C", effectif: 9, closLe: "2026-11-02T00:00:00.000Z" }
const observation = {
  id: 7, arbreId: null, arbre: null, lotArbresId: 3, lotArbres: rang, effectifConcerne: 12, date: "2026-05-04T00:00:00.000Z", type: "maladie", symptome: "Taches", diagnostic: "Tavelure", gravite: "grave",
  organe: null, traitement: null, methodeTraitement: null, produit: null, doseAppliquee: null, uniteDose: null, dar: null, numAMM: null, zntRespectee: null, zntDistanceM: null, resolu: false, dateResolution: null, notes: null,
}
let lots: (typeof rang)[] = []
let refus: string | null = null
let operations: Record<string, unknown>[] = []
const envois: { url: string; methode: string; corps: Record<string, unknown> }[] = []
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})
beforeEach(() => {
  envois.length = 0; lots = [rang, arrache]; refus = null; operations = []
  window.localStorage.clear(); m.toast.mockClear(); m.push.mockClear(); m.confirmer.mockClear()
  window.history.replaceState(null, "", "/verger")
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method) {
      envois.push({ url, methode: init.method, corps: JSON.parse(String(init.body)) })
      return refus ? Response.json({ error: refus }, { status: 409 }) : Response.json({ id: 99 }, { status: 201 })
    }
    if (url === "/api/arbres/lots") return Response.json(lots)
    if (url.startsWith("/api/arbres/observations")) return Response.json([observation])
    if (url.startsWith("/api/arbres/operations")) return Response.json(operations)
    if (url === "/api/arbres/bois") return Response.json([{ id: 60, arbreId: null, arbre: null, lotArbresId: 4, lotArbres: arrache, effectifConcerne: 9, date: "2026-11-05T00:00:00.000Z", type: "abattage", volumeM3: 3, volumeStere: null, poidsKg: null, statut: "en_stock" }])
    if (url === "/api/arbres" || url.startsWith("/api/arbres?")) return Response.json([arbre])
    if (url.startsWith("/api/phyto/cuivre")) return new Response(null, { status: 503 })
    if (url.startsWith("/api/verger/registre-phyto")) return Response.json({ lignes: [], page: 1, pages: 1, nombre: 0, stats: null })
    return Response.json([])
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const saisir = (champ: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(champ), { target: { value } })
const options = (champ: string | RegExp) => [...(screen.getByLabelText(champ) as HTMLSelectElement).options].map((o) => o.text)
const envoyer = () => fireEvent.submit(document.querySelector("[role=dialog] form")!)
const aujourdhui = () => new Date().toLocaleDateString("sv-SE")
const demain = () => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toLocaleDateString("sv-SE") }

describe("clore un lot depuis l'onglet Arbres", () => {
  it("une date suffit ; le refus du serveur s'affiche dans la fenêtre, qui reste ouverte", async () => {
    render(createElement(ArbresTab))
    fireEvent.click(await screen.findByRole("button", { name: "Clore le lot Rang B" }))
    const date = screen.getByLabelText<HTMLInputElement>("Dernier jour en place *")
    expect(date.value).toBe(aujourdhui())
    refus = "Ce lot porte une récolte du 20/09/2026. Clôturez-le à cette date ou après."
    saisir("Dernier jour en place *", "2026-09-01")
    envoyer()
    expect((await screen.findByRole("alert")).textContent).toBe(refus)
    refus = null
    saisir("Dernier jour en place *", "2026-09-20")
    expect(screen.queryByRole("alert")).toBeNull()
    envoyer()
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(envois.map((e) => [e.methode, e.corps])).toEqual([["PATCH", { id: 3, closLe: "2026-09-01" }], ["PATCH", { id: 3, closLe: "2026-09-20" }]])
  })

  it("les lots clos sont à part, sans bouton de saisie, et se rouvrent", async () => {
    render(createElement(ArbresTab))
    const clos = (await screen.findByText("Lots clos (1)")).closest("details")!
    expect(clos.open).toBe(false)
    expect(within(clos).getByText(/9 arbres, Verger nord. Clos le 02\/11\/2026/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Noter une récolte sur le lot Rang C" })).toBeNull()
    fireEvent.click(within(clos).getByRole("button", { name: "Rouvrir le lot Rang C", hidden: true }))
    await waitFor(() => expect(envois).toEqual([{ url: "/api/arbres/lots", methode: "PATCH", corps: { id: 4, closLe: null } }]))
  })

  it("un lien vers un lot clos déplie la liste et y mène", async () => {
    window.history.replaceState(null, "", "/verger?tab=arbres#lot-4")
    render(createElement(ArbresTab))
    await waitFor(() => expect(document.activeElement?.id).toBe("lot-4"))
    expect(document.querySelector("details")!.open).toBe(true)
    expect(m.toast).not.toHaveBeenCalled()
  })
})

describe("bois d'un lot", () => {
  const ouvrir = async () => {
    window.history.replaceState(null, "", "/verger?tab=productions&sub=bois")
    render(createElement(ProductionsTab))
    await screen.findByText("Rang C (9 arbres)")
    fireEvent.click(screen.getByRole("button", { name: /Nouvelle production/ }))
    await screen.findByRole("dialog")
  }

  it("le lot clos y reste proposé, et une seule production part avec ses arbres", async () => {
    await ouvrir()
    expect(options(/^Arbre ou lot/)).toEqual(expect.arrayContaining(["Rang C : 9 arbres, Pommier Golden, Verger nord, clos le 02/11/2026"]))
    saisir(/^Arbre ou lot/, "lot-3")
    saisir("Arbres concernés", "12")
    saisir("Volume (m³)", "3")
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0].corps).toMatchObject({ lotArbresId: 3, arbreId: null, effectifConcerne: "12", volumeM3: 3 })
  })

  it("plus d'arbres que le lot : refusé avant l'envoi", async () => {
    await ouvrir()
    saisir(/^Arbre ou lot/, "lot-3")
    saisir("Arbres concernés", "21")
    saisir("Volume (m³)", "3")
    envoyer()
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Arbres concernés à corriger" })))
    expect(envois).toEqual([])
  })
})

describe("santé et traitements d'un lot", () => {
  it("observation : le lot se choisit, le lot clos non, et l'effectif part avec", async () => {
    render(createElement(SanteTab))
    expect((await screen.findAllByText("Rang B (12 arbres)")).length).toBe(1)
    // Une observation ouverte sur douze arbres du rang : douze arbres touchés, pas un.
    expect(screen.getByText("Arbres touchés").parentElement!.textContent).toContain("12")
    fireEvent.click(screen.getByRole("button", { name: "Observation" }))
    expect(options("Arbre ou lot *").join()).not.toContain("Rang C")
    saisir("Arbre ou lot *", "lot-3")
    saisir("Arbres concernés", "5")
    saisir(/^Type \*/, "maladie")
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0]).toMatchObject({ url: "/api/arbres/observations", corps: { lotArbresId: 3, arbreId: null, effectifConcerne: "5", type: "maladie" } })
    expect(envois[0].corps).not.toHaveProperty("cible")
  })

  it("modifier rouvre la fiche sur son lot et son effectif", async () => {
    render(createElement(SanteTab))
    fireEvent.click(await screen.findByRole("button", { name: "Modifier : Maladie, Rang B, 04/05/2026" }))
    expect(screen.getByLabelText<HTMLSelectElement>("Arbre ou lot *").value).toBe("lot-3")
    expect(screen.getByLabelText<HTMLInputElement>("Arbres concernés").value).toBe("12")
  })

  it("« Déclencher un traitement » ouvre le registre rempli pour ce lot, avec AMM et surface", async () => {
    render(createElement(SanteTab))
    fireEvent.click(await screen.findByTitle("Déclencher un traitement phyto pré-rempli"))
    await screen.findByText("Ajouter un traitement phytosanitaire")
    expect(m.push).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByLabelText<HTMLSelectElement>("Arbre ou lot *").value).toBe("lot-3"))
    expect(screen.getByLabelText<HTMLInputElement>("Arbres concernés").value).toBe("12")
    expect(screen.getByLabelText<HTMLInputElement>("Cible / Diagnostic").value).toBe("Tavelure")
    saisir(/^Produit/, "Produit fictif")
    saisir(/^N° AMM/, "2210548")
    saisir(/^Surface traitée/, "0.4")
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0].corps).toMatchObject({ lotArbresId: 3, arbreId: null, effectifConcerne: "12", numAMM: "2210548", surfaceTraiteeHa: "0.4", notes: "Suite à l’observation du 04/05/2026" })
  })

  it("daté de demain, il se planifie dans Opérations, qui s'ouvre rempli", async () => {
    render(createElement(SanteTab))
    fireEvent.click(await screen.findByTitle("Déclencher un traitement phyto pré-rempli"))
    await screen.findByLabelText("Arbres concernés")
    saisir(/^Produit/, "Produit fictif")
    saisir(/^N° AMM/, "2210548")
    saisir(/^Dose/, "2.5")
    saisir("Date", demain())
    fireEvent.click(screen.getByRole("button", { name: "Planifier dans Opérations avec cette saisie" }))
    expect(new URLSearchParams(window.location.search).get("tab")).toBe("operations")
    cleanup()
    render(createElement(OperationsTab, { annee: 2026 }))
    await screen.findByRole("dialog")
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "Planifier" }).checked || screen.getByRole("radio", { name: "Planifier" }).getAttribute("aria-checked") === "true").toBe(true)
    expect(screen.getByLabelText<HTMLSelectElement>("Arbre ou lot *").value).toBe("lot-3")
    expect(screen.getByLabelText<HTMLInputElement>("Date prévue *").value).toBe(demain())
    expect(window.location.search).not.toMatch(/noter|prevu/)
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0].corps).toMatchObject({ lotArbresId: 3, effectifConcerne: 12, fait: false, datePrevue: demain(), type: "traitement", quantite: 2.5, produit: "Produit fictif", natureProduit: "amm", description: "Tavelure" })
    expect(envois[0].corps.notes).toContain("N° AMM : 2210548")
  })

  it("depuis Opérations, un traitement fait sur le lot renvoie au formulaire complet", async () => {
    render(createElement(OperationsTab, { annee: 2026 }))
    fireEvent.click(await screen.findByRole("button", { name: /Ajouter/ }))
    await screen.findByRole("dialog")
    await waitFor(() => expect(options("Arbre ou lot *").join()).toContain("Rang B"))
    expect(options("Arbre ou lot *").join()).not.toContain("Rang C")
    saisir("Arbre ou lot *", "lot-3")
    saisir("Arbres concernés", "5")
    saisir("Type *", "traitement")
    saisir("Produit utilisé", "Produit fictif")
    fireEvent.click(screen.getByRole("button", { name: "Continuer dans ce formulaire pour Rang B" }))
    expect(Object.fromEntries(new URLSearchParams(window.location.search))).toMatchObject({ tab: "sante", noter: "lot-3" })
    cleanup()
    render(createElement(SanteTab))
    await screen.findByText("Ajouter un traitement phytosanitaire")
    await waitFor(() => expect(screen.getByLabelText<HTMLSelectElement>("Arbre ou lot *").value).toBe("lot-3"))
    // Ce qui était saisi suit : ni les arbres ni le produit ne sont à refaire.
    expect(screen.getByLabelText<HTMLInputElement>("Arbres concernés").value).toBe("5")
    expect(screen.getByLabelText<HTMLInputElement>(/^Produit/).value).toBe("Produit fictif")
    expect(window.location.search).toBe("?tab=sante")
  })

  const prevue = {
    id: 9, arbreId: null, arbre: null, lotArbresId: 3, lotArbres: rang, effectifConcerne: 12, date: `${new Date().getFullYear()}-01-10T00:00:00.000Z`, datePrevue: `${new Date().getFullYear()}-01-10T00:00:00.000Z`,
    type: "traitement", description: "Tavelure", produit: "Produit fictif", quantite: 2.5, unite: "L/ha", dar: 21, natureProduit: "amm", cout: 40, fait: false, abandonneeLe: null, fenetreDebut: null, dateLimite: null,
    notes: "N° AMM : 2210548\nSurface prévue : 0,4 ha",
  }
  it("prévu puis fait : le registre s'ouvre rempli et solde la tâche, au lieu de la cocher incomplète", async () => {
    operations = [prevue]
    render(createElement(OperationsTab, { annee: new Date().getFullYear() }))
    fireEvent.click(await screen.findByRole("button", { name: /^Fait :/ }))
    const question = await screen.findByRole("dialog")
    expect(question.textContent).toContain("Traitement fait sur « Rang B »")
    expect(question.textContent).toMatch(/Le coût prévu, 40/)
    fireEvent.click(within(question).getByRole("button", { name: "Remplir le registre" }))
    await waitFor(() => expect(new URLSearchParams(window.location.search).get("tab")).toBe("sante"))
    expect(envois).toEqual([])
    cleanup()
    render(createElement(SanteTab))
    await screen.findByText(/Repris du traitement prévu dans Opérations/)
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>("Arbres concernés").value).toBe("12"))
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0]).toMatchObject({ url: "/api/arbres/observations", corps: { lotArbresId: 3, operationPrevueId: "9", date: aujourdhui(), numAMM: "2210548", surfaceTraiteeHa: "0.4", doseAppliquee: "2.5", uniteDose: "L/ha", dar: 21, effectifConcerne: "12" } })
  })

  const reprendre = async (plus: object) => {
    operations = [{ ...prevue, ...plus }]
    render(createElement(OperationsTab, { annee: new Date().getFullYear() }))
    fireEvent.click(await screen.findByRole("button", { name: /^Fait :/ }))
    fireEvent.click(await screen.findByRole("button", { name: "Remplir le registre" }))
    await waitFor(() => expect(new URLSearchParams(window.location.search).get("tab")).toBe("sante"))
    cleanup()
    render(createElement(SanteTab))
    await screen.findByText(/Repris du traitement prévu dans Opérations/)
  }

  it("la grille du calendrier pose la même question : rien n'entre au registre sans elle", async () => {
    operations = [{ ...prevue, datePrevue: `${aujourdhui()}T00:00:00.000Z`, date: `${aujourdhui()}T00:00:00.000Z` }]
    render(createElement(VergerCalendarView, { year: new Date().getFullYear() }))
    const grille = await screen.findAllByRole("button", { name: new RegExp(`(^|\\D)${new Date().getDate()}\\D.*(opération|Traitement)`, "i") })
    fireEvent.click(grille[0])
    fireEvent.click((await screen.findAllByRole("button", { name: /^Fait/ }))[0])
    expect(await screen.findByText("Traitement fait sur « Rang B »")).toBeTruthy()
    expect(envois).toEqual([])
    fireEvent.click(screen.getByRole("button", { name: "Cocher sans ces mentions" }))
    await waitFor(() => expect(envois).toMatchObject([{ url: "/api/arbres/operations/9", methode: "PUT", corps: { fait: true } }]))
  })

  it("biocontrôle fait par quelqu'un d'autre : le nom prévu se voit dans les notes et se corrige", async () => {
    await reprendre({ notes: "Méthode : Biocontrôle (produit sous AMM)\nOpérateur : Nom Fictif" })
    const notes = within(screen.getByRole("dialog")).getByLabelText<HTMLTextAreaElement>(/^Notes/)
    expect(notes.value).toBe("Opérateur : Nom Fictif")
    fireEvent.change(notes, { target: { value: "Opérateur : Autre Fictif" } })
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0].corps).toMatchObject({ operateurNom: null, notes: "Opérateur : Autre Fictif" })
  })

  it("un autre lot choisi par erreur, puis le bon : la tâche prévue reste rattachée", async () => {
    lots = [rang, { ...rang, id: 5, nom: "Rang D" }]
    await reprendre({})
    await waitFor(() => expect(options("Arbre ou lot *").join()).toContain("Rang D"))
    saisir("Arbre ou lot *", "lot-5")
    expect(screen.queryByText(/Repris du traitement prévu/)).toBeNull()
    saisir("Arbre ou lot *", "lot-3")
    expect(screen.getByText(/Repris du traitement prévu/)).toBeTruthy()
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0].corps).toMatchObject({ lotArbresId: 3, operationPrevueId: "9" })
    expect(envois[0].corps).not.toHaveProperty("prevueSur")
  })

  it("noté sur un autre lot, la tâche prévue n'est pas remplacée", async () => {
    lots = [rang, { ...rang, id: 5, nom: "Rang D" }]
    await reprendre({})
    await waitFor(() => expect(options("Arbre ou lot *").join()).toContain("Rang D"))
    saisir("Arbre ou lot *", "lot-5")
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0].corps).toMatchObject({ lotArbresId: 5, operationPrevueId: "" })
  })

  it("avant l'échéance, la question ne promet pas une dépense que ce chemin ne crée pas", async () => {
    await reprendre({ datePrevue: `${new Date().getFullYear()}-12-31T00:00:00.000Z`, date: `${new Date().getFullYear()}-12-31T00:00:00.000Z` })
    // Le 31 décembre, l'échéance est atteinte : aucune question.
    expect(m.confirmer).toHaveBeenCalledTimes(aujourdhui().endsWith("-12-31") ? 0 : 1)
    for (const [texte] of m.confirmer.mock.calls) expect(texte).not.toContain("dépense")
  })

  it("supprimer le traitement d'un lot dit que la tâche prévue ne revient pas", async () => {
    Object.assign(observation, { produit: "Produit fictif" })
    try {
      render(createElement(SanteTab))
      fireEvent.click(await screen.findByRole("button", { name: /^Supprimer : Maladie, Rang B/ }))
      await waitFor(() => expect(m.confirmer).toHaveBeenCalledWith(expect.stringContaining("il n’y revient pas")))
    } finally { Object.assign(observation, { produit: null }) }
  })

  it("biocontrôle : l'opérateur prévu, sans champ à l'écran, arrive quand même au registre", async () => {
    await reprendre({ notes: "Méthode : Biocontrôle (produit sous AMM)\nCôté nord — Opérateur : Nom Fictif" })
    envoyer()
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0].corps).toMatchObject({ methodeTraitement: "biocontrole", operateurNom: null, notes: "Côté nord\nOpérateur : Nom Fictif" })
  })

  it("le total de bouillie repris suit encore la surface, sauf s'il avait été saisi à la main", async () => {
    await reprendre({ notes: "Surface prévue : 0,4 ha\nVolume de bouillie prévu : 500 L/ha\nVolume de bouillie total : 200 L" })
    saisir(/^Surface traitée/, "0.3")
    expect(screen.getByLabelText<HTMLInputElement>(/^Vol.*total/i).value).toBe("150")
    cleanup()
    await reprendre({ notes: "Surface prévue : 0,4 ha\nVolume de bouillie prévu : 500 L/ha\nVolume de bouillie total : 180 L" })
    saisir(/^Surface traitée/, "0.3")
    expect(screen.getByLabelText<HTMLInputElement>(/^Vol.*total/i).value).toBe("180")
  })

  it("refermé, puis « Ajouter un traitement » : une saisie neuve, qui ne remplace pas la tâche prévue", async () => {
    await reprendre({})
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    fireEvent.click(screen.getByRole("button", { name: "Ajouter un traitement" }))
    await screen.findByRole("dialog")
    expect(screen.queryByText(/Repris du traitement prévu/)).toBeNull()
    expect(screen.getByLabelText<HTMLInputElement>(/^Produit/).value).toBe("")
  })

  it("date à venir sur une tâche déjà prévue : on ne la planifie pas une seconde fois", async () => {
    await reprendre({})
    saisir("Date", demain())
    expect(screen.getByRole("alert").textContent).toContain("déjà prévu dans Opérations")
    expect(screen.queryByRole("button", { name: /Planifier dans/ })).toBeNull()
  })

  it("on peut aussi cocher sans ces mentions, ou refermer sans rien changer", async () => {
    operations = [prevue]
    render(createElement(OperationsTab, { annee: new Date().getFullYear() }))
    fireEvent.click(await screen.findByRole("button", { name: /^Fait :/ }))
    fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(envois).toEqual([])
    fireEvent.click(screen.getByRole("button", { name: /^Fait :/ }))
    fireEvent.click(await screen.findByRole("button", { name: "Cocher sans ces mentions" }))
    await waitFor(() => expect(envois).toEqual([{ url: "/api/arbres/operations/9", methode: "PUT", corps: { fait: true, date: aujourdhui() } }]))
  })

  it("lot réduit depuis : l'observation notée sur 25 arbres se corrige sans changer ce nombre", async () => {
    lots = [rang, arrache]
    const avant = observation.effectifConcerne
    observation.effectifConcerne = 25
    try {
      render(createElement(SanteTab))
      fireEvent.click(await screen.findByRole("button", { name: /^Modifier : Maladie, Rang B/ }))
      const champ = screen.getByLabelText<HTMLInputElement>("Arbres concernés")
      expect(champ.value).toBe("25")
      expect(champ.checkValidity()).toBe(true)
      saisir("Arbres concernés", "22")
      expect(champ.checkValidity()).toBe(false)
    } finally { observation.effectifConcerne = avant }
  })

  it("un lot clos garde son observation dans la liste, sans compter dans le suivi", async () => {
    Object.assign(observation, { lotArbres: arrache, lotArbresId: 4 })
    try {
      render(createElement(SanteTab))
      expect(await screen.findByText("Rang C (12 arbres)")).toBeTruthy()
      for (const tuile of ["Non résolues", "Arbres touchés"]) expect(screen.getByText(tuile).parentElement!.textContent, tuile).toMatch(/0$/)
    } finally { Object.assign(observation, { lotArbres: rang, lotArbresId: 3 }) }
  })
})
