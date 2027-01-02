// @vitest-environment jsdom

import { createElement } from "react"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import TourneePage from "./page"
import { vueConsigne } from "@/lib/elevage/consigne-tournee"
import { ContexteDroitEcriture } from "@/components/exploitation/ZoneSaisie"
import { ajouterOperation, lireFile, synchroniserOperations, type OperationTournee } from "@/lib/elevage/offline-tournee"
import type { TacheTournee } from "@/lib/elevage/offline-tournee"

vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null }))
const toast = vi.hoisted(() => vi.fn())
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "u1" } }, status: "authenticated" }) }))
vi.mock("@/lib/elevage/offline-tournee", () => ({
  ajouterOperation: vi.fn(),
  oublierAutreActeur: vi.fn().mockResolvedValue(undefined),
  lireFile: vi.fn().mockResolvedValue([]),
  lireTachesCachees: vi.fn().mockResolvedValue([]),
  sauverTaches: vi.fn().mockResolvedValue(undefined),
  sansTachesEnFile: (taches: unknown[]) => taches,
  synchroniserOperations: vi.fn().mockResolvedValue({ envoyees: 0, restantes: 0, rejetees: 0 }),
}))

const fetchMock = vi.fn<typeof fetch>()
let taches: TacheTournee[] = []
const creations = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")

beforeEach(() => {
  taches = []
  // Radix fait défiler l'option active ; jsdom n'implémente pas cette méthode.
  Element.prototype.scrollIntoView = vi.fn()
  fetchMock.mockReset().mockImplementation(async (url, init) => {
    if (init?.method === "POST") {
      const data = { ...JSON.parse(init.body as string), id: "tache-fictive" }
      taches = [data]
      return Response.json({ data }, { status: 201 })
    }
    if (String(url).startsWith("/api/elevage/tournee?")) return Response.json({ data: taches })
    if (String(url).startsWith("/api/elevage/agenda?")) return Response.json({ echeances: [] })
    if (url === "/api/elevage/lots") return Response.json({ data: [{ id: 41, nom: "Lot fictif" }] })
    if (String(url).startsWith("/api/elevage/animaux?")) return Response.json({ data: [{ id: 42, nom: "Animal fictif", identifiant: "TEST-42" }] })
    if (String(url).startsWith("/api/elevage/scan?")) return Response.json({ data: { id: 42, nom: "Animal fictif", identifiant: "TEST-42", especeAnimale: { nom: "Ovin" } } })
    throw new Error(`Requête inattendue : ${url}`)
  })
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(Element.prototype, "scrollIntoView")
})

async function ouvrir() {
  render(createElement(TourneePage))
  fireEvent.click(screen.getByRole("button", { name: "Nouvelle tâche" }))
  return screen.findByRole("dialog", { name: "Nouvelle tâche terrain" })
}

async function options(nom: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: nom }), { key: "ArrowDown" })
  return within(await screen.findByRole("listbox"))
}

async function choisir(nom: string, valeur: string) {
  const liste = await options(nom)
  fireEvent.click(liste.getByRole("option", { name: valeur }))
}

async function enregistrer(dialogue: HTMLElement) {
  fireEvent.click(within(dialogue).getByRole("button", { name: "Créer" }))
  await waitFor(() => expect(creations()).toHaveLength(1))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  expect(creations()[0][0]).toBe("/api/elevage/taches-terrain")
  return JSON.parse(creations()[0][1]!.body as string)
}

