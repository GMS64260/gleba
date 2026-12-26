// @vitest-environment jsdom
import { createElement } from "react"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const etat = vi.hoisted(() => ({ recherche: new URLSearchParams(), fond: { fond: null, loading: false }, meteo: true }))
vi.mock("@/lib/irrigation-conseil", () => ({ computeConseilIrrigation: vi.fn() }))
vi.mock("next/navigation", () => ({ useSearchParams: () => etat.recherche }))
vi.mock("@/hooks/use-fond-plan", () => ({ useFondPlan: () => etat.fond }))
vi.mock("@/hooks/use-exploitation", () => ({ useExploitation: () => ({ contexte: { tenantId: "ferme" }, peutEcrire: true }) }))
vi.mock("@/hooks/use-acces-service", () => ({ useAccesService: () => ({ acces: { meteo: etat.meteo } }) }))
vi.mock("@/components/meteo/PluviometriePlanche", () => ({ PluviometriePlanche: ({ jour }: { jour?: string }) => createElement("p", null, `pluie du ${jour}`) }))
vi.mock("@/components/garden/garden3d", () => ({
  Garden3DView: ({ data, eau, selectedPlancheId, reperees, onSelectPlanche, direPlancheNue }: Garden3DViewProps) => createElement("div", {
    "data-testid": "scene", "data-choisie": selectedPlancheId ?? "", "data-reperees": [...reperees ?? []].join(","),
    "data-eau": eau?.size ?? "", "data-saison": `jour ${data.jourAnnee}, semaine ${data.semaine}`,
  }, data.planches.map(p => createElement("button", { key: p.id, title: direPlancheNue?.(p.id), onClick: () => onSelectPlanche?.(p) },
    [`Toucher ${p.nom}`, ...p.cultures.map(c => c.espece.nom)].join(" ")))),
}))

import Jardin3DPage from "./page"
import type { Garden3DViewProps } from "@/components/garden/garden3d"
import { RYTHME_LECTURE_MS } from "@/hooks/use-lecture-plan"
import { conseil, culture, reserve } from "@/lib/__tests__/fixtures/conseil-arrosage"

const IMAGE = 16
const PREMIERE = 3 * IMAGE + RYTHME_LECTURE_MS

const seche = culture("a1", reserve(40))
const vivace = (id: number, nom: string) => ({ id, espece: { nom, vivace: true }, datePlantation: "2024-03-01" })
const planche = (id: string, ...cultures: unknown[]) => ({ id, nom: id.toUpperCase(), largeur: 1, longueur: 10, posX: 0, posY: 0, cultures })
/** A1 : deux vivaces et une plantation à venir. B1 : un radis arraché fin avril et une laitue terminée sans date, au plus tard hier. C1 : rien. */
const ferme = () => [
  planche("a1", vivace(11, "Rhubarbe"), vivace(12, "Ciboulette"), { id: 13, espece: { nom: "Mâche" }, datePlantation: "2026-10-05" },
    { id: seche.id, espece: seche.espece, datePlantation: "2026-06-01" }),
  planche("b1", { id: 14, espece: { nom: "Radis" }, datePlantation: "2026-03-10", terminee: true, sortie: "2026-04-30", jusque: "2026-04-30" },
    { id: 15, espece: { nom: "Laitue" }, terminee: true, sortie: null, jusque: "2026-06-09" }),
  planche("c1"),
]

let planches: unknown[], arbres: unknown[], carte: unknown[]
let annee2027: () => Promise<Response>
let conseilDuJour: () => Response
beforeEach(() => {
  vi.useFakeTimers({
    now: new Date(2026, 5, 10, 10),
    toFake: ["Date", "setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"],
  })
  localStorage.clear()
  etat.meteo = true
  planches = ferme()
  arbres = []
  carte = []
  annee2027 = async () => Response.json(ferme())
  conseilDuJour = () => Response.json(conseil([seche]))
  Element.prototype.scrollIntoView = vi.fn()
  Element.prototype.hasPointerCapture = vi.fn(() => false)
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.startsWith("/api/jardin?annee=2027")) return annee2027()
    if (url.startsWith("/api/jardin?")) return Response.json(planches)
    if (url.startsWith("/api/cultures/irriguer")) return conseilDuJour()
    return Response.json(url === "/api/carte" ? carte : url.startsWith("/api/arbres") ? arbres : [])
  }))
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  window.history.replaceState(null, "", "/")
})

