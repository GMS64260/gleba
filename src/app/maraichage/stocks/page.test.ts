// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import StocksPage from "./page"

const m = vi.hoisted(() => ({ onglet: "recoltes", toast: vi.fn(), confirmer: vi.fn<(...question: unknown[]) => Promise<boolean>>(async () => false) }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(`tab=${m.onglet}`), usePathname: () => "/maraichage/stocks" }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("@/lib/global-dialog", async (original) => ({ ...(await original<object>()), confirmDialog: m.confirmer }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "authenticated" }) }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null, PageToolbar: () => null }))
vi.mock("@/components/stocks/ConsommationsTab", () => ({
  ConsommationsTab: ({ onStockModifie }: { onStockModifie?: () => void }) => createElement("button", { onClick: onStockModifie }, "Sortie fictive"),
}))

const recolte = (id: string, inventaire: number | null, plus: object = {}) => ({
  id, nom: id, inventaire, dateInventaire: null, uniteStock: "kg", couleur: null, autresUnites: {}, totalRecolte: 0, ...plus,
})
let recoltes: object[]
let graines: object[] = [], plants: object[] = []
const fetchMock = vi.fn(async (_url?: string, init?: RequestInit) => Response.json(init?.method ? { success: true } : { graines, plants, fertilisants: [], recoltes }))