describe("Tournée : formulaire accessible et libellés français", () => {
  it("nomme les champs, décrit la récurrence et nomme Lot puis Animal selon la cible", async () => {
    const dialogue = await ouvrir()
    const formulaire = within(dialogue)
    for (const nom of ["Titre", "Description", "Première échéance", "Récurrence en jours"]) {
      expect(formulaire.getByLabelText(nom)).toBeTruthy()
    }
    for (const nom of ["Catégorie", "Priorité", "Cible"]) {
      expect(formulaire.getByRole("combobox", { name: nom })).toBeTruthy()
    }
    const recurrence = formulaire.getByLabelText("Récurrence en jours")
    const aide = formulaire.getByText("Vide = une seule fois")
    expect(aide.id).not.toBe("")
    expect(recurrence.getAttribute("aria-describedby")?.split(" ")).toContain(aide.id)

    await choisir("Cible", "Un lot")
    expect(formulaire.getByRole("combobox", { name: "Lot" })).toBeTruthy()
    await choisir("Lot", "Lot fictif")
    await choisir("Cible", "Un animal")
    expect(formulaire.queryByRole("combobox", { name: "Lot" })).toBeNull()
    expect(formulaire.getByRole("combobox", { name: "Animal" })).toBeTruthy()
    expect((formulaire.getByRole("button", { name: "Créer" }) as HTMLButtonElement).disabled).toBe(true)
    await choisir("Animal", "Animal fictif · TEST-42")
    fireEvent.change(formulaire.getByLabelText("Titre"), { target: { value: "Contrôle fictif" } })
    const corps = await enregistrer(dialogue)
    expect(corps).toMatchObject({ animalId: 42, lotId: null, categorie: "controle", priorite: "normale" })
  })

  it.each([["Pâturage", "paturage"], ["Contrôle", "controle"]])("affiche %s et les priorités françaises sans changer la valeur POST %s", async (libelle, valeur) => {
    const dialogue = await ouvrir()
    const categories = await options("Catégorie")
    expect(categories.getAllByRole("option").map(option => option.textContent)).toEqual([
      "Alimentation", "Traite", "Soin", "Reproduction", "Pâturage", "Contrôle", "Autre",
    ])
    fireEvent.click(categories.getByRole("option", { name: libelle }))
    const priorites = await options("Priorité")
    expect(priorites.getAllByRole("option").map(option => option.textContent)).toEqual(["Basse", "Normale", "Haute", "Urgente"])
    fireEvent.click(priorites.getByRole("option", { name: "Haute" }))
    const formulaire = within(dialogue)
    expect(formulaire.getByRole("combobox", { name: "Cible" }).textContent).toContain("Toute l’exploitation")
    fireEvent.change(formulaire.getByLabelText("Titre"), { target: { value: "Tâche fictive" } })
    fireEvent.change(formulaire.getByLabelText("Récurrence en jours"), { target: { value: "7" } })
    const corps = await enregistrer(dialogue)
    expect(corps).toMatchObject({ categorie: valeur, priorite: "haute", recurrenceJours: 7, animalId: null, lotId: null })
    expect(corps).not.toHaveProperty("cible")
    expect(corps).not.toHaveProperty("cibleId")
    const titre = await screen.findByText("Tâche fictive")
    expect(titre.parentElement?.textContent).toContain(libelle)
    expect(screen.getByText("Haute")).toBeTruthy()
  })

  it("conserve les associations après correction du titre obligatoire et réouverture du formulaire", async () => {
    const dialogue = await ouvrir()
    const formulaire = within(dialogue)
    const titre = formulaire.getByLabelText("Titre") as HTMLInputElement
    const invalide = vi.fn()
    titre.addEventListener("invalid", invalide)
    fireEvent.click(formulaire.getByRole("button", { name: "Créer" }))
    expect(titre.validity.valueMissing).toBe(true)
    expect(invalide).toHaveBeenCalled()
    expect(creations()).toHaveLength(0)
    expect(screen.getByRole("dialog", { name: "Nouvelle tâche terrain" })).toBe(dialogue)

    fireEvent.change(titre, { target: { value: "Contrôle fictif corrigé" } })
    fireEvent.change(formulaire.getByLabelText("Description"), { target: { value: "Description fictive corrigée" } })
    fireEvent.change(formulaire.getByLabelText("Première échéance"), { target: { value: "2026-12-01T09:30" } })
    expect(titre.validity.valid).toBe(true)
    const corps = await enregistrer(dialogue)
    expect(corps).toMatchObject({ titre: "Contrôle fictif corrigé", description: "Description fictive corrigée", prochaineEcheance: new Date("2026-12-01T09:30").toISOString() })

    fireEvent.click(screen.getByRole("button", { name: "Nouvelle tâche" }))
    const rouvert = within(await screen.findByRole("dialog", { name: "Nouvelle tâche terrain" }))
    expect(rouvert.getByLabelText("Titre").id).toBe(titre.id)
    for (const nom of ["Description", "Première échéance", "Récurrence en jours"]) {
      expect(rouvert.getByLabelText(nom)).toBeTruthy()
    }
    for (const nom of ["Catégorie", "Priorité", "Cible"]) {
      expect(rouvert.getByRole("combobox", { name: nom })).toBeTruthy()
    }
  })

  it("nomme le champ de boucle et le bouton de recherche par scan", async () => {
    render(createElement(TourneePage))
    const champ = screen.getByRole("textbox", { name: "N° de boucle / RFID" })
    expect(screen.getByLabelText("N° de boucle / RFID")).toBe(champ)
    fireEvent.change(champ, { target: { value: "TEST-42" } })
    fireEvent.click(screen.getByRole("button", { name: "Rechercher l’animal" }))
    expect(await screen.findByRole("link", { name: "Animal fictif · TEST-42 · Ovin" })).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledWith("/api/elevage/scan?code=TEST-42")
  })
})