/** Laisse arriver les réponses, sans avancer l'horloge. */
async function recevoir() {
  for (let i = 0; i < 6; i++) await act(() => new Promise<void>(resolve => { setImmediate(resolve) }))
}
/** Image par image : React rend entre deux, comme dans un navigateur. */
function attendre(ms: number) {
  for (let t = 0; t < ms; t += IMAGE) act(() => { vi.advanceTimersByTime(IMAGE) })
}
async function ouvrir(recherche = "") {
  etat.recherche = new URLSearchParams(recherche)
  window.history.replaceState(null, "", `/jardin/3d?${recherche}`)
  render(createElement(Jardin3DPage))
  await recevoir()
}
const bouton = (name: string | RegExp) => screen.getByRole("button", { name })
const appuyer = (name: string | RegExp) => fireEvent.click(bouton(name))
const jour = () => screen.getByLabelText<HTMLInputElement>("Choisir la date du plan").value
const enLecture = () => screen.queryByRole("button", { name: "Pause" }) !== null
const scene = () => screen.getByTestId("scene")
const fiche = () => screen.getByRole("complementary", { name: "Fiche de la planche" })
const demandes = (debut = "/api/") => vi.mocked(fetch).mock.calls.map(([url]) => String(url)).filter(url => url.startsWith(debut))
/** Une réponse que le test rend quand il veut. */
function enSuspens() {
  let rendre!: (reponse: Response) => void
  annee2027 = () => new Promise(resolve => { rendre = resolve })
  return async (reponse: Response) => { rendre(reponse); await recevoir() }
}

describe("lecture : tout autre geste met en pause, rien ne la relance", () => {
  it.each<[string, () => void]>([
    ["« Semaine suivante »", () => appuyer("Semaine suivante")],
    ["une planche touchée dans la scène", () => appuyer(/^Toucher C1/)],
    ["une planche choisie dans la liste", () => {
      fireEvent.keyDown(screen.getByRole("combobox", { name: /Choisir une planche/ }), { key: "Enter" })
      fireEvent.keyDown(screen.getByRole("option", { name: "B1" }), { key: "Enter" })
    }],
    ["une date de la fiche", () => fireEvent.click(within(fiche()).getByText("Plantation prévue · Mâche"))],
    ["« Prochain événement »", () => appuyer(/^Prochain /)],
    ["« Repérer » de l'historique incomplet", () => appuyer("Repérer")],
    ["« Rotation » : une animation à la fois", () => appuyer("Rotation")],
    ["un onglet masqué", () => {
      vi.spyOn(document, "hidden", "get").mockReturnValue(true)
      fireEvent(document, new Event("visibilitychange"))
    }],
  ])("%s", async (_, geste) => {
    await ouvrir("date=2026-04-01&arrosage=1")
    appuyer(/^Toucher A1/)
    appuyer("Lecture")
    attendre(PREMIERE)
    expect(jour()).toBe("2026-04-08")
    expect(enLecture()).toBe(true)

    geste()
    expect(enLecture()).toBe(false)
    const arret = jour()
    vi.spyOn(document, "hidden", "get").mockReturnValue(false)
    fireEvent(document, new Event("visibilitychange"))
    attendre(3 * RYTHME_LECTURE_MS)
    expect(jour()).toBe(arret)
    expect(enLecture()).toBe(false)
  })
})

it("la lecture éteint la rotation, qui ne reprend pas à la pause", async () => {
  await ouvrir("date=2026-04-01")
  const rotation = () => bouton("Rotation").getAttribute("aria-pressed")
  appuyer("Rotation")
  expect(rotation()).toBe("true")
  appuyer("Lecture")
  expect(rotation()).toBe("false")
  appuyer("Pause")
  expect(rotation()).toBe("false")
})