beforeEach(() => {
  m.onglet = "recoltes"
  graines = []; plants = []
  recoltes = [recolte("Carotte", 12.5), recolte("Statice", 0), recolte("Panais", null), recolte("Dahlia", 0, { autresUnites: { tige: 8 } })]
  fetchMock.mockClear()
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const variete = (id: string, varieteNom: string, plus: object = {}) => ({
  id, varieteNom, especeId: "Carotte", especeNom: "Carotte", stockGraines: null, stockNbGraines: null, stockPlants: null, dateStock: null, nbGrainesG: null, fournisseurId: null, ...plus,
})
const tuile = () => screen.getByText(/espèces en stock/).parentElement!.textContent

describe("Stocks du maraîchage", () => {
  it("la tuile Récoltes ne compte que ce qui est vraiment en stock (FB-7Y03R1)", async () => {
    render(createElement(StocksPage))
    await waitFor(() => expect(tuile()).toBe("2espèces en stock sur 4 listées"))
  })

  // Fiche du 2027-01-02 : les plants comptés la veille prenaient la date des graines pesées le lendemain.
  it("chaque liste dit le jour de son comptage, et Semences celui du poids et du nombre s'ils diffèrent", async () => {
    const lendemain = "2027-01-02T08:25:00.000Z", veille = "2027-01-01T16:17:00.000Z"
    m.onglet = "graines"
    graines = [
      variete("v1", "Hâtive", { stockGraines: 4, dateStock: lendemain, dateStockGraines: lendemain }),
      variete("v2", "Tardive", { stockGraines: 4, stockNbGraines: 900, dateStock: lendemain, dateStockGraines: lendemain, dateStockNbGraines: veille }),
    ]
    render(createElement(StocksPage))
    const ligne = async (nom: string) => (await screen.findByRole("link", { name: nom })).closest("tr")!.textContent
    expect(await ligne("Hâtive")).toContain("noté le 02/01/2027")
    expect(await ligne("Tardive")).toContain("poids noté le 02/01/2027, nombre le 01/01/2027")
    cleanup()
    m.onglet = "plants"; plants = [variete("v1", "Hâtive", { stockPlants: 70, dateStock: veille })]
    render(createElement(StocksPage))
    expect((await screen.findByRole("button", { name: /Hâtive.*70 plants/ })).closest("tr")!.textContent).toContain("noté le 01/01/2027")
  })

  it("une sortie relit l'inventaire de l'onglet Récoltes (FB-Q00ECF)", async () => {
    m.onglet = "consommations"
    render(createElement(StocksPage))
    fireEvent.click(await screen.findByText("Sortie fictive"))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  })

  // Fiche du 2026-12-27 : deux cellules vides s'appelaient « Cliquer pour ajouter », sans dire laquelle.
  it("chaque cellule de comptage dit sa variété, son espèce et son unité", async () => {
    m.onglet = "graines"
    graines = [variete("v1", "Nantaise 2", { stockNbGraines: 35 }), variete("v2", "Nantaise 3", { stockGraines: 12.5 }), variete("v3", "Nantaise 2", { especeId: "Panais", especeNom: "Panais" })]
    render(createElement(StocksPage))
    expect(await screen.findByRole("button", { name: "Nantaise 2 (Carotte), nombre de graines : 35 graines" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Nantaise 3 (Carotte), stock en grammes : 12,5 g" })).toBeTruthy()
    const noms = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label")).filter((n) => n?.includes("Nantaise"))
    // Le seuil d'alerte se propose dès qu'un nombre de graines est compté.
    expect(noms).toHaveLength(7)
    expect(new Set(noms).size).toBe(7)

    fireEvent.click(screen.getByRole("button", { name: "Cliquer pour ajouter : Nantaise 3 (Carotte), nombre de graines" }))
    const champ = screen.getByRole("textbox", { name: "Nantaise 3 (Carotte), nombre de graines" })
    fireEvent.change(champ, { target: { value: "40" } })
    fireEvent.blur(champ)
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith({ title: "Stock mis à jour", description: "Nantaise 3 (Carotte) : 40 graines" }))
    const envoi = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH")!
    expect(JSON.parse(String(envoi[1]!.body))).toEqual({ type: "nbGraines", id: "v2", stock: 40 })
  })

  it("une case vidée dit laquelle des deux mesures est effacée", async () => {
    m.onglet = "graines"
    graines = [variete("v1", "Nantaise 2", { stockGraines: 12, stockNbGraines: 35 })]
    render(createElement(StocksPage))
    for (const [bouton, texte] of [[/stock en grammes/, "stock en grammes effacé"], [/nombre de graines/, "nombre de graines effacé"]] as const) {
      fireEvent.click(await screen.findByRole("button", { name: bouton }))
      const champ = screen.getByRole("textbox", { name: bouton })
      fireEvent.change(champ, { target: { value: "" } })
      fireEvent.blur(champ)
      await waitFor(() => expect(m.toast).toHaveBeenCalledWith({ title: "Stock mis à jour", description: `Nantaise 2 (Carotte) : ${texte}` }))
    }
  })

  it("vider un comptage de récolte n'annonce pas le stock disparu", async () => {
    render(createElement(StocksPage))
    fireEvent.click(await screen.findByRole("button", { name: /^Carotte, stock récolté/ }))
    const champ = screen.getByRole("textbox", { name: /^Carotte/ })
    fireEvent.change(champ, { target: { value: "" } })
    fireEvent.blur(champ)
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith({ title: "Stock mis à jour", description: "Carotte : comptage effacé, le stock reste la somme des lots" }))
  })

  it("l'unité s'accorde pendant la frappe", async () => {
    m.onglet = "graines"
    graines = [variete("v1", "Nantaise 2")]
    render(createElement(StocksPage))
    fireEvent.click(await screen.findByRole("button", { name: /nombre de graines/ }))
    const champ = screen.getByRole("textbox", { name: /nombre de graines/ })
    fireEvent.change(champ, { target: { value: "35" } })
    expect(champ.parentElement!.textContent).toContain("graines")
    fireEvent.change(champ, { target: { value: "1" } })
    expect(champ.parentElement!.textContent).toMatch(/graine$/)
  })

  it("un stock de plants porte son unité", async () => {
    m.onglet = "plants"
    plants = [variete("v1", "Nantaise 2", { stockPlants: 1 }), variete("v2", "Nantaise 3", { stockPlants: 12 })]
    render(createElement(StocksPage))
    expect((await screen.findByRole("button", { name: "Nantaise 2 (Carotte), nombre de plants : 1 plant" })).textContent).toContain("1 plant")
    expect(screen.getByRole("button", { name: "Nantaise 3 (Carotte), nombre de plants : 12 plants" })).toBeTruthy()
  })

  it("une recherche sans résultat ne dit pas le stock vide", async () => {
    render(createElement(StocksPage))
    await screen.findByText("Carotte")
    fireEvent.change(screen.getByPlaceholderText(/Rechercher/), { target: { value: "zzz" } })
    expect(await screen.findByText("Aucune ligne ne correspond à cette recherche")).toBeTruthy()
    expect(screen.queryByText("Aucune récolte en stock")).toBeNull()
  })

  // Demande du 2026-12-27 : faire le tour des sachets sans lire les 387 lignes du catalogue.
  it("« En stock » ne garde que les semences présentes, avec la recherche, et suit chaque saisie", async () => {
    m.onglet = "graines"
    graines = [
      variete("v1", "Pesée", { stockGraines: 12 }), variete("v2", "Comptée", { stockNbGraines: 35 }), variete("v3", "Les deux", { stockGraines: 1, stockNbGraines: 9 }),
      variete("v4", "Plants seuls", { stockPlants: 30 }), variete("v5", "Jamais eue"), variete("v6", "Épuisée", { stockNbGraines: 0 }),
    ]
    const noms = () => screen.queryAllByTitle("Ouvrir la fiche de la variété").map((l) => l.textContent)
    render(createElement(StocksPage))
    fireEvent.click(await screen.findByRole("button", { name: "En stock (3)" }))
    expect(noms()).toEqual(["Pesée", "Comptée", "Les deux"])
    fireEvent.change(screen.getByPlaceholderText(/Rechercher/), { target: { value: "plants" } })
    expect(noms()).toEqual([])
    // Retour au catalogue en un geste, la recherche reste.
    fireEvent.click(screen.getByRole("button", { name: "Chercher dans tout le catalogue" }))
    expect(noms()).toEqual(["Plants seuls"])

    graines = graines.map((g) => ((g as { id: string }).id === "v2" ? { ...g, stockNbGraines: 0 } : g))
    fireEvent.change(screen.getByPlaceholderText(/Rechercher/), { target: { value: "" } })
    fireEvent.click(screen.getByRole("button", { name: "En stock (3)" }))
    fireEvent.click(screen.getByRole("button", { name: "Comptée (Carotte), nombre de graines : 35 graines" }))
    const champ = screen.getByRole("textbox", { name: "Comptée (Carotte), nombre de graines" })
    fireEvent.change(champ, { target: { value: "0" } })
    fireEvent.blur(champ)
    await waitFor(() => expect(noms()).toEqual(["Pesée", "Les deux"]))
    expect(screen.getByRole("button", { name: "En stock (2)" }).getAttribute("aria-pressed")).toBe("true")
  })

  it("le seuil d'alerte en graines se règle à côté du comptage", async () => {
    m.onglet = "graines"
    graines = [variete("v1", "Nantaise 2", { stockNbGraines: 35 }), variete("v2", "Jamais comptée")]
    render(createElement(StocksPage))
    fireEvent.click(await screen.findByRole("button", { name: "Cliquer pour ajouter : Nantaise 2 (Carotte), seuil d’alerte en graines" }))
    const champ = screen.getByRole("textbox", { name: "Nantaise 2 (Carotte), seuil d’alerte en graines" })
    fireEvent.change(champ, { target: { value: "40" } })
    fireEvent.blur(champ)
    await waitFor(() => expect(fetchMock.mock.calls.some(([, i]) => i?.method === "PATCH" && String(i.body) === JSON.stringify({ type: "seuilNbGraines", id: "v1", stock: 40 }))).toBe(true))
    expect(screen.queryByRole("button", { name: /Jamais comptée.*seuil/ })).toBeNull()
  })

  // Fiche du 2026-12-31 : recompter les mêmes 10 g ne partait pas, et l'inventaire gardait sa vieille date.
  it("des semences recomptées à quantité égale partent quand même : c'est ce qui redate l'inventaire", async () => {
    m.onglet = "graines"
    graines = [variete("v1", "Nantaise 2", { stockGraines: 10, stockMinNbGraines: 30, stockNbGraines: 35 })]
    render(createElement(StocksPage))
    fireEvent.click(await screen.findByRole("button", { name: /Nantaise 2.*grammes/ }))
    const champ = screen.getByRole("textbox", { name: /Nantaise 2.*grammes/ })
    // « 10,0 » pour 10 g affichés : une frappe a eu lieu, sans écart de quantité.
    fireEvent.change(champ, { target: { value: "10,0" } })
    fireEvent.blur(champ)
    await waitFor(() => expect(fetchMock.mock.calls.some(([, i]) => i?.method === "PATCH" && String(i.body) === JSON.stringify({ type: "graines", id: "v1", stock: 10 }))).toBe(true))
  })

  it("un seuil d'alerte retapé à l'identique ne part pas : ce n'est pas un comptage", async () => {
    m.onglet = "graines"
    graines = [variete("v1", "Nantaise 2", { stockNbGraines: 35, stockMinNbGraines: 30 })]
    render(createElement(StocksPage))
    fireEvent.click(await screen.findByRole("button", { name: /Nantaise 2.*seuil d’alerte en graines/ }))
    const champ = screen.getByRole("textbox", { name: /Nantaise 2.*seuil d’alerte en graines/ })
    fireEvent.change(champ, { target: { value: "30,0" } })
    fireEvent.blur(champ)
    await waitFor(() => expect(screen.queryByRole("textbox", { name: /seuil d’alerte en graines/ })).toBeNull())
    expect(fetchMock.mock.calls.filter(([, i]) => i?.method === "PATCH")).toEqual([])
  })

  it.each([
    [29, 30, "Stock bas"],
    [0, 30, "Épuisé"],
    [30, 30, null],
    [31, 30, null],
    [0, null, null],
    [0, 0, null],
    [null, 30, null],
  ])("%s graines avec un seuil à %s : repère %s", async (stockNbGraines, stockMinNbGraines, repere) => {
    m.onglet = "graines"
    graines = [variete("v1", "Nantaise 2", { stockNbGraines, stockMinNbGraines })]
    render(createElement(StocksPage))
    await screen.findByRole("button", { name: /nombre de graines/ })
    expect(screen.queryByText(/^(Stock bas|Épuisé)$/)?.textContent ?? null).toBe(repere)
  })

  it("le repère suit le seuil dès qu'il est enregistré", async () => {
    m.onglet = "graines"
    graines = [variete("v1", "Nantaise 2", { stockNbGraines: 35 })]
    render(createElement(StocksPage))
    fireEvent.click(await screen.findByRole("button", { name: /seuil d’alerte/ }))
    expect(screen.queryByText("Stock bas")).toBeNull()
    graines = [variete("v1", "Nantaise 2", { stockNbGraines: 35, stockMinNbGraines: 40 })]
    const champ = screen.getByRole("textbox", { name: /seuil d’alerte/ })
    fireEvent.change(champ, { target: { value: "40" } })
    fireEvent.blur(champ)
    expect(await screen.findByText("Stock bas")).toBeTruthy()
  })
})

/**
 * Fiche du 2026-12-31 : le comptage de 5 kg enregistré, sa réponse perdue, l'écran le disait « pas
 * enregistré » et son réessai, après un don de 1,25 kg au bureau, recréait le poids sorti.
 */
describe("Comptage d'une récolte resté sans réponse", () => {
  const CLE = "x-cle-creation"
  const lecture = () => Response.json({ graines, plants, fertilisants: [], recoltes })
  // Le réseau simulé d'un cas ne doit pas servir au suivant (`mockClear` garde l'implémentation).
  afterEach(() => { fetchMock.mockImplementation(async (_url?: string, init?: RequestInit) => (init?.method ? Response.json({ success: true }) : lecture())) })
  /** Les envois de comptage, dans l'ordre, avec la clé qu'ils portent. */
  const envois = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH").map(([, init]) => new Headers(init!.headers).get(CLE))
  const compter = async (valeur: string) => {
    fireEvent.click(await screen.findByRole("button", { name: /^Carotte, stock récolté/ }))
    const champ = screen.getByRole("textbox", { name: /^Carotte/ })
    fireEvent.change(champ, { target: { value: valeur } })
    fireEvent.blur(champ)
  }
  /** Le réseau : `perdre` fait échouer le prochain envoi après l'avoir « enregistré » côté serveur. */
  const reseau = (suite: { perdre: boolean; apres: object[]; rejeu?: boolean }) => fetchMock.mockImplementation(async (_url?: string, init?: RequestInit) => {
    if (init?.method !== "PATCH") return lecture()
    if (suite.perdre) { suite.perdre = false; recoltes = suite.apres; throw new TypeError("Failed to fetch") }
    return Response.json({ success: true, data: {} }, suite.rejeu ? { headers: { "x-creation-deja-faite": "2026-12-31T10:15:00.000Z" } } : {})
  })

  it("égal au stock d'avant, il est reconnu enregistré à sa date : plus rien à réessayer", async () => {
    recoltes = [recolte("Carotte", 5)]
    reseau({ perdre: true, apres: [recolte("Carotte", 5, { dateInventaire: "2026-12-31T10:15:00.000Z" })] })
    render(createElement(StocksPage))
    // « 5,0 » pour 5 kg affichés : une frappe a eu lieu, le comptage part même sans écart.
    await compter("5,0")
    await waitFor(() => expect(envois()).toHaveLength(1))
    // La relecture aboutit : ni « pas enregistré », ni bouton pour le renvoyer.
    await waitFor(() => expect(fetchMock.mock.calls.filter(([, init]) => !init?.method).length).toBeGreaterThanOrEqual(2))
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
    expect(screen.queryByRole("button", { name: "Réessayer" })).toBeNull()
  })

  it("relu après un don, son réessai porte la même clé et le serveur le reconnaît ; une nouvelle saisie en tire une autre", async () => {
    recoltes = [recolte("Carotte", 5)]
    // Le comptage est arrivé, puis 1,25 kg a été donné au bureau : la relecture montre 3,75 kg.
    reseau({ perdre: true, apres: [recolte("Carotte", 3.75, { dateInventaire: "2026-12-31T10:15:00.000Z" })], rejeu: true })
    // Le stock a bougé depuis la saisie : le renvoi le montre d'abord, puis part sous la même clé.
    m.confirmer.mockClear()
    m.confirmer.mockResolvedValueOnce(true)
    render(createElement(StocksPage))
    await compter("5,0")
    fireEvent.click(await screen.findByRole("button", { name: "Réessayer" }))
    await waitFor(() => expect(envois()).toHaveLength(2))
    expect(String(m.confirmer.mock.calls[0][0])).toMatch(/ce stock est passé à 3,75 kg \(recompté, vendu ou sorti ailleurs\).*Si votre comptage était déjà arrivé, il ne sera pas compté une seconde fois/)
    const [premiere, seconde] = envois()
    expect(premiere).toMatch(/^[0-9a-f-]{36}$/)
    expect(seconde).toBe(premiere)
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Comptage déjà enregistré", description: expect.stringMatching(/^Carotte : 5 kg, reçu à \d{2}:\d{2}\. Il n’est pas compté une seconde fois/) })))
    // Le stock relu reste affiché : pas les 5 kg renvoyés.
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull())
    expect(screen.getByRole("button", { name: /^Carotte, stock récolté/ }).textContent).toContain("3,75")

    // Un nouveau comptage physique est une autre opération.
    fetchMock.mockImplementation(async (_url?: string, init?: RequestInit) => (init?.method ? Response.json({ success: true, data: {} }) : lecture()))
    await compter("4")
    await waitFor(() => expect(envois()).toHaveLength(3))
    expect(envois()[2]).not.toBe(premiere)
  })

  // Fiche du 2026-12-31 (graines) : sans clé, le renvoi d'un comptage déjà reçu n'était pas reconnu.
  it("une autre case que la récolte porte aussi sa clé", async () => {
    m.onglet = "graines"
    graines = [variete("v1", "Nantaise 2", { stockGraines: 10 })]
    render(createElement(StocksPage))
    fireEvent.click(await screen.findByRole("button", { name: /Nantaise 2.*grammes/ }))
    const champ = screen.getByRole("textbox", { name: /Nantaise 2.*grammes/ })
    fireEvent.change(champ, { target: { value: "12" } })
    fireEvent.blur(champ)
    await waitFor(() => expect(envois()).toHaveLength(1))
    expect(envois()[0]).toMatch(/^[0-9a-f-]{36}$/)
  })
})

/**
 * Fiche du 2026-12-31 : 400 graines comptées au téléphone à la place de 500, réponse et relecture perdues ;
 * 150 recomptées au bureau ; « Réessayer » renvoyait les 400 et écrasait les 150.
 */
describe("Comptage de graines resté sans réponse", () => {
  const CLE = "x-cle-creation"
  const lecture = () => Response.json({ graines, plants, fertilisants: [], recoltes })
  afterEach(() => { fetchMock.mockImplementation(async (_url?: string, init?: RequestInit) => (init?.method ? Response.json({ success: true }) : lecture())) })
  const envois = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH").map(([, init]) => ({ cle: new Headers(init!.headers).get(CLE), stock: JSON.parse(String(init!.body)).stock }))
  const nantaise = (stockNbGraines: number) => [variete("v1", "Nantaise 2", { stockNbGraines })]
  /** Le téléphone compte 400 ; le serveur l'enregistre ou non, la réponse se perd et la relecture aussi. */
  const compter400SansReponse = async (arrive: boolean) => {
    m.onglet = "graines"
    m.confirmer.mockClear()
    graines = nantaise(500)
    const etat = { coupe: false }
    fetchMock.mockImplementation(async (_url?: string, init?: RequestInit) => {
      if (init?.method === "PATCH" && !etat.coupe) { etat.coupe = true; if (arrive) graines = nantaise(400); throw new TypeError("Failed to fetch") }
      if (etat.coupe && !init?.method) throw new TypeError("Failed to fetch")
      return init?.method ? Response.json({ success: true, data: {} }) : lecture()
    })
    render(createElement(StocksPage))
    fireEvent.click(await screen.findByRole("button", { name: /Nantaise 2 \(Carotte\), nombre de graines : 500/ }))
    const champ = screen.getByRole("textbox", { name: "Nantaise 2 (Carotte), nombre de graines" })
    fireEvent.change(champ, { target: { value: "400" } })
    fireEvent.blur(champ)
    await screen.findByRole("button", { name: "Réessayer" })
    // La connexion revient : désormais les lectures et les envois passent.
    fetchMock.mockImplementation(async (_url?: string, init?: RequestInit) => (init?.method ? Response.json({ success: true, data: {} }) : lecture()))
  }
  const reessayer = async () => fireEvent.click((await screen.findAllByRole("button", { name: "Réessayer" })).at(-1)!)

  it("recompté à 150 au bureau entre-temps : le renvoi montre l'écart, et garder 150 n'envoie rien", async () => {
    await compter400SansReponse(true)
    graines = nantaise(150)
    m.confirmer.mockResolvedValue(false)
    await reessayer()
    await waitFor(() => expect(m.confirmer).toHaveBeenCalledTimes(1))
    expect(String(m.confirmer.mock.calls[0][0])).toMatch(/ce stock est passé à 150 graines.*Le remplacer par votre comptage de 400 graines \?/)
    expect(m.confirmer.mock.calls[0][1]).toMatchObject({ cancelLabel: "Garder 150 graines" })
    await waitFor(() => expect(screen.queryByRole("button", { name: "Réessayer" })).toBeNull())
    expect(envois()).toHaveLength(1)
    expect(await screen.findByRole("button", { name: /nombre de graines : 150 graines/ })).toBeTruthy()
  })

  it("remplacer après avoir vu l'écart est un comptage neuf, sous une autre clé", async () => {
    await compter400SansReponse(false)
    graines = nantaise(150)
    m.confirmer.mockResolvedValue(true)
    await reessayer()
    await waitFor(() => expect(envois()).toHaveLength(2))
    const [premier, second] = envois()
    expect(second.stock).toBe(400)
    expect(second.cle).toMatch(/^[0-9a-f-]{36}$/)
    expect(second.cle).not.toBe(premier.cle)
  })

  it("rien n'a changé en base : le renvoi part sans question, sous la même clé", async () => {
    await compter400SansReponse(false)
    await reessayer()
    await waitFor(() => expect(envois()).toHaveLength(2))
    expect(m.confirmer).not.toHaveBeenCalled()
    // Une vraie clé, la même : sans elle, un comptage déjà reçu ne serait pas reconnu.
    expect(envois()[0].cle).toMatch(/^[0-9a-f-]{36}$/)
    expect(envois()[1]).toEqual(envois()[0])
  })

  // Contre-relecture du 2027-01-01 : pour une récolte aussi, un recomptage fait ailleurs ne s'écrase pas sans question.
  it("récolte recomptée au bureau alors que le premier envoi n'était jamais arrivé : garder ce stock n'envoie rien", async () => {
    m.onglet = "recoltes"
    m.confirmer.mockClear()
    m.confirmer.mockResolvedValue(false)
    recoltes = [recolte("Carotte", 5)]
    const etat = { coupe: false }
    fetchMock.mockImplementation(async (_url?: string, init?: RequestInit) => {
      if (init?.method === "PATCH" && !etat.coupe) { etat.coupe = true; throw new TypeError("Failed to fetch") }
      if (etat.coupe && !init?.method) throw new TypeError("Failed to fetch")
      return init?.method ? Response.json({ success: true, data: {} }) : lecture()
    })
    render(createElement(StocksPage))
    fireEvent.click(await screen.findByRole("button", { name: /^Carotte, stock récolté/ }))
    const champ = screen.getByRole("textbox", { name: /^Carotte/ })
    fireEvent.change(champ, { target: { value: "4" } })
    fireEvent.blur(champ)
    await screen.findByRole("button", { name: "Réessayer" })
    recoltes = [recolte("Carotte", 2.5, { dateInventaire: "2026-12-31T11:00:00.000Z" })]
    fetchMock.mockImplementation(async (_url?: string, init?: RequestInit) => (init?.method ? Response.json({ success: true, data: {} }) : lecture()))
    await reessayer()
    await waitFor(() => expect(m.confirmer).toHaveBeenCalledTimes(1))
    expect(m.confirmer.mock.calls[0][1]).toMatchObject({ cancelLabel: "Garder 2,5 kg" })
    await waitFor(() => expect(screen.queryByRole("button", { name: "Réessayer" })).toBeNull())
    expect(envois()).toHaveLength(1)
  })

  it("relecture impossible : rien n'est renvoyé, la saisie reste", async () => {
    await compter400SansReponse(true)
    fetchMock.mockImplementation(async (_url?: string, init?: RequestInit) => { if (!init?.method) throw new TypeError("Failed to fetch"); return Response.json({ success: true, data: {} }) })
    await reessayer()
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Comptage non renvoyé" })))
    expect(envois()).toHaveLength(1)
    expect((await screen.findAllByRole("button", { name: "Réessayer" })).length).toBeGreaterThan(0)
  })
})