describe("Tournée : « Fait » dit ce que le serveur a répondu (FB-MEN7W7)", () => {
  const TACHE = { id: "t1", titre: "Contrôle fictif", description: null, categorie: "controle", priorite: "normale", animalId: null, lotId: null, prochaineEcheance: "2026-12-26T08:00:00.000Z", recurrenceJours: null }
  /** Appuie sur « Fait » ; l'opération partie est rendue par `ajouterOperation`. */
  async function faire(suite: (op: OperationTournee) => { refus?: string; enFile?: boolean; attente?: { statut: number; message: string } }) {
    taches = [TACHE]
    let op!: OperationTournee
    vi.mocked(ajouterOperation).mockImplementation(async (o) => { op = o; return true })
    render(createElement(TourneePage))
    const bouton = await screen.findByRole("button", { name: /^Fait : Contrôle fictif/ })
    vi.mocked(synchroniserOperations).mockImplementation(async () => {
      const { refus, enFile, attente } = suite(op)
      if (enFile) return { envoyees: 0, restantes: 1, rejetees: 0, ...(attente ? { attente } : {}) }
      return refus ? { envoyees: 0, restantes: 0, rejetees: 1, refus: [{ clientOperationId: op.clientOperationId, message: refus }] } : { envoyees: 1, restantes: 0, rejetees: 0 }
    })
    vi.mocked(lireFile).mockImplementation(async () => (op && suite(op).enFile ? [op] : []))
    toast.mockClear()
    fireEvent.click(bouton)
    await waitFor(() => expect(toast).toHaveBeenCalled())
    return toast.mock.calls.map(([t]) => t)
  }
  afterEach(() => {
    vi.mocked(synchroniserOperations).mockReset().mockResolvedValue({ envoyees: 0, restantes: 0, rejetees: 0 })
    vi.mocked(lireFile).mockReset().mockResolvedValue([])
  })

  // Fiche du 2026-12-31 : l'acquittement dit la consigne lue, et le refus d'une consigne modifiée s'annonce.
  it("« Fait » emporte ce que la consigne disait ; modifiée au bureau, le refus la nomme", async () => {
    let partie!: OperationTournee
    const refus = "Cette consigne a été modifiée depuis que vous l’avez cochée : elle demande maintenant « Cuve sud ». Rien n’est validé, elle reste à faire. Vérifiez la tournée avant de la cocher à nouveau."
    const annonces = await faire((op) => { partie = op; return { refus } })
    expect(partie.vu).toBe(vueConsigne(TACHE))
    expect(annonces).toEqual([expect.objectContaining({ variant: "destructive", title: "Tâche non enregistrée", description: refus })])
  })

  it("un refus n'est pas suivi d'un succès, et donne la raison du serveur", async () => {
    const annonces = await faire(() => ({ refus: "Votre rôle dans cette exploitation ne permet pas de modifier les données." }))
    expect(annonces).toEqual([expect.objectContaining({ variant: "destructive", title: "Tâche non enregistrée", description: "Votre rôle dans cette exploitation ne permet pas de modifier les données." })])
  })

  it("une tâche encore en file n'est pas annoncée acquittée", async () => {
    expect(await faire(() => ({ enFile: true }))).toEqual([expect.objectContaining({ title: "Tâche conservée, pas encore envoyée" })])
  })

  it.each([
    [401, "Non authentifié", /session a expiré/],
    [403, "Votre abonnement est à régler.", /abonnement est à régler/],
    [500, "Erreur interne", /ne l’a pas enregistrée/],
  ])("en file après une réponse %i, la raison est la bonne", async (statut, message, attendu) => {
    const annonces = await faire(() => ({ enFile: true, attente: { statut, message } }))
    expect(annonces).toEqual([expect.objectContaining({ title: "Tâche conservée, pas encore envoyée", description: expect.stringMatching(attendu) })])
  })

  it("le refus reçu par l'envoi d'une autre tâche n'est pas suivi d'un succès", async () => {
    taches = [TACHE, { ...TACHE, id: "t2", titre: "Seconde tâche fictive" }]
    const ops: OperationTournee[] = []
    vi.mocked(ajouterOperation).mockImplementation(async (o) => { ops.push(o); return true })
    render(createElement(TourneePage))
    const boutons = await screen.findAllByRole("button", { name: /^Fait : / })
    // Le premier envoi emporte les deux tâches et reçoit le refus de la seconde ; le suivant trouve la file vide.
    let finir!: () => void
    const premier = new Promise<void>((r) => { finir = r })
    let finirSecond!: () => void
    const second = new Promise<void>((r) => { finirSecond = r })
    vi.mocked(synchroniserOperations)
      .mockImplementationOnce(async () => { await premier; return { envoyees: 1, restantes: 0, rejetees: 1, refus: [{ clientOperationId: ops[1].clientOperationId, message: "Cette tâche a été supprimée" }] } })
      .mockImplementationOnce(async () => { await second; return { envoyees: 0, restantes: 0, rejetees: 0 } })
    toast.mockClear()
    boutons.forEach((b) => fireEvent.click(b))
    await waitFor(() => expect(ops).toHaveLength(2))
    const lectures = vi.mocked(lireFile).mock.calls.length
    await act(async () => { finir() })
    await act(async () => { finirSecond() })
    await waitFor(() => expect(vi.mocked(lireFile).mock.calls.length).toBeGreaterThanOrEqual(lectures + 2))
    expect(toast.mock.calls.map(([t]) => t)).toEqual([expect.objectContaining({ title: "Tâche non enregistrée", description: "Cette tâche a été supprimée" })])
  })

  it("une tâche partie est annoncée acquittée", async () => {
    expect(await faire(() => ({}))).toEqual([{ title: "Tâche acquittée" }])
  })

  it("en consultation, la tâche se lit sans bouton « Fait »", async () => {
    taches = [TACHE]
    render(createElement(ContexteDroitEcriture.Provider, { value: false }, createElement(TourneePage)))
    expect(await screen.findByText("Contrôle fictif")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /^Fait/ })).toBeNull()
  })
})

