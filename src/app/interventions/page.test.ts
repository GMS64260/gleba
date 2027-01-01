// @vitest-environment jsdom

import { createElement } from "react"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import InterventionsPage from "./page"
import { createInterventionSchema, updateInterventionSchema } from "@/lib/validations/intervention"
import { refusUtilisation } from "@/lib/tracabilite/utilisation-semences"

const { session, toast } = vi.hoisted(() => ({ session: { user: { id: "ferme-fictive" } }, toast: vi.fn() }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: session }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: async () => true }))

const intervention = {
  id: 41, date: "2026-01-02T00:00:00.000Z", type: "semis", fait: false,
  source: "intervention", utilisationPhyto: "semis_semences_traitees",
  produitPhyto: "Produit fictif", substancesActives: "Substance fictive",
  densiteSemis: 12, uniteDensiteSemis: "kg/ha", intrantNumLot: "LOT-D",
  gpsLat: 0, gpsLng: 0, rpgIlot: "0012", rpgParcelle: "003", rpgCommuneInsee: "2A004",
  dureeMinutes: 15, nbPersonnes: 1,
}
let lignes: unknown[] = []
const fetchMock = vi.fn<typeof fetch>()
const mutations = () => fetchMock.mock.calls.filter(([, init]) => ["POST", "PATCH"].includes(init?.method ?? ""))
const corps = () => JSON.parse(mutations().at(-1)![1]!.body as string)