describe("changement d'année", () => {
  it("garde la fiche, la planche et la culture choisies, et dit que les cultures se chargent", async () => {
    const repondre = enSuspens()
    await ouvrir("date=2026-05-20")
    appuyer(/^Toucher A1/)
    fireEvent.change(screen.getByLabelText("Culture affichée"), { target: { value: "12" } })
    const avant = fiche()
    expect(within(avant).getByRole("heading", { name: "Ciboulette" })).toBeTruthy()

    appuyer("Année suivante")
    expect(fiche()).toBe(avant)
    expect(scene().dataset.choisie).toBe("a1")
    expect(avant.textContent).toContain("Chargement des cultures de 2027…")
    expect(document.body.textContent).not.toMatch(/Aucune culture|Rhubarbe/)
    expect(bouton(/^Toucher C1/).title).toBe("Chargement des cultures de 2027…")
    // Une autre planche se choisit sans attendre.
    appuyer(/^Toucher C1/)
    expect(fiche().textContent).toContain("Chargement des cultures de 2027…")
    appuyer(/^Toucher A1/)
    fireEvent.change(screen.getByLabelText("Choisir la date du plan"), { target: { value: "2026-05-20" } })
    await recevoir()
    fireEvent.change(screen.getByLabelText("Culture affichée"), { target: { value: "12" } })

    appuyer("Année suivante")
    await repondre(Response.json(ferme()))
    expect(within(fiche()).getByRole("heading", { name: "Ciboulette" })).toBeTruthy()
    expect(screen.queryByText(/Chargement des cultures/)).toBeNull()
  })

  it("en panne, arrête la lecture, ne dit rien de faux, et « Réessayer » ne la relance pas", async () => {
    annee2027 = async () => new Response(null, { status: 503 })
    await ouvrir("date=2026-12-28")
    appuyer(/^Toucher C1/)
    expect(fiche().textContent).toContain("Aucune culture prévue à cette date.")
    appuyer("Lecture")
    attendre(PREMIERE)
    await recevoir()
    expect(jour()).toBe("2027-01-04")
    expect(enLecture()).toBe(false)
    expect(screen.getByText("Impossible de charger les cultures de 2027.")).toBeTruthy()
    expect(fiche().textContent).toContain("Les cultures de 2027 n'ont pas pu être lues.")
    expect(document.body.textContent).not.toContain("Aucune culture")

    annee2027 = async () => Response.json(ferme())
    bouton("Réessayer").focus()
    appuyer("Réessayer")
    // Le bouton disparaît : le focus ne se perd pas avec lui.
    expect(document.activeElement).toBe(screen.getByRole("combobox"))
    await recevoir()
    expect(fiche().textContent).toContain("Aucune culture prévue à cette date.")
    attendre(3 * RYTHME_LECTURE_MS)
    expect(jour()).toBe("2027-01-04")
    expect(enLecture()).toBe(false)
  })

  it("la lecture attend la nouvelle campagne puis continue, avec une seule demande", async () => {
    const repondre = enSuspens()
    await ouvrir("date=2026-12-28")
    appuyer("Lecture")
    attendre(PREMIERE + 5 * RYTHME_LECTURE_MS)
    expect(jour()).toBe("2027-01-04")
    expect(enLecture()).toBe(true)
    await repondre(Response.json(ferme()))
    attendre(PREMIERE)
    expect(jour()).toBe("2027-01-11")
    expect(demandes("/api/jardin?annee=2027")).toEqual(["/api/jardin?annee=2027&parcelle=all&terminees=1"])
  })

  it("ignore la réponse d'une année quittée pendant la lecture", async () => {
    const repondre = enSuspens()
    await ouvrir("date=2026-12-28")
    appuyer("Lecture")
    attendre(PREMIERE)
    appuyer("Aujourd'hui")
    await repondre(Response.json([planche("a1", vivace(19, "Asperge"))]))
    attendre(3 * RYTHME_LECTURE_MS)
    expect(jour()).toBe("2026-06-10")
    expect(enLecture()).toBe(false)
    expect(scene().textContent).toContain("Toucher A1 Rhubarbe")
    expect(scene().textContent).not.toContain("Asperge")
  })
})

