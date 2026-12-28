// @vitest-environment jsdom

import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "unauthenticated" }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: async () => true }))
const toast = vi.fn()

import { AssistantPlantationDialog } from "./AssistantPlantationDialog"
import { CampagneDetailDialog } from "./CampagneDetailDialog"

type Etape = { id: number; type: string; description: string; ordre: number; fait: boolean; datePrevue: null; dateRealisation: null; cout: null; notes: null }
const etape = (id: number, type: string, description: string): Etape =>
  ({ id, type, description, ordre: id, fait: false, datePrevue: null, dateRealisation: null, cout: null, notes: null })
let etapes: Etape[]
const fetchMock = vi.fn<typeof fetch>()
const appels = (methode: string) => fetchMock.mock.calls.filter(([, o]) => o?.method === methode)

beforeEach(() => {
  toast.mockReset()
  etapes = [etape(1, "preparation_sol", "Trous"), etape(2, "plantation", "Mise en terre")]
  fetchMock.mockReset().mockImplementation(async (url, options) => {
    if (options?.method === "DELETE") { etapes = etapes.filter((e) => !String(url).endsWith(`/${e.id}`)); return Response.json({ success: true }) }
    if (options?.method === "POST") return Response.json(etape(9, "plantation", "Plantation"), { status: 201 })
    if (options?.method === "PUT") return Response.json({})
    if (String(url) === "/api/arbres/campagnes/17") {
      return Response.json({ id: 17, nom: "Verger", typeFormation: "verger", nature: "regarnissage", statut: "planifiee", tauxReprise: null, datePlantationReelle: null, etapes, observations: [], lignes: [] })
    }
    return Response.json([])
  })
  vi.stubGlobal("fetch", fetchMock)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe("détail d'une campagne", () => {
  const onUpdate = vi.fn()
  const ouvrir = async (onglet: RegExp) => {
    onUpdate.mockReset()
    render(createElement(CampagneDetailDialog, { campagneId: 17, open: true, onOpenChange: () => {}, onUpdate }))
    fireEvent.mouseDown(await screen.findByRole("tab", { name: onglet }), { button: 0 })
  }

  it("prévient la liste après une suppression (FB-MVU5EI)", async () => {
    await ouvrir(/^Étapes/)
    fireEvent.click(screen.getAllByRole("button", { name: /^Supprimer l'étape/ })[0])
    await screen.findByRole("tab", { name: "Étapes (1)" })
    expect(onUpdate).toHaveBeenCalledOnce()
  })

  it("ne propose pas de supprimer l'unique étape de plantation (FB-BA8KU8)", async () => {
    await ouvrir(/^Étapes/)
    expect(screen.getByText("Mise en terre")).toBeTruthy()
    expect(screen.getAllByRole("button", { name: /^Supprimer l'étape/ })).toHaveLength(1)
  })

  it("rétablit l'étape manquante et enregistre la date réelle depuis le suivi (FB-BA8KU8)", async () => {
    etapes = [etape(1, "preparation_sol", "Trous")]
    await ouvrir(/^Suivi/)
    fireEvent.change(screen.getByLabelText("Date réelle de plantation"), { target: { value: "2026-11-20" } })
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer la plantation" }))
    await waitFor(() => expect(onUpdate).toHaveBeenCalledOnce())
    expect(appels("POST").map(([u]) => u)).toEqual(["/api/arbres/campagnes/17/etapes"])
    expect(appels("PUT").map(([u, o]) => [u, o?.body])).toEqual([
      ["/api/arbres/campagnes/17/etapes/9", JSON.stringify({ fait: true, dateRealisation: "2026-11-20" })],
    ])
  })
})

describe("assistant de plantation", () => {
  const ouvrir = (prefill: object) =>
    render(createElement(AssistantPlantationDialog, { open: true, onOpenChange: () => {}, prefill }))
  const champ = (label: string) => {
    const l = screen.getByText(label)
    return l.parentElement!.querySelector("input")!
  }
  const saisir = (label: string, value: string) => fireEvent.change(champ(label), { target: { value } })

  it("le budget calculé suit un prix nul ou effacé, le budget saisi reste (FB-MKZW7G)", async () => {
    const prefill = { step: 4, nombrePlants: "50" }
    ouvrir(prefill)
    saisir("Prix unitaire (€/plant)", "12,50")
    const budget = () => champ("Budget total prévu (€)").value
    await waitFor(() => expect(budget()).toBe("625,00"))
    saisir("Prix unitaire (€/plant)", "0")
    await waitFor(() => expect(budget()).toBe("0,00"))
    saisir("Prix unitaire (€/plant)", "2")
    await waitFor(() => expect(budget()).toBe("100,00"))
    saisir("Prix unitaire (€/plant)", "")
    await waitFor(() => expect(budget()).toBe(""))
    saisir("Budget total prévu (€)", "300")
    saisir("Prix unitaire (€/plant)", "0")
    await waitFor(() => expect(budget()).toBe("300"))
  })

  it("ne passe pas l'étape avec une surface négative ou illisible (FB-3MFE88)", () => {
    const prefill = { step: 2, nature: "boisement" }
    ouvrir(prefill)
    for (const faute of ["-0,5", "1,2,3"]) {
      saisir("Surface à planter (hectares)", faute)
      fireEvent.click(screen.getByRole("button", { name: "Suivant" }))
      expect(screen.getByRole("alert").textContent).not.toBe("")
      expect(champ("Surface à planter (hectares)")).toBeTruthy()
    }
    saisir("Surface à planter (hectares)", "0,1")
    expect(screen.queryByRole("alert")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }))
    expect(screen.getByText("Nombre total de plants")).toBeTruthy()
  })

  it("après une densité saisie à la main, « Nouvelle campagne » propose de nouveau densité et nombre de plants", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_: string, init?: RequestInit) => Response.json(init?.method === "POST" ? { id: 1 } : [])))
    // Objet stable, comme dans l'écran : un objet neuf à chaque rendu remettrait la saisie à zéro.
    const prefill = { nom: "Verger fictif", surfaceHa: "0.25", essenceLibre: "Pommier", datePlantationPrevue: "2027-01-15" }
    ouvrir(prefill)
    const densite = () => champ("Densité (plants/ha)")
    const choisirLeVerger = () => { for (const bouton of [/^Un verger/, "Suivant", "Suivant"]) fireEvent.click(screen.getByRole("button", { name: bouton })) }
    choisirLeVerger()
    await waitFor(() => expect(densite().value).toBe("500"))
    fireEvent.change(densite(), { target: { value: "400" } })
    for (const bouton of ["Suivant", "Suivant", "Créer la campagne"]) fireEvent.click(screen.getByRole("button", { name: bouton }))
    fireEvent.click(await screen.findByRole("button", { name: "Nouvelle campagne" }))
    choisirLeVerger()
    await waitFor(() => expect(densite().value).toBe("500"))
    await waitFor(() => expect(champ("Nombre total de plants").value).toBe("125"))
  })

  /** Étape 3 d'un verger, avec un catalogue de deux essences et leurs porte-greffes. */
  const etapeEssences = async () => {
    const corps: Record<string, unknown>[] = []
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") { if (url.endsWith("/campagnes")) corps.push(JSON.parse(String(init.body))); return Response.json({ id: "Pommier maison" }) }
      if (url.includes("essences-disponibles")) return Response.json({ data: ["Pommier", "Poirier"].map((nom) => ({ source: "fruitier", id: `fruitier::${nom}`, nom, nomLatin: "" })) })
      if (url.includes("porte-greffes?especeId=Pommier")) return Response.json({ data: [{ id: "m9", nom: "Pommier M9", vigueur: 1, precocite: 5 }] })
      return Response.json([])
    }))
    ouvrir(prefillEssences)
    fireEvent.click(screen.getByRole("button", { name: /^Un verger/ }))
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }))
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }))
    fireEvent.click(await screen.findByRole("button", { name: /^Pommier/ }))
    return corps
  }
  const prefillEssences = { nom: "Verger fictif", datePlantationPrevue: "2027-01-15" }
  const choisir = async (liste: string, option: RegExp) => {
    fireEvent.keyDown(screen.getByRole("combobox", { name: liste }), { key: "ArrowDown" })
    fireEvent.keyDown(await screen.findByRole("option", { name: option }), { key: "Enter" })
  }
  const valeur = (liste: string) => screen.getByRole("combobox", { name: liste }).textContent

  it("retoucher la même essence garde le porte-greffe, en changer le retire en le disant", async () => {
    await etapeEssences()
    await waitFor(() => expect(valeur("Porte-greffe")).toBe("Choisir un porte-greffe"))
    await choisir("Porte-greffe", /Pommier M9/)
    expect(valeur("Porte-greffe")).toContain("Pommier M9")
    fireEvent.click(screen.getByRole("button", { name: /^Pommier/ }))
    expect(valeur("Porte-greffe")).toContain("Pommier M9")
    fireEvent.click(screen.getByRole("button", { name: /^Poirier/ }))
    expect(valeur("Porte-greffe")).not.toContain("M9")
    expect(screen.getByText(/« Pommier M9 » a été retiré/)).toBeTruthy()
  })

  it.each([
    ["essence libre dans un verger : elles restent visibles et partent", false, "Scion", "Palmette"],
    ["passage en futaie : elles ne partent pas", true, null, null],
  ])("type de plant et conduite, %s", async (_, enFutaie, typePlant, conduite) => {
    const corps = await etapeEssences()
    await choisir("Type de plant", /Scion/)
    await choisir("Conduite", /Palmette/)
    if (enFutaie) {
      fireEvent.click(screen.getByRole("button", { name: "Retour" }))
      fireEvent.click(screen.getByRole("button", { name: "Retour" }))
      fireEvent.click(screen.getByRole("button", { name: /^Du bois/ }))
      fireEvent.click(screen.getByRole("button", { name: /^Futaie/ }))
      fireEvent.click(screen.getByRole("button", { name: "Suivant" }))
      fireEvent.click(screen.getByRole("button", { name: "Suivant" }))
    }
    saisir("Ou saisir une essence libre", "Pommier maison")
    expect(screen.queryByRole("combobox", { name: "Conduite" }) === null).toBe(enFutaie)
    expect(screen.queryByRole("combobox", { name: "Porte-greffe" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }))
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }))
    // Le récapitulatif dit ce qui part.
    expect(screen.queryByText("Palmette") === null).toBe(enFutaie)
    fireEvent.click(screen.getByRole("button", { name: "Créer la campagne" }))
    await screen.findByRole("button", { name: "Nouvelle campagne" })
    expect(corps).toHaveLength(1)
    expect(corps[0]).toMatchObject({ essenceLibre: "Pommier maison", typePlant, conduite, porteGreffeId: null })
  })

  it("un verger ne se « replante pas après coupe », et chaque rang garde sa variété et sa provenance", async () => {
    const corps = await etapeEssences()
    for (const [i, [rang, variete, provenance, plants]] of [["A", "Williams", "Pépinière A", "7"], ["B", "Conférence", "Pépinière B", "5"]].entries()) {
      fireEvent.click(screen.getByRole("button", { name: i ? "Ajouter un rang" : "Détailler par rang" }))
      const bloc = within(screen.getAllByRole("group", { name: /^Rang / })[i])
      for (const [libelle, valeur] of [["Rang", rang], ["Variété", variete], ["Provenance", provenance], ["Plants *", plants]]) fireEvent.change(bloc.getByLabelText(libelle), { target: { value: valeur } })
    }
    expect(screen.getByText("12 plants en tout")).toBeTruthy()
    // Le nombre et la variété de la campagne viennent des rangs : ils ne se saisissent plus à part.
    expect(screen.queryByText("Nombre total de plants")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }))
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }))
    fireEvent.click(screen.getByRole("button", { name: "Créer la campagne" }))
    await screen.findByRole("button", { name: "Nouvelle campagne" })
    expect(corps[0]).toMatchObject({
      typeFormation: "verger", nature: "boisement", cause: null, nombrePlants: "12", varieteOuProvenance: "Williams, Conférence",
      lignes: [{ rang: "A", variete: "Williams", provenance: "Pépinière A", nombrePlants: 7 }, { rang: "B", variete: "Conférence", provenance: "Pépinière B", nombrePlants: 5 }],
    })
  })

  it("chaque étape s'ouvre à son début, titre annoncé, au retour aussi", async () => {
    const prefill = { step: 1, nom: "Verger fictif", typeFormation: "verger" as const }
    ouvrir(prefill)
    const zone = () => screen.getByRole("heading", { name: /^Étape/ }).parentElement!
    for (const [bouton, titre] of [["Suivant", "Étape 2 sur 5 : localisation"], ["Suivant", "Étape 3 sur 5 : essences et densité"], ["Retour", "Étape 2 sur 5 : localisation"]]) {
      zone().scrollTop = 233
      fireEvent.click(screen.getByRole("button", { name: bouton }))
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: titre })))
      expect(zone().scrollTop).toBe(0)
    }
  })

  it("efface la bulle de l'assistant sur téléphone (FB-H46NTT)", () => {
    const prefill = { step: 5 }
    ouvrir(prefill)
    expect(screen.getByRole("dialog").hasAttribute("data-masque-bulle")).toBe(true)
    expect(screen.getByRole("button", { name: "Créer la campagne" }).className).toContain("w-full")
  })
})