describe("Tournée : l'animal visé et l'animal cherché", () => {
  const champ = () => screen.getByRole<HTMLInputElement>("textbox", { name: "N° de boucle / RFID" })
  const chercher = (numero: string) => {
    fireEvent.change(champ(), { target: { value: numero } })
    fireEvent.click(screen.getByRole("button", { name: "Rechercher l’animal" }))
  }
  const surScan = (repondre: (url: string) => Promise<Response>) => {
    const autres = fetchMock.getMockImplementation()!
    vi.stubGlobal("fetch", vi.fn<typeof fetch>((url, init) => (String(url).startsWith("/api/elevage/scan?") ? repondre(String(url)) : autres(url, init))))
  }
  const trouve = (nom: string) => Response.json({ data: { id: 42, nom, identifiant: null, especeAnimale: { nom: "Ovin" } } })

  it("après une coupure, le numéro saisi n'ouvre plus la fiche de l'animal d'avant (FB-9Z6PIX)", async () => {
    let coupure = false
    surScan(async () => { if (coupure) throw new TypeError("réseau"); return trouve("Première") })
    render(createElement(TourneePage))
    chercher("TEST-1")
    expect(await screen.findByRole("link", { name: /Première/ })).toBeTruthy()
    coupure = true
    chercher("TEST-2")
    expect(await screen.findByText(/Recherche impossible pour le moment/)).toBeTruthy()
    expect(screen.queryByRole("link", { name: /Première/ })).toBeNull()
  })

  it("une réponse en retard ne remplace pas la recherche suivante, et un numéro inconnu le dit", async () => {
    let premiere!: (r: Response) => void
    surScan(async (url) => (url.endsWith("LENT") ? new Promise<Response>((r) => { premiere = r }) : Response.json({ error: "introuvable" }, { status: 404 })))
    render(createElement(TourneePage))
    chercher("LENT")
    expect(premiere).toBeTypeOf("function")
    chercher("INCONNU")
    expect(await screen.findByText("Aucun animal ne porte le numéro INCONNU.")).toBeTruthy()
    await act(async () => { premiere(trouve("Trop tard")) })
    expect(screen.getByText("Aucun animal ne porte le numéro INCONNU.")).toBeTruthy()
    expect(screen.queryByText(/Trop tard/)).toBeNull()
  })

  it("deux tâches de même titre se distinguent par leur animal, bouton compris (FB-06KCK4)", async () => {
    const tache = (id: string, plus: object) => ({ id, titre: "Vérifier l'abreuvoir", description: null, categorie: "controle", priorite: "normale", animalId: null, lotId: null, prochaineEcheance: "2026-12-26T09:00:00Z", recurrenceJours: null, ...plus })
    taches = [tache("a", { animalId: 1, cible: "Brune · FR-0001" }), tache("b", { animalId: 2 }), tache("c", {})]
    render(createElement(TourneePage))
    expect(await screen.findByRole("button", { name: "Fait : Vérifier l'abreuvoir, Brune · FR-0001" })).toBeTruthy()
    // Gardée hors connexion par une version plus ancienne : au moins le numéro.
    expect(screen.getByRole("button", { name: "Fait : Vérifier l'abreuvoir, Animal #2" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Fait : Vérifier l'abreuvoir, Toute l’exploitation" })).toBeTruthy()
  })

  it("une création coupée le dit et garde la saisie ; les listes se relisent au retour du réseau", async () => {
    const dialogue = await ouvrir()
    fireEvent.change(within(dialogue).getByLabelText("Titre"), { target: { value: "Contrôle fictif" } })
    const autres = fetchMock.getMockImplementation()!
    const appels: string[] = []
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (url, init) => { appels.push(String(url)); if (init?.method === "POST") throw new TypeError("réseau"); return autres(url, init) }))
    fireEvent.click(within(dialogue).getByRole("button", { name: "Créer" }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Connexion interrompue" })))
    expect(within(dialogue).getByLabelText<HTMLInputElement>("Titre").value).toBe("Contrôle fictif")
    appels.length = 0
    window.dispatchEvent(new Event("online"))
    await waitFor(() => expect(appels).toContain("/api/elevage/lots"))
  })
})