beforeEach(() => {
  lignes = []
  window.history.replaceState(null, "", "/interventions")
  fetchMock.mockReset().mockImplementation(async (url, init) => {
    if (init?.method) return Response.json({ id: 42 })
    if (String(url).startsWith("/api/interventions?")) return Response.json({ data: lignes, stats: null })
    return Response.json({ data: [] })
  })
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

async function ouvrir() {
  render(createElement(InterventionsPage))
  fireEvent.click(screen.getByRole("button", { name: "Nouvelle intervention" }))
  const dialogue = await screen.findByRole("dialog")
  fireEvent.change(within(dialogue).getByLabelText("Type"), { target: { value: "traitement_phyto" } })
  return dialogue
}
function changer(nom: string, valeur: string) {
  const controle = document.getElementsByName(nom)[0]
  expect(controle, nom).toBeDefined()
  fireEvent.change(controle, { target: { value: valeur } })
}
async function enregistrer(dialogue: HTMLElement) {
  fireEvent.submit(dialogue.querySelector("form")!)
  await waitFor(() => expect(mutations().length).toBeGreaterThan(0))
}

it("le coût de main d’œuvre dit ce qu’il attend, erreur comprise", async () => {
  const dialogue = await ouvrir()
  const textes = () => (document.getElementsByName("coutMainOeuvre")[0].getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent)
  const aide = "Salaires versés. Votre propre temps n’est pas une dépense : la durée suffit. Facture d’un prestataire : saisissez-la dans Comptabilité, avec sa TVA."
  expect(textes()).toEqual([aide])
  changer("dureeMinutes", "15")
  fetchMock.mockResolvedValueOnce(Response.json({ error: "Montant refusé.", champ: "coutMainOeuvre" }, { status: 400 }))
  await enregistrer(dialogue)
  await within(dialogue).findByRole("alert")
  expect(textes()).toEqual(["Montant refusé.", aide])
})

describe("Intervention : saisie des semences et plants traités C/D", () => {
  it("choisit C puis D, envoie les deux corps POST conformes au contrat et change le type", async () => {
    let dialogue = await ouvrir()
    changer("utilisationPhyto", "traitement_semences")
    expect(within(dialogue).getByLabelText("Quantité de semences ou plants traitée")).toBeTruthy()
    expect(within(dialogue).queryByLabelText("Densité de semis")).toBeNull()
    expect(within(dialogue).queryByLabelText("Îlot RPG")).toBeNull()
    changer("produitPhyto", "Produit fictif")
    changer("substancesActives", "Substance fictive")
    changer("quantiteSemences", "25.5")
    changer("uniteQuantiteSemences", "kg")
    changer("intrantNumLot", "LOT-C")
    changer("gpsLat", "43.29512")
    changer("gpsLng", "-0.37079")
    changer("dureeMinutes", "15")
    await enregistrer(dialogue)
    expect(mutations()[0][0]).toBe("/api/interventions")
    expect(mutations()[0][1]?.method).toBe("POST")
    const c = createInterventionSchema.parse(corps())
    expect(c).toMatchObject({
      type: "traitement_phyto", utilisationPhyto: "traitement_semences", substancesActives: "Substance fictive",
      quantiteSemences: 25.5, uniteQuantiteSemences: "kg", intrantNumLot: "LOT-C", gpsLat: 43.29512, gpsLng: -0.37079,
      densiteSemis: null, rpgIlot: null,
    })
    expect(refusUtilisation(c.type, c.utilisationPhyto)).toBeNull()
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())

    fireEvent.click(screen.getByRole("button", { name: "Nouvelle intervention" }))
    dialogue = await screen.findByRole("dialog")
    changer("type", "traitement_phyto")
    changer("utilisationPhyto", "traitement_semences")
    changer("quantiteSemences", "99")
    changer("uniteQuantiteSemences", "kg")
    changer("utilisationPhyto", "semis_semences_traitees")
    expect((within(dialogue).getByLabelText("Type") as HTMLSelectElement).value).toBe("semis")
    expect(within(dialogue).queryByLabelText("Quantité de semences ou plants traitée")).toBeNull()
    changer("produitPhyto", "Produit fictif D")
    changer("substancesActives", "Substance fictive D")
    changer("densiteSemis", "12")
    changer("uniteDensiteSemis", "kg/ha")
    changer("intrantNumLot", "LOT-D")
    changer("rpgIlot", "0012")
    changer("rpgParcelle", "003")
    changer("rpgCommuneInsee", "2A004")
    changer("dureeMinutes", "15")
    await enregistrer(dialogue)
    await waitFor(() => expect(mutations()).toHaveLength(2))
    const d = createInterventionSchema.parse(corps())
    expect(d).toMatchObject({
      type: "semis", utilisationPhyto: "semis_semences_traitees", substancesActives: "Substance fictive D",
      densiteSemis: 12, uniteDensiteSemis: "kg/ha", intrantNumLot: "LOT-D",
      rpgIlot: "0012", rpgParcelle: "003", rpgCommuneInsee: "2A004", quantiteSemences: null,
    })
    expect(refusUtilisation(d.type, d.utilisationPhyto)).toBeNull()
  })

  it.each([
    ["utilisationPhyto", "Type d'utilisation"],
    ["quantiteSemences", "Quantité de semences ou plants traitée"],
    ["gpsLat", "Latitude GPS (WGS84)"],
    ["intrantNumLot", "N° de lot des semences ou plants"],
    ["natureProduit", "Nature du produit"],
  ])("affiche le refus 400 sous %s et garde les valeurs saisies", async (champ, libelle) => {
    const dialogue = await ouvrir()
    changer("utilisationPhyto", "traitement_semences")
    changer("intrantNumLot", "LOT-C")
    fetchMock.mockResolvedValueOnce(Response.json({ error: "Valeur refusée pour cette intervention.", champ }, { status: 400 }))
    await enregistrer(dialogue)
    const erreur = await within(dialogue).findByRole("alert")
    const controle = within(dialogue).getByLabelText(libelle)
    expect(erreur.parentElement).toBe(controle.parentElement)
    expect(controle.getAttribute("aria-describedby")).toBe(erreur.id)
    expect(controle.getAttribute("aria-invalid")).toBe("true")
    expect(erreur.textContent).toBe("Valeur refusée pour cette intervention.")
    expect(document.activeElement).toBe(controle)
    expect((within(dialogue).getByLabelText("N° de lot des semences ou plants") as HTMLInputElement).value).toBe("LOT-C")
    changer("utilisationPhyto", "semis_semences_traitees")
    expect(within(dialogue).queryByRole("alert")).toBeNull()
  })

  it("refuse D sans densité puis sans unité sous le champ concerné, sans envoyer de requête", async () => {
    const dialogue = await ouvrir()
    changer("utilisationPhyto", "semis_semences_traitees")
    fireEvent.submit(dialogue.querySelector("form")!)
    let erreur = await within(dialogue).findByRole("alert")
    expect(erreur.textContent).toBe("Renseignez une densité de semis supérieure à zéro.")
    expect(erreur.parentElement).toBe(within(dialogue).getByLabelText("Densité de semis").parentElement)
    expect(mutations()).toHaveLength(0)
    changer("densiteSemis", "12")
    fireEvent.submit(dialogue.querySelector("form")!)
    erreur = await within(dialogue).findByRole("alert")
    expect(erreur.textContent).toBe("Renseignez l’unité de la densité de semis.")
    expect(erreur.parentElement).toBe(within(dialogue).getByLabelText("Unité de la densité de semis").parentElement)
    expect(mutations()).toHaveLength(0)
  })

  it("recharge D en édition et conserve les coordonnées zéro et la référence RPG dans le PATCH", async () => {
    lignes = [intervention]
    render(createElement(InterventionsPage))
    fireEvent.click(await screen.findByTitle("Modifier"))
    const dialogue = await screen.findByRole("dialog")
    expect((within(dialogue).getByLabelText("Type d'utilisation") as HTMLSelectElement).value).toBe("semis_semences_traitees")
    expect((within(dialogue).getByLabelText("Latitude GPS (WGS84)") as HTMLInputElement).value).toBe("0")
    changer("densiteSemis", "15")
    await enregistrer(dialogue)
    expect(mutations()[0][1]?.method).toBe("PATCH")
    expect(updateInterventionSchema.parse(corps())).toMatchObject({
      id: 41, type: "semis", utilisationPhyto: "semis_semences_traitees", densiteSemis: 15,
      uniteDensiteSemis: "kg/ha", substancesActives: "Substance fictive", intrantNumLot: "LOT-D",
      gpsLat: 0, gpsLng: 0, rpgIlot: "0012", rpgParcelle: "003", rpgCommuneInsee: "2A004",
    })
  })

  it.each([false, true])("préserve la substance historique en corrigeant les seules notes d’un traitement de surface (réalisé : %s)", async (fait) => {
    lignes = [{
      ...intervention, type: "traitement_phyto", fait, utilisationPhyto: null,
      substancesActives: "Substance historique saisie", notes: "Note initiale",
      densiteSemis: null, uniteDensiteSemis: null,
    }]
    render(createElement(InterventionsPage))
    fireEvent.click(await screen.findByTitle("Modifier"))
    const dialogue = await screen.findByRole("dialog")
    expect((within(dialogue).getByLabelText("Type d'utilisation") as HTMLSelectElement).value).toBe("")
    expect(within(dialogue).queryByLabelText("Substances actives")).toBeNull()
    changer("notes", "Note corrigée")
    if (fait) {
      fireEvent.change(within(dialogue).getByLabelText("Motif de la rectification *"), { target: { value: "Correction des notes" } })
    }
    await enregistrer(dialogue)
    expect(mutations()[0][1]?.method).toBe("PATCH")
    expect(updateInterventionSchema.parse(corps())).toMatchObject({
      id: 41, type: "traitement_phyto", utilisationPhyto: null, notes: "Note corrigée",
    })
    if (fait) expect(corps().motif).toBe("Correction des notes")
    // Le contrôle masqué ne doit pas écraser la substance conservée par l’API.
    expect(corps()).not.toHaveProperty("substancesActives")
  })

  it("efface les champs C/D du corps si le type devient incompatible et conserve plantation pour D", async () => {
    const dialogue = await ouvrir()
    changer("type", "plantation")
    changer("utilisationPhyto", "semis_semences_traitees")
    expect((within(dialogue).getByLabelText("Type") as HTMLSelectElement).value).toBe("plantation")
    changer("substancesActives", "Substance fictive")
    changer("densiteSemis", "12")
    changer("uniteDensiteSemis", "kg/ha")
    changer("type", "arrosage")
    expect(within(dialogue).queryByLabelText("Type d'utilisation")).toBeNull()
    await enregistrer(dialogue)
    expect(corps()).toMatchObject({ type: "arrosage", utilisationPhyto: null, substancesActives: null, densiteSemis: null, gpsLat: null })
  })
})

// D366 — le bouclier d'une observation de santé du verger ouvre une fiche
// préremplie : l'arbre lié doit s'y voir et pouvoir se corriger.
describe("Intervention déclenchée depuis une observation du verger", () => {
  beforeEach(() => {
    const prefill = new URLSearchParams({
      type: "traitement_phyto", arbreId: "7", cible: "Tavelure fictive",
      justification: "Observation #12 — Tavelure fictive", observationLieeId: "12",
    })
    window.history.replaceState(null, "", `/interventions?prefill=${encodeURIComponent(prefill.toString())}`)
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) => String(url) === "/api/arbres"
      ? Response.json([{ id: 7, nom: "Pommier fictif" }, { id: 8, nom: "Poirier fictif" }])
      : base(url, init))
  })

  it("montre l'arbre prérempli, le laisse corriger et envoie le choix avec l'observation", async () => {
    render(createElement(InterventionsPage))
    const dialogue = await screen.findByRole("dialog")
    expect(within(dialogue).getByText("🔗 Lié à l'observation santé #12")).toBeTruthy()
    const arbre = within(dialogue).getByLabelText("Arbre") as HTMLSelectElement
    await waitFor(() => expect(arbre.selectedOptions[0]?.textContent).toBe("Pommier fictif"))
    fireEvent.change(arbre, { target: { value: "8" } })
    await enregistrer(dialogue)
    expect(corps()).toMatchObject({ arbreId: 8, observationLieeId: 12, cibleTraitement: "Tavelure fictive" })
  })
})