describe("réseau et adresse pendant la lecture", () => {
  const dateEcrite = () => new URLSearchParams(window.location.search).get("date")

  it("ne demande rien ; écrit l'adresse une étape sur cinq, et à la pause", async () => {
    await ouvrir("date=2026-07-01")
    attendre(400)
    const avant = demandes().length
    const ecrire = vi.spyOn(window.history, "replaceState")
    appuyer("Lecture")
    attendre(PREMIERE + 3 * RYTHME_LECTURE_MS)
    await recevoir()
    expect(jour()).toBe("2026-07-29")
    expect(demandes()).toHaveLength(avant)
    expect(ecrire).toHaveBeenCalledTimes(1)
    expect(dateEcrite()).toBe("2026-07-15")
    appuyer("Pause")
    expect(ecrire).toHaveBeenCalledTimes(2)
    expect(dateEcrite()).toBe("2026-07-29")
  })

  it("« Plan 2D » : la date atteinte est dans l'adresse et dans le lien avant qu'il soit suivi", async () => {
    await ouvrir("date=2026-07-01")
    const lien = screen.getByRole("link", { name: "Plan 2D" })
    let ecrite: string | null = null
    lien.addEventListener("click", event => {
      event.preventDefault()
      ecrite = dateEcrite()
    })
    appuyer("Lecture")
    attendre(PREMIERE)
    fireEvent.click(lien)
    expect(ecrite).toBe("2026-07-08")
    expect(lien.getAttribute("href")).toContain("date=2026-07-08")
    expect(enLecture()).toBe(false)
  })

  it("traverse aujourd'hui sans conseil d'arrosage ni clignotement, et le montre à la pause", async () => {
    await ouvrir("date=2026-05-27&arrosage=1")
    appuyer("Lecture")
    attendre(PREMIERE + RYTHME_LECTURE_MS)
    await recevoir()
    expect(jour()).toBe("2026-06-10")
    expect(demandes("/api/cultures/irriguer")).toEqual([])
    expect(screen.queryByText(/L'arrosage est calculé/)).toBeNull()

    appuyer("Pause")
    await recevoir()
    expect(demandes("/api/cultures/irriguer")).toHaveLength(1)
    expect(scene().dataset.eau).toBe("3")

    // En repartant d'aujourd'hui, les gouttes s'effacent dès l'appui : pas de valeur du jour sous une autre date.
    appuyer("Lecture")
    expect(scene().dataset.eau).toBe("")
    attendre(PREMIERE)
    expect(screen.queryByText(/L'arrosage est calculé/)).toBeNull()
    appuyer("Pause")
    expect(screen.getAllByText("L'arrosage est calculé pour aujourd'hui seulement.")).toHaveLength(2)
    bouton("Revenir à aujourd'hui").focus()
    appuyer("Revenir à aujourd'hui")
    await recevoir()
    expect(jour()).toBe("2026-06-10")
    expect(document.activeElement).toBe(screen.getByRole("combobox"))
    expect(scene().dataset.eau).toBe("3")
    expect(demandes("/api/cultures/irriguer")).toHaveLength(1)
  })
})

describe("page retrouvée un autre jour", () => {
  async function ouvrirPuisRevenir(recherche: string, retour: () => void) {
    await ouvrir(recherche)
    vi.setSystemTime(new Date(2026, 5, 12, 7))
    retour()
    await recevoir()
  }
  const surOnglet = () => { fireEvent(window, new Event("focus")) }

  it("la date du jour suit, et le conseil d'arrosage se relit", async () => {
    await ouvrirPuisRevenir("arrosage=1", surOnglet)
    expect(jour()).toBe("2026-06-12")
    expect(screen.getByText("aujourd'hui")).toBeTruthy()
    expect(demandes("/api/cultures/irriguer")).toHaveLength(2)
    expect(scene().dataset.eau).toBe("3")
  })

  it("une date choisie reste, comptée depuis le nouveau jour", async () => {
    await ouvrirPuisRevenir("date=2026-06-20", surOnglet)
    expect(jour()).toBe("2026-06-20")
    expect(screen.getByText("dans 8 jours")).toBeTruthy()
  })

  it("« Aujourd'hui » suffit, sans avoir quitté l'onglet", async () => {
    await ouvrirPuisRevenir("", () => appuyer("Aujourd'hui"))
    expect(jour()).toBe("2026-06-12")
  })
})

describe("focus : l'élément qui le porte disparaît", () => {
  it("étape dépassée par la lecture : au titre de la fiche", async () => {
    await ouvrir("date=2026-09-25")
    appuyer(/^Toucher A1/)
    within(fiche()).getByRole("button", { name: /^Plantation prévue · Mâche/ }).focus()
    appuyer("Lecture")
    attendre(PREMIERE + RYTHME_LECTURE_MS)
    expect(jour()).toBe("2026-10-09")
    expect(document.activeElement).toBe(within(fiche()).getByRole("heading", { name: "A1" }))
    expect(enLecture()).toBe(true)
  })

  it("« Repérer », quand l'historique redevient complet : aux outils du haut", async () => {
    await ouvrir("date=2026-06-03")
    bouton("Repérer").focus()
    appuyer("Lecture")
    attendre(PREMIERE)
    expect(screen.queryByRole("button", { name: "Repérer" })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole("combobox"))
  })

  it("« Réessayer » du conseil d'arrosage : aux outils du haut", async () => {
    conseilDuJour = () => new Response(null, { status: 503 })
    await ouvrir("arrosage=1")
    conseilDuJour = () => Response.json(conseil([seche]))
    bouton("Réessayer").focus()
    appuyer("Réessayer")
    await recevoir()
    expect(scene().dataset.eau).toBe("3")
    expect(document.activeElement).toBe(screen.getByRole("combobox"))
  })
})

describe("fiche à la date choisie", () => {
  it("montre une culture terminée dans le passé, avec son dernier jour, et la pluie de ce jour-là", async () => {
    planches = [planche("b1", { id: 14, espece: { nom: "Radis" }, datePlantation: "2026-03-10", terminee: true, sortie: "2026-04-30", sortieEstimee: true, jusque: "2026-06-01" })]
    await ouvrir("date=2026-04-15")
    appuyer("Toucher B1 Radis")
    expect(within(fiche()).getByRole("button", { name: "30 avril 2026 (estimé)" })).toBeTruthy()
    expect(fiche().textContent).toContain("pluie du 2026-04-15")

    fireEvent.click(within(fiche()).getByText("Fin de culture estimée · Radis"))
    expect(jour()).toBe("2026-04-30")
    // Le bouton de la date a disparu : le focus reste dans la fiche.
    expect(document.activeElement).toBe(within(fiche()).getByRole("heading", { name: "B1" }))
    expect(fiche().textContent).toContain("pluie du 2026-04-30")

    appuyer("Aujourd'hui")
    expect(bouton("Toucher B1").title).toBe("Aucune culture en cours")
    expect(fiche().textContent).toContain("Aucune culture en cours.")
  })

  it("sans accès à la météo, ne laisse pas de titre de pluviométrie vide", async () => {
    etat.meteo = false
    await ouvrir("date=2026-07-01")
    appuyer(/^Toucher A1/)
    expect(fiche().textContent).not.toMatch(/pluvio|pluie/i)
  })
})

it("sur un petit écran, la fiche et les réglages de la frise se cèdent la place", async () => {
  await ouvrir("date=2026-07-01")
  const effacee = () => fiche().className.split(" ").includes("hidden")
  const deplie = (name: string) => bouton(name).getAttribute("aria-expanded")
  appuyer("Mois, année et heure")
  appuyer("Outils")
  appuyer(/^Toucher C1/)
  expect([deplie("Mois, année et heure"), deplie("Outils"), effacee()]).toEqual(["false", "false", false])

  const avant = fiche()
  appuyer("Mois, année et heure")
  expect(effacee()).toBe(true)
  // Un mois choisi replie les réglages : la même fiche revient, à la nouvelle date.
  appuyer("Août")
  expect(jour()).toBe("2026-08-15")
  expect([fiche() === avant, effacee()]).toEqual([true, false])
})

describe("historique incomplet", () => {
  it("repère les planches concernées, aux dates passées seulement, sans jamais dire « libre »", async () => {
    await ouvrir("date=2026-05-15")
    expect(screen.getByText("Historique incomplet sur 1 planche")).toBeTruthy()
    expect(bouton("Toucher B1").title).toBe("Historique incomplet")
    expect(bouton("Toucher C1").title).toBe("Aucune culture enregistrée à cette date")
    expect(scene().dataset.reperees).toBe("")

    appuyer("Repérer")
    expect(scene().dataset.reperees).toBe("b1")
    expect(screen.getAllByRole("status").map(zone => zone.textContent)).toContain(" : B1")
    appuyer("Toucher B1")
    expect(fiche().textContent).toContain("Historique incomplet : Laitue a pu être en place à cette date.")
    // Le jour rejoint par « Prochain événement » prend la place de ces repères.
    expect(bouton("Détails").getAttribute("aria-expanded")).toBe("true")
    fireEvent.click(bouton("Fermer le détail"))
    appuyer(/^Prochain /)
    expect(jour()).toBe("2026-06-01")
    expect(scene().dataset.reperees).toBe("a1")
    expect(bouton("Repérer")).toBeTruthy()
    // Ouverte depuis leur liste, la fiche se réduit à son titre au téléphone : elle les cacherait.
    appuyer("Voir la planche repérée")
    appuyer(/^A1/)
    expect(bouton("Détails").getAttribute("aria-expanded")).toBe("false")

    appuyer("Aujourd'hui")
    expect(scene().dataset.reperees).toBe("")
    expect(document.body.textContent).not.toMatch(/Historique incomplet|libre/i)
  })
})

it("aujourd'hui, seule la fiche signale une vivace dont la culture est close", async () => {
  planches = [planche("c1", { ...vivace(16, "Fraisier"), terminee: true, sortie: "2025-12-31", sortieEstimee: true, jusque: null, vivaceContinue: true })]
  await ouvrir()
  appuyer("Toucher C1")
  expect(fiche().textContent).toContain("Historique incomplet : Fraisier est peut-être encore en place.")
  expect(screen.queryByText(/^Historique incomplet sur/)).toBeNull()
  appuyer("Semaine précédente")
  expect(screen.getByText("Historique incomplet sur 1 planche")).toBeTruthy()
})

describe("hémisphère de la ferme", () => {
  const saison = () => screen.queryByText(/^(Hiver|Printemps|Été|Automne)$/)?.textContent
  it.each([
    ["nord par défaut", "", [], "Été", "jour 161, semaine 24"],
    ["sud : saison inversée, végétation décalée d'une demi-année", "", [{ id: "pg0", centroidLat: null }, { id: "pg1", centroidLat: -34.6 }], "Hiver", "jour 343, semaine 50"],
    ["la parcelle affichée l'emporte sur les autres", "parcelle=pg2", [{ id: "pg1", centroidLat: 46.2 }, { id: "pg2", centroidLat: -34.6 }], "Hiver", "jour 343, semaine 50"],
    ["entre les tropiques : pas de quatre saisons", "", [{ id: "pg1", centroidLat: -21.1 }], undefined, "jour 343, semaine 50"],
  ])("%s", async (_, recherche, parcelles, attendue, vegetation) => {
    carte = parcelles
    await ouvrir(recherche)
    expect(saison()).toBe(attendue)
    expect(scene().dataset.saison).toBe(vegetation)
  })

  it("contours non lus : aucune saison, et l'échec se dit comme les autres", async () => {
    const charger = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (url, init) => url === "/api/carte" ? new Response(null, { status: 503 }) : charger(url, init))
    await ouvrir()
    expect(saison()).toBeUndefined()
    expect(screen.getByText("Plan incomplet. Éléments non chargés : contours des parcelles.")).toBeTruthy()

    vi.mocked(fetch).mockImplementation(charger)
    carte = [{ id: "pg1", centroidLat: -34.6 }]
    appuyer("Réessayer")
    await recevoir()
    expect(saison()).toBe("Hiver")
    expect(screen.queryByText(/Plan incomplet/)).toBeNull()
  })
})

it("sans planche mais avec des arbres, la frise sert encore et ne parle pas de cultures", async () => {
  planches = []
  arbres = [{ id: 1, nom: "Pommier", type: "fruitier", envergure: 3, posX: 1, posY: 1 }]
  await ouvrir()
  appuyer("Lecture")
  attendre(PREMIERE)
  expect(jour()).toBe("2026-06-17")
  expect(screen.queryByText(/événement|Aucune date|Aller à/)).toBeNull()
  expect(screen.queryByRole("combobox")).toBeNull()
})
