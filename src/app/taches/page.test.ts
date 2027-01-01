// @vitest-environment jsdom

import * as React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ toast: vi.fn(), params: new URLSearchParams() }))
vi.mock("next/navigation", () => ({ useSearchParams: () => m.params }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }), toast: m.toast }))

import TachesPage from "./page"

const tache = (id: number, type: string, especeNom: string) => ({
  id, type, especeId: especeNom, especeNom, varieteId: null, plancheId: "P1",
  date: new Date().toISOString(), fait: false, couleur: null, unite: "kg", retardJours: 0,
})
const taches = (partiel: Record<string, unknown> = {}) => ({
  semis: [], plantations: [], recoltes: [], irrigation: [], irrigationHorsTournee: [],
  stats: { semisPrevus: 0, semisFaits: 0, plantationsPrevues: 0, plantationsFaites: 0, recoltesPrevues: 0, recoltesFaites: 0, aIrriguer: 0 },
  ...partiel,
})

let lecture: () => Response
let creer: () => Response
let marquer: () => Response
let recoltesCreees: number

beforeEach(() => {
  vi.clearAllMocks()
  recoltesCreees = 0
  lecture = () => Response.json(taches())
  creer = () => Response.json({ id: 1 }, { status: 201 })
  marquer = () => Response.json({ id: 9 })
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.startsWith("/api/taches?")) return lecture()
    if (url === "/api/recoltes") { recoltesCreees += 1; return creer() }
    if (url.startsWith("/api/cultures/")) return marquer()
    throw new Error(`Requête inattendue : ${url}`)
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const cliquer = async (nom: RegExp | string) => fireEvent.click(await screen.findByRole("button", { name: nom }))
const panne = () => Response.json({ error: "Erreur" }, { status: 500 })

describe("Tâches : lecture en échec", () => {
  it("ne garde pas les tâches de cette semaine sous le titre de la suivante", async () => {
    lecture = () => Response.json(taches({ semis: [tache(1, "semis", "Radis")] }))
    render(React.createElement(TachesPage))
    await screen.findByText("Radis")

    lecture = panne
    await cliquer("Semaine suivante")
    expect((await screen.findByRole("alert")).textContent).toContain("n'ont pas pu être lues")
    expect(screen.queryByText("Radis")).toBeNull()

    lecture = () => Response.json(taches({ semis: [tache(2, "semis", "Navet")] }))
    await cliquer("Réessayer")
    expect(await screen.findByText("Navet")).toBeTruthy()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("n'annonce pas « aucune planche à arroser » pour une semaine où l'arrosage n'est pas calculé", async () => {
    render(React.createElement(TachesPage))
    expect(await screen.findByText(/Aucune planche à arroser aujourd'hui/)).toBeTruthy()
    await cliquer("Semaine suivante")
    expect(await screen.findByText(/L'arrosage se calcule jour par jour/)).toBeTruthy()
    expect(screen.queryByText(/Aucune planche à arroser aujourd'hui/)).toBeNull()
  })
})

describe("Tâches : récolte notée", () => {
  const noterTomate = async () => {
    lecture = () => Response.json(taches({ recoltes: [tache(9, "recolte", "Tomate")] }))
    render(React.createElement(TachesPage))
    await screen.findByText("Tomate")
    await cliquer(/Noter/)
    fireEvent.change(await screen.findByLabelText("Quantité récoltée"), { target: { value: "4,5" } })
    await cliquer("Enregistrer la récolte")
  }
  // Un seul message tient à l'écran : c'est le dernier envoyé qui se lit.
  const dernierMessage = (title: string) => waitFor(() => expect(m.toast).toHaveBeenLastCalledWith(expect.objectContaining({ title })))

  it("connexion perdue ensuite : la quantité est dite enregistrée et n'est pas redemandée", async () => {
    const coupure = () => { throw new TypeError("Failed to fetch") }
    marquer = () => { lecture = coupure; return coupure() }
    await noterTomate()

    expect(await screen.findByText("Tout fait ✓ (1)")).toBeTruthy()
    await dernierMessage("Récolte enregistrée mais statut non mis à jour")
    expect(screen.queryByLabelText("Quantité récoltée")).toBeNull()
    expect(recoltesCreees).toBe(1)
  })

  // Fiche du 2026-12-31 : Entrée ne passe pas par le bouton grisé. Pressée deux fois avant la
  // première réponse, elle enregistrait deux lots de 2,5 kg.
  it("deux pressions sur Entrée pendant l'envoi n'enregistrent qu'une récolte", async () => {
    let terminer!: (reponse: Response) => void
    const lente = new Promise<Response>((resolve) => { terminer = resolve })
    lecture = () => Response.json(taches({ recoltes: [tache(9, "recolte", "Tomate")] }))
    vi.mocked(fetch).mockImplementation((async (url: string) => {
      if (url.startsWith("/api/taches?")) return lecture()
      if (url === "/api/recoltes") { recoltesCreees += 1; return lente }
      if (url.startsWith("/api/cultures/")) return marquer()
      throw new Error(`Requête inattendue : ${url}`)
    }) as typeof fetch)
    render(React.createElement(TachesPage))
    await screen.findByText("Tomate")
    await cliquer(/Noter/)
    const champ = await screen.findByLabelText("Quantité récoltée")
    fireEvent.change(champ, { target: { value: "2,5" } })
    fireEvent.keyDown(champ, { key: "Enter" })
    fireEvent.keyDown(champ, { key: "Enter" })
    await waitFor(() => expect(recoltesCreees).toBe(1))
    terminer(Response.json({ id: 1 }, { status: 201 }))
    await dernierMessage("Récolte enregistrée")
    expect(recoltesCreees).toBe(1)
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).startsWith("/api/cultures/"))).toHaveLength(1)
    // Une autre cagette reste possible par une nouvelle saisie.
    await cliquer(/Noter/)
    const suivante = await screen.findByLabelText("Quantité récoltée")
    fireEvent.change(suivante, { target: { value: "1" } })
    fireEvent.keyDown(suivante, { key: "Enter" })
    await waitFor(() => expect(recoltesCreees).toBe(2))
  })

  it("une touche Entrée maintenue ne valide pas une seconde fois", async () => {
    lecture = () => Response.json(taches({ recoltes: [tache(9, "recolte", "Tomate")] }))
    render(React.createElement(TachesPage))
    await screen.findByText("Tomate")
    await cliquer(/Noter/)
    const champ = await screen.findByLabelText("Quantité récoltée")
    fireEvent.change(champ, { target: { value: "2,5" } })
    // Le navigateur répète l'événement tant que la touche reste enfoncée.
    fireEvent.keyDown(champ, { key: "Enter", repeat: true })
    expect(recoltesCreees).toBe(0)
    fireEvent.keyDown(champ, { key: "Enter" })
    await dernierMessage("Récolte enregistrée")
    expect(recoltesCreees).toBe(1)
  })

  it("après un refus, la même saisie se renvoie : le verrou est rendu", async () => {
    creer = () => Response.json({ error: "Refus fictif" }, { status: 400 })
    lecture = () => Response.json(taches({ recoltes: [tache(9, "recolte", "Tomate")] }))
    render(React.createElement(TachesPage))
    await screen.findByText("Tomate")
    await cliquer(/Noter/)
    const champ = await screen.findByLabelText("Quantité récoltée")
    fireEvent.change(champ, { target: { value: "2,5" } })
    fireEvent.keyDown(champ, { key: "Enter" })
    await dernierMessage("Erreur")
    creer = () => Response.json({ id: 1 }, { status: 201 })
    fireEvent.keyDown(champ, { key: "Enter" })
    await dernierMessage("Récolte enregistrée")
    expect(recoltesCreees).toBe(2)
  })

  // Fiche du 2026-12-31 : une erreur du serveur peut suivre l'écriture. Elle n'est plus dite comme un refus :
  // « Confirmation en attente », et la même quantité se renvoie.
  it("après une erreur du serveur : « Confirmation en attente », pas un refus, et la même saisie se renvoie", async () => {
    creer = panne
    lecture = () => Response.json(taches({ recoltes: [tache(9, "recolte", "Tomate")] }))
    render(React.createElement(TachesPage))
    await screen.findByText("Tomate")
    await cliquer(/Noter/)
    const champ = await screen.findByLabelText("Quantité récoltée")
    fireEvent.change(champ, { target: { value: "2,5" } })
    fireEvent.keyDown(champ, { key: "Enter" })
    await dernierMessage("Confirmation en attente")
    expect(m.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Erreur" }))
    creer = () => Response.json({ id: 1 }, { status: 201 })
    fireEvent.keyDown(champ, { key: "Enter" })
    await dernierMessage("Récolte enregistrée")
    expect(recoltesCreees).toBe(2)
  })

  it("le délai avant récolte reste à l'écran après la confirmation", async () => {
    creer = () => Response.json({ id: 1, warnings: ["Récolte avant la fin du délai."] }, { status: 201 })
    await noterTomate()

    await dernierMessage("Délai avant récolte")
    expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Récolte enregistrée" }))
  })
})

describe("Tâches : report d'une échéance", () => {
  const semis = { ...tache(12, "semis", "Radis"), date: "2026-12-31T11:00:00.000Z" }
  const reports: Array<Record<string, unknown>> = []
  let repondre: () => Response | Promise<Response>
  const ouvrir = async () => {
    reports.length = 0
    lecture = () => Response.json(taches({ semis: [semis] }))
    vi.mocked(fetch).mockImplementation((async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/taches?")) return lecture()
      if (url === "/api/cultures/12/reporter") { reports.push(JSON.parse(String(init?.body))); return repondre() }
      throw new Error(`Requête inattendue : ${url}`)
    }) as typeof fetch)
    render(React.createElement(TachesPage))
    await screen.findByText("Radis")
    await cliquer(/Reporter/)
    const champ = await screen.findByLabelText("Nouvelle date")
    fireEvent.change(champ, { target: { value: "2027-01-02" } })
    return champ
  }

  // Fiche du 2026-12-31 : le report du téléphone, parti de l'échéance du 31, écrasait celui que le bureau venait de valider.
  it("envoie l'échéance affichée ; déplacée depuis, la fenêtre se ferme et la liste se relit", async () => {
    repondre = () => Response.json({ error: "Le semis a été déplacé depuis l’ouverture du report : il est maintenant au 09/01/2027. Rien n’est reporté.", code: "FICHE_CHANGEE" }, { status: 409 })
    const champ = await ouvrir()
    const lectures = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).startsWith("/api/taches?")).length
    const avant = lectures()
    fireEvent.keyDown(champ, { key: "Enter" })
    await waitFor(() => expect(m.toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Report refusé", description: expect.stringContaining("maintenant au 09/01/2027") })))
    expect(reports).toEqual([{ etape: "semis", date: "2027-01-02", dateVue: "2026-12-31T11:00:00.000Z" }])
    await waitFor(() => expect(lectures()).toBeGreaterThan(avant))
    await waitFor(() => expect(screen.queryByText("Reporter cette échéance")).toBeNull())
  })

  it("deux pressions sur Entrée pendant l'envoi ne reportent qu'une fois", async () => {
    let terminer!: (reponse: Response) => void
    repondre = () => new Promise<Response>((resolve) => { terminer = resolve })
    const champ = await ouvrir()
    fireEvent.keyDown(champ, { key: "Enter" })
    fireEvent.keyDown(champ, { key: "Enter" })
    await waitFor(() => expect(reports).toHaveLength(1))
    terminer(Response.json({ culture: { id: 12 }, decalages: [{ etape: "Semis", a: "2027-01-02T11:00:00.000Z" }] }))
    await waitFor(() => expect(m.toast).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Échéance reportée" })))
    expect(reports).toHaveLength(1)
  })
})

describe("Tâches : arrosage d'une culture qui n'est plus en place", () => {
  it("dit le refus, referme la saisie et relit la liste (FB-BM5XD9)", async () => {
    lecture = () => Response.json(taches({ irrigation: [{
      cle: "planche:p1", plancheRefId: "p1", plancheNom: "B4", ilot: null, cultureIds: [12], especes: "Laitue", urgence: "haute", raison: "Déficit de 18 mm.", sousAbri: false, litresParM2: 4, surfaceM2: 10,
    }] }))
    render(React.createElement(TachesPage))
    await screen.findByText("B4")
    await cliquer(/^Noter/)
    lecture = () => Response.json(taches())
    marquer = () => Response.json({ error: "Cette culture n’est plus en place : l’arrosage n’a pas été noté.", code: "CULTURE_PLUS_EN_PLACE" }, { status: 409 })
    await cliquer("Quantité inconnue")
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: expect.stringContaining("plus en place") })))
    await waitFor(() => expect(screen.queryByText("B4")).toBeNull())
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})