describe("Intervention : planche déduite de la culture (D351)", () => {
  const charger = () => fetchMock.mockImplementation(async (url, init) => {
    if (init?.method) return Response.json({ id: 42 })
    const u = String(url)
    if (u.startsWith("/api/interventions?")) return Response.json({ data: [], stats: null })
    if (u.startsWith("/api/cultures")) return Response.json({ data: [
      { id: 1, especeId: "Carotte", plancheId: "pl-a", planche: { id: "pl-a", nom: "A1" } },
      { id: 2, especeId: "Poireau", plancheId: "pl-b", planche: { id: "pl-b", nom: "B1" } },
    ] })
    if (u.startsWith("/api/planches")) return Response.json({ data: [
      { id: "pl-a", nom: "A1" }, { id: "pl-b", nom: "B1" }, { id: "pl-c", nom: "C1" },
    ] })
    return Response.json({ data: [] })
  })
  const planche = () => (document.getElementsByName("plancheId")[0] as HTMLSelectElement).value

  it("suit la nouvelle culture tant que la planche n'a pas été choisie à la main", async () => {
    charger()
    await ouvrir()
    await waitFor(() => expect(document.querySelector('[name="cultureId"] option[value="2"]')).not.toBeNull())
    changer("cultureId", "1")
    await waitFor(() => expect(planche()).toBe("pl-a"))
    changer("cultureId", "2")
    await waitFor(() => expect(planche()).toBe("pl-b"))
  })

  it("garde une planche choisie à la main quand la culture change", async () => {
    charger()
    await ouvrir()
    await waitFor(() => expect(document.querySelector('[name="cultureId"] option[value="2"]')).not.toBeNull())
    changer("cultureId", "1")
    await waitFor(() => expect(planche()).toBe("pl-a"))
    changer("plancheId", "pl-c")
    changer("cultureId", "2")
    await waitFor(() => expect((document.getElementsByName("cultureId")[0] as HTMLSelectElement).value).toBe("2"))
    expect(planche()).toBe("pl-c")
    // Fiche du 2027-01-01 : le désaccord se dit avant l'envoi, et s'efface une fois la planche choisie.
    expect(document.body.textContent).toContain("Cette culture est sur la planche « B1 »")
    changer("plancheId", "pl-b")
    await waitFor(() => expect(document.body.textContent).not.toContain("Cette culture est sur la planche"))
  })
})

describe("Intervention : décimales à la virgule (D362)", () => {
  it("envoie 2.5 pour une dose saisie « 2,50 », lit le coût à la virgule et laisse le total au serveur", async () => {
    const dialogue = await ouvrir()
    const dose = document.getElementsByName("doseAppliquee")[0] as HTMLInputElement
    expect(dose.type).toBe("text")
    expect(dose.inputMode).toBe("decimal")
    changer("doseAppliquee", "2,50")
    changer("surfaceTraitee", "20")
    changer("coutMainOeuvre", "1,25")
    await enregistrer(dialogue)
    expect(corps()).toMatchObject({ doseAppliquee: "2.5", surfaceTraitee: "20", coutMainOeuvre: 1.25 })
    expect(corps()).not.toHaveProperty("coutTotal")
  })
})

describe("Interventions : période, année et détail au clavier", () => {
  const lectures = () => fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.startsWith("/api/interventions?")).map((u) => new URL(u, "http://localhost").searchParams)

  it("choisir une année remplace la période saisie (FB-VCOODJ)", async () => {
    render(createElement(InterventionsPage))
    fireEvent.change(await screen.findByLabelText("Du"), { target: { value: "2026-12-19" } })
    fireEvent.change(screen.getByLabelText("Au"), { target: { value: "2026-12-31" } })
    await waitFor(() => expect(lectures().at(-1)!.get("dateTo")).toBe("2026-12-31"))
    expect(screen.getByText(/Dates saisies : elles remplacent l'année/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText("Année affichée"), { target: { value: "2025" } })
    await waitFor(() => expect(lectures().at(-1)!.get("annee") ?? lectures().at(-1)!.get("year")).toBe("2025"))
    expect(lectures().at(-1)!.get("dateFrom")).toBeNull()
    expect(screen.getByLabelText<HTMLInputElement>("Du").value).toBe("")
    expect(screen.queryByText(/Dates saisies/)).toBeNull()
  })

  it("une année en cours de frappe n'est pas demandée, et la dernière demande gagne (suites de FB-VCOODJ)", async () => {
    const habituel = fetchMock.getMockImplementation()!
    let repondreAncienne!: (r: Response) => void
    fetchMock.mockImplementation(async (url, init) => {
      const demande = new URL(String(url), "http://localhost")
      if (demande.pathname !== "/api/interventions") return habituel(url, init)
      const du = demande.searchParams.get("dateFrom")
      if (!du) return new Promise<Response>((ok) => { repondreAncienne = ok })
      return Response.json({ data: [{ ...intervention, id: 88, date: "2026-12-20T00:00:00.000Z" }], stats: null })
    })
    render(createElement(InterventionsPage))
    const champ = await screen.findByLabelText("Du")
    await waitFor(() => expect(lectures()).toHaveLength(1))
    // Au clavier, le champ prend les valeurs des années 2, 20 et 202 avant 2026.
    for (const saisie of ["0002-12-19", "0020-12-19", "0202-12-19", "2026-12-19"]) fireEvent.change(champ, { target: { value: saisie } })
    expect(await screen.findByText("20/12/2026")).toBeTruthy()
    expect(lectures().map((l) => l.get("dateFrom"))).toEqual([null, "2026-12-19"])
    await act(async () => { repondreAncienne(Response.json({ data: [{ ...intervention, id: 89, date: "2026-03-05T00:00:00.000Z" }], stats: null })) })
    expect(screen.queryByText("05/03/2026")).toBeNull()
    expect(screen.getByText("20/12/2026")).toBeTruthy()
  })

  it("une liste non chargée ne se présente pas comme vide", async () => {
    const habituel = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, init) => String(url).startsWith("/api/interventions?") ? Response.json({ error: "Erreur serveur" }, { status: 500 }) : habituel(url, init))
    render(createElement(InterventionsPage))
    expect((await screen.findByRole("alert")).textContent).toContain("Impossible de charger les interventions")
    expect(screen.queryByText("Aucune intervention trouvée")).toBeNull()
  })

  it("le détail s'ouvre par un bouton nommé, atteint au clavier (FB-Y82UNE)", async () => {
    lignes = [{ ...intervention, id: 77, type: "irrigation", fait: true, notes: "Note fictive", description: null, cultureId: null, cultureNom: "Carotte", plancheNom: null, produitPhyto: null }]
    render(createElement(InterventionsPage))
    const bouton = await screen.findByRole("button", { name: /^Détail : .*Carotte/ })
    expect(bouton.getAttribute("aria-expanded")).toBe("false")
    expect(screen.queryByText("Note fictive")).toBeNull()
    fireEvent.click(bouton)
    expect(bouton.getAttribute("aria-expanded")).toBe("true")
    expect(await screen.findByText("Note fictive")).toBeTruthy()
    fireEvent.click(bouton)
    expect(bouton.getAttribute("aria-expanded")).toBe("false")
  })

  // Fiche du 2026-12-31 : « Marquer fait » partait sans la version de la ligne, et redatait une intervention faite ailleurs.
  it("« Marquer fait » part avec la version de la ligne ; modifiée ailleurs, la liste est relue sans rien imposer", async () => {
    lignes = [{ ...intervention, id: 78, version: 2 }]
    render(createElement(InterventionsPage))
    const marquer = await screen.findByRole("button", { name: /^Marquer comme fait : / })
    const autres = fetchMock.getMockImplementation()!
    const envois: Array<Record<string, unknown>> = []
    let lectures = 0
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (url, init) => {
      if (init?.method === "PATCH") {
        envois.push(JSON.parse(String(init.body)))
        return Response.json({ error: "Intervention : cette fiche a été modifiée depuis son ouverture. Rien n'a été enregistré.", code: "MODIFIE_AILLEURS", versionActuelle: 3 }, { status: 409 })
      }
      if (!init?.method && String(url).startsWith("/api/interventions")) lectures++
      return autres(url, init)
    }))
    fireEvent.click(marquer)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Intervention modifiée ailleurs" })))
    expect(envois).toEqual([expect.objectContaining({ id: 78, fait: true, versionLue: 2 })])
    await waitFor(() => expect(lectures).toBeGreaterThan(0))
  })

  it("un refus de supprimer dit pourquoi, et nomme la ligne", async () => {
    lignes = [{ ...intervention, id: 77, fait: true }]
    render(createElement(InterventionsPage))
    const suppression = await screen.findByRole("button", { name: /^Supprimer : .*02\/01\/2026/ })
    const autres = fetchMock.getMockImplementation()!
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (url, init) => (init?.method === "DELETE" ? Response.json({ error: "Cette intervention a consommé un lot." }, { status: 409 }) : autres(url, init))))
    fireEvent.click(suppression)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Suppression impossible", description: "Cette intervention a consommé un lot." })))
  })
})
