// @vitest-environment jsdom

import { Fragment, createElement } from "react"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ArbresTab } from "./ArbresTab"
import { Toaster } from "@/components/ui/toaster"

const navigation = vi.hoisted(() => ({ push: vi.fn() }))
const releve = vi.hoisted(() => ({ noms: [] as string[] }))
vi.mock("next/navigation", () => ({ useRouter: () => navigation, usePathname: () => "/verger" }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "unauthenticated" }) }))
vi.mock("@/components/gps/GpsMapPickerDialog", () => ({ GpsMapPickerDialog: () => null }))
vi.mock("@/components/verger/ReleveGpsDialog", () => ({
  ReleveGpsDialog: ({ arbres }: { arbres: { nom: string }[] }) => { releve.noms = arbres.map((a) => a.nom); return null },
}))

const arbre = {
  id: 71, nom: "Pommier témoin", type: "fruitier", espece: "Pommier", variete: "Variété témoin",
  datePlantation: "2024-11-01", productif: true, etat: "bon", prixAchat: 24, dateAchat: "2024-10-15",
}
const fetchMock = vi.fn<typeof fetch>()
const mutation = vi.fn<() => Promise<Response>>()
const ecritures = () => fetchMock.mock.calls.filter(([, options]) => options?.method === "POST")

beforeEach(() => {
  vi.clearAllMocks()
  mutation.mockReset().mockResolvedValue(Response.json({ arbres: [{ nom: "Copie témoin" }], calendriers: 1 }))
  fetchMock.mockReset().mockImplementation(async (url, options) => {
    if (options?.method === "POST") return mutation()
    if (String(url).startsWith("/api/arbres?")) return Response.json([arbre])
    if (String(url).startsWith("/api/arbres/lots")) return Response.json([])
    if (String(url) === "/api/carte") return Response.json([])
    return Response.json({ data: [] })
  })
  vi.stubGlobal("fetch", fetchMock)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

async function afficher() {
  render(createElement(Fragment, null, createElement(ArbresTab), createElement(Toaster)))
  return (await screen.findByText(arbre.nom)).closest("tr")!
}
async function actionsMobiles() {
  const ligne = await afficher()
  const bouton = within(ligne).getByRole("button", { name: `Actions pour ${arbre.nom}` })
  // Les actions sont dans la cellule Nom, hors des colonnes hidden md:table-cell.
  expect(bouton.closest("td")?.className).not.toContain("hidden")
  expect(bouton.closest("td")?.textContent).toContain(arbre.nom)
  fireEvent.click(bouton)
  expect(navigation.push).not.toHaveBeenCalled()
  return screen.getByRole("dialog")
}
async function ouvrirDuplication(panneau: HTMLElement) {
  // Le vrai menu Radix s'ouvre au clavier, sans simuler sa logique.
  fireEvent.keyDown(within(panneau).getByRole("button", { name: `Dupliquer ${arbre.nom}` }), { key: "ArrowDown" })
  return screen.findByRole("menu")
}
async function demanderRecalcul() {
  const panneau = await actionsMobiles()
  fireEvent.click(within(panneau).getByRole("button", { name: `Recalculer le calendrier d'entretien de ${arbre.nom}` }))
  return screen.getByRole("dialog", { name: "Recalculer le calendrier d'entretien ?" })
}

describe("ArbresTab : reprendre la place d’un arbre mort", () => {
  const place = { id: 16, nom: "Mirabelle 2", type: "fruitier", espece: "Prunier", variete: null, rang: "B", place: 8, repere: "B-08", parcelleGeoId: null, parcelleGeo: null, gpsLat: 45.5, gpsLng: 4.5, anciens: [16] }
  const champ = (id: string) => document.getElementById(id) as HTMLInputElement
  const lireAvec = (reponse: () => Response) => {
    const lire = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, options) => (String(url) === "/api/arbres/places-vacantes" ? reponse() : lire(url, options)))
  }
  afterEach(() => window.history.replaceState(null, "", "/verger"))

  it("le lien « Replanter ici » ouvre le formulaire à cette place", async () => {
    window.history.replaceState(null, "", "/verger?tab=arbres&replanter=16")
    lireAvec(() => Response.json([place]))
    await afficher()
    await waitFor(() => expect(champ("arbre-place")?.value).toBe("8"))
    expect(champ("arbre-rang").value).toBe("B")
    expect(window.location.search).toBe("?tab=arbres")
  })

  it("y renoncer rend le repère, et garde la position relevée depuis", async () => {
    window.history.replaceState(null, "", "/verger?tab=arbres&replanter=16")
    lireAvec(() => Response.json([place]))
    await afficher()
    await waitFor(() => expect(champ("arbre-place-vacante")?.value).toBe("16"))
    fireEvent.change(champ("arbre-latitude"), { target: { value: "46.1" } })
    fireEvent.change(champ("arbre-longitude"), { target: { value: "5.2" } })
    fireEvent.change(champ("arbre-place-vacante"), { target: { value: "" } })
    expect([champ("arbre-rang").value, champ("arbre-place").value]).toEqual(["", ""])
    expect([champ("arbre-latitude").value, champ("arbre-longitude").value]).toEqual(["46.1", "5.2"])
  })
})

describe("ArbresTab : actions communes au téléphone et à l’ordinateur", () => {
  it.each([false, true])("transmet une seule duplication avec nombre et recopierAchat=%s", async (recopierAchat) => {
    const menu = await ouvrirDuplication(await actionsMobiles())
    if (recopierAchat) fireEvent.click(within(menu).getByRole("menuitemcheckbox"))
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Dupliquer ×3" }))
    await screen.findByText("Arbre dupliqué")
    expect(ecritures()).toEqual([["/api/arbres/71/dupliquer", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nombre: 3, recopierAchat }),
    }]])
    expect(navigation.push).not.toHaveBeenCalled()
  })

  it("fermer la duplication n’écrit rien et remet la recopie d’achat à zéro", async () => {
    const panneau = await actionsMobiles()
    const menu = await ouvrirDuplication(panneau)
    fireEvent.click(within(menu).getByRole("menuitemcheckbox"))
    fireEvent.keyDown(menu, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull())
    const nouveauMenu = await ouvrirDuplication(panneau)
    expect(within(nouveauMenu).getByRole("menuitemcheckbox").getAttribute("aria-checked")).toBe("false")
    fireEvent.keyDown(nouveauMenu, { key: "Escape" })
    expect(ecritures()).toHaveLength(0)
  })

  it("Annuler le recalcul ne provoque aucune mutation", async () => {
    const confirmation = await demanderRecalcul()
    expect(confirmation.textContent).toContain("réalisées ou abandonnées seront conservées")
    expect(ecritures()).toHaveLength(0)
    fireEvent.click(within(confirmation).getByRole("button", { name: "Annuler" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(ecritures()).toHaveLength(0)
    expect(navigation.push).not.toHaveBeenCalled()
  })

  it("confirme le recalcul puis n’envoie qu’une requête malgré deux clics rapprochés", async () => {
    let terminer!: (response: Response) => void
    mutation.mockImplementationOnce(() => new Promise((resolve) => { terminer = resolve }))
    const confirmation = await demanderRecalcul()
    expect(ecritures()).toHaveLength(0)
    const bouton = within(confirmation).getByRole("button", { name: "Recalculer" })
    act(() => { fireEvent.click(bouton); fireEvent.click(bouton) })
    expect(ecritures()).toEqual([["/api/arbres/71/generer-calendrier", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
    }]])
    await act(async () => terminer(Response.json({ espece: "Pommier", year: 2026, count: 4 })))
    await screen.findByText("Calendrier recalculé pour Pommier (2026)")
    expect(screen.getByText("4 opérations à prévoir.")).toBeTruthy()
    expect(ecritures()).toHaveLength(1)
  })

  it.each(["duplication", "recalcul"])("affiche le refus serveur de %s", async (action) => {
    const refus = action === "duplication" ? "Duplication refusée pour cet arbre." : "Aucun calendrier d'entretien connu pour cette espèce."
    mutation.mockResolvedValueOnce(Response.json({ error: refus }, { status: 409 }))
    if (action === "duplication") {
      const menu = await ouvrirDuplication(await actionsMobiles())
      fireEvent.click(within(menu).getByRole("menuitem", { name: "Dupliquer" }))
    } else {
      const confirmation = await demanderRecalcul()
      fireEvent.click(within(confirmation).getByRole("button", { name: "Recalculer" }))
    }
    expect(await screen.findByText(refus)).toBeTruthy()
    expect(ecritures()).toHaveLength(1)
  })

  it("arbre mort : l'historique reste, le recalcul n'est plus proposé", async () => {
    fetchMock.mockImplementation(async (url) => String(url).startsWith("/api/arbres?") ? Response.json([{ ...arbre, etat: "mort" }]) : Response.json([]))
    const panneau = await actionsMobiles()
    expect(within(panneau).getByRole("button", { name: `Dupliquer ${arbre.nom}` })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Recalculer/ })).toBeNull()
  })

  it("l’action ordinateur demande la même confirmation", async () => {
    const ligne = await afficher()
    fireEvent.click(within(ligne).getByRole("button", { name: `Recalculer le calendrier d'entretien de ${arbre.nom}` }))
    expect(screen.getByRole("dialog", { name: "Recalculer le calendrier d'entretien ?" })).toBeTruthy()
    expect(ecritures()).toHaveLength(0)
  })
})

// FB-AJYAIU : la planche d'étiquettes partait de la liste d'avant la recherche.
describe("ArbresTab : la planche d'étiquettes suit la recherche", () => {
  const poirier = { ...arbre, id: 72, nom: "Poirier témoin", espece: "Poirier" }
  const idsPlanche = () => {
    const href = screen.getByText(/Étiquettes QR/).closest("a")?.getAttribute("href")
    return href ? decodeURIComponent(href).match(/ids=([0-9,]*)/)?.[1] ?? "" : null
  }

  beforeEach(() => {
    fetchMock.mockImplementation(async (url) => {
      if (String(url).startsWith("/api/arbres?")) return Response.json([arbre, poirier])
      if (String(url).startsWith("/api/arbres/lots")) return Response.json([])
      if (String(url) === "/api/carte") return Response.json([])
      return Response.json({ data: [] })
    })
  })

  it("n'envoie que les arbres trouvés, puis tous une fois la recherche vidée", async () => {
    await afficher()
    await waitFor(() => expect(idsPlanche()).toBe("71,72"))
    const recherche = screen.getByPlaceholderText("Rechercher un arbre...")
    fireEvent.change(recherche, { target: { value: "Poirier" } })
    await waitFor(() => expect(idsPlanche()).toBe("72"))
    fireEvent.change(recherche, { target: { value: "" } })
    await waitFor(() => expect(idsPlanche()).toBe("71,72"))
  })

  it("n'offre aucun lien activable quand la recherche ne trouve rien", async () => {
    await afficher()
    fireEvent.change(screen.getByPlaceholderText("Rechercher un arbre..."), { target: { value: "introuvable" } })
    await waitFor(() => expect(idsPlanche()).toBeNull())
    expect((screen.getByRole("button", { name: /Étiquettes QR/ }) as HTMLButtonElement).disabled).toBe(true)
  })
})

// Le relevé partait de tout l'onglet : une position pouvait aller à un arbre que la recherche avait écarté.
it("le relevé GPS en série suit la recherche, comme la planche d'étiquettes (FB-ERMKU2)", async () => {
  const cerisier = { ...arbre, id: 72, nom: "Cerisier du fond", espece: "Cerisier", variete: "Burlat" }
  const releveDeja = { ...arbre, id: 73, nom: "Prunier relevé", espece: "Prunier", gpsLat: 43.3, gpsLng: -0.4 }
  fetchMock.mockImplementation(async (url) => {
    if (String(url).startsWith("/api/arbres?")) return Response.json([arbre, cerisier, releveDeja])
    if (String(url).startsWith("/api/arbres/lots")) return Response.json([])
    if (String(url) === "/api/carte") return Response.json([])
    return Response.json({ data: [] })
  })
  await afficher()
  const bouton = () => screen.getByRole("button", { name: /Relevé GPS en série/ }) as HTMLButtonElement
  await waitFor(() => expect(bouton().textContent).toContain("(2)"))
  expect(screen.getByText("1 arbre a déjà une position : le relevé le saute.")).toBeTruthy()

  const recherche = screen.getByPlaceholderText("Rechercher un arbre...")
  fireEvent.change(recherche, { target: { value: "burlat" } })
  await waitFor(() => expect(bouton().textContent).toContain("(1)"))
  fireEvent.click(bouton())
  await waitFor(() => expect(releve.noms).toEqual(["Cerisier du fond"]))
  // Rien de trouvé, ou seulement des arbres déjà relevés : rien à relever.
  for (const mot of ["introuvable", "relevé"]) {
    fireEvent.change(recherche, { target: { value: mot } })
    await waitFor(() => expect(bouton().disabled).toBe(true))
  }
})

it("relevé et étiquettes portent sur les arbres cochés, gardés sous la recherche, ou sur les affichés", async () => {
  const autres = [72, 73, 74].map((id) => ({ ...arbre, id, nom: `Cerisier ${id}`, espece: "Cerisier" }))
  fetchMock.mockImplementation(async (url) => {
    if (String(url).startsWith("/api/arbres?")) return Response.json([arbre, ...autres])
    if (String(url).startsWith("/api/arbres/lots") || String(url) === "/api/carte") return Response.json([])
    return Response.json({ data: [] })
  })
  await afficher()
  const ids = () => decodeURIComponent(screen.getByText(/Étiquettes QR/).closest("a")!.getAttribute("href")!).match(/ids=([0-9,]*)/)![1].split(",").map(Number)
  const cocher = (nom: string) => fireEvent.click(within(screen.getByText(nom).closest("tr")!).getByRole("checkbox"))
  await waitFor(() => expect(ids()).toEqual([71, 72, 73, 74]))
  // Cochés dans le désordre, imprimés dans l'ordre de la liste.
  cocher("Cerisier 74")
  cocher("Cerisier 72")
  await waitFor(() => expect(ids()).toEqual([72, 74]))
  fireEvent.change(screen.getByPlaceholderText("Rechercher un arbre..."), { target: { value: "Pommier" } })
  await screen.findByText(/dont 2 hors de la liste affichée/)
  expect(ids()).toEqual([72, 74])
  fireEvent.click(screen.getByRole("radio", { name: "L’arbre affiché" }))
  await waitFor(() => expect(ids()).toEqual([71]))
})

// Une espèce personnelle a un identifiant technique : la liste proposait ce code au lieu de son nom.
it("propose une espèce personnelle sous son nom, jamais sous son identifiant", async () => {
  fetchMock.mockImplementation(async (url) => {
    if (String(url).startsWith("/api/especes")) return Response.json({ data: [
      { id: "Poirier", nom: null, userId: null, type: "arbre_fruitier" },
      { id: "cmperso0001", nom: "Asiminier", userId: "acteur-fictif", type: "arbre_fruitier" },
    ] })
    if (String(url).startsWith("/api/arbres?")) return Response.json([arbre])
    if (String(url).startsWith("/api/arbres/lots") || String(url) === "/api/carte") return Response.json([])
    return Response.json({ data: [] })
  })
  Element.prototype.scrollIntoView ??= () => {}
  await afficher()
  fireEvent.click(screen.getByRole("button", { name: /Ajouter/ }))
  fireEvent.focus(await screen.findByPlaceholderText("Ex : Pommier, Chêne…"))
  await screen.findByRole("option", { name: "Poirier" })
  expect(screen.queryByRole("option", { name: "Asiminier" })).not.toBeNull()
  expect(screen.queryByText("cmperso0001")).toBeNull()
})

describe("ArbresTab : ajouter un arbre ou un lot", () => {
  const parcelle = { id: "p1", nom: "Verger nord", usage: "verger", couches: ["VERGER"] }
  const ouvrirFormulaire = async (parcelles: object[] = [parcelle]) => {
    fetchMock.mockImplementation(async (url, options) => {
      if (options?.method === "POST") return mutation()
      if (String(url).startsWith("/api/arbres?")) return Response.json([arbre, { ...arbre, id: 72, nom: "Prunier témoin", espece: "Prunier", variete: "Prune témoin" }])
      if (String(url) === "/api/carte") return Response.json(parcelles)
      if (String(url).startsWith("/api/especes")) return Response.json({ data: ["Pommier", "Prunier"].map((id) => ({ id, type: "arbre_fruitier" })) })
      if (String(url).startsWith("/api/varietes")) return Response.json({ data: [{ id: "Golden", especeId: "Pommier" }, { id: "Quetsche", especeId: "Prunier" }] })
      if (String(url).startsWith("/api/arbres/lots")) return Response.json([])
      return Response.json({ data: [] })
    })
    await afficher()
    fireEvent.click(screen.getByRole("button", { name: /Ajouter/ }))
    return screen.findByRole("dialog", { name: "Ajouter un arbre" })
  }
  const remplir = (nom: string, value: string) => fireEvent.change(screen.getByLabelText(nom), { target: { value } })

  it("en lot : nom, nombre et parcelle une seule fois, et des refus qui les nomment", async () => {
    const dialogue = await ouvrirFormulaire()
    fireEvent.click(within(dialogue).getByRole("radio", { name: /Un lot d'arbres identiques/ }))
    expect(screen.queryByLabelText("Nom *")).toBeNull()
    expect(screen.queryByLabelText("État")).toBeNull()
    expect(screen.queryByLabelText("Hauteur (m)")).toBeNull()
    expect(screen.getAllByLabelText(/Parcelle du verger/)).toHaveLength(1)
    expect(within(dialogue).queryByText(/optionnel/)).toBeNull()

    remplir("Espèce *", "Prunier")
    remplir("Date de plantation *", "2026-11-20")
    const envoyer = () => fireEvent.click(within(dialogue).getByRole("button", { name: /Créer un lot de/ }))
    const refus = () => within(dialogue).getByRole("alert").textContent
    envoyer(); expect(refus()).toBe("Le nom du lot est requis.")
    remplir("Nom du lot *", "Pruniers du haut")
    envoyer(); expect(refus()).toContain("Choisissez la parcelle")
    expect(ecritures()).toHaveLength(0)

    fireEvent.keyDown(screen.getByLabelText("Parcelle du verger *"), { key: "ArrowDown" })
    fireEvent.keyDown(await screen.findByRole("option", { name: /Verger nord/ }), { key: "Enter" })
    envoyer()
    await waitFor(() => expect(ecritures()).toHaveLength(1))
    expect(JSON.parse(String(ecritures()[0][1]!.body))).toMatchObject({ nom: "Pruniers du haut", effectif: 5, parcelleGeoId: "p1", espece: "Prunier" })
  })

  it("en lot sans parcelle de verger : le chemin est donné, et la parcelle créée ailleurs apparaît au retour", async () => {
    const parcelles: object[] = []
    const dialogue = await ouvrirFormulaire(parcelles)
    fireEvent.click(within(dialogue).getByRole("radio", { name: /Un lot/ }))
    expect(within(dialogue).getByRole("link", { name: /Créer ou classer une parcelle/ }).getAttribute("href")).toBe("/parcelles")
    parcelles.push(parcelle)
    fireEvent.focus(window)
    await waitFor(() => expect(within(dialogue).queryByRole("link", { name: /Créer ou classer/ })).toBeNull())
  })

  it("un prunier propose ses variétés seules, et la variété d'avant est à confirmer", async () => {
    const dialogue = await ouvrirFormulaire()
    remplir("Nom *", "Prunier du fond")
    remplir("Date de plantation *", "2026-11-20")
    remplir("Espèce *", "Pommier")
    remplir("Variété", "Golden")
    remplir("Espèce *", "Prunier")
    const options = await screen.findAllByRole("option")
    expect(options.map((o) => o.textContent)).not.toContain("Golden")
    fireEvent.click(within(dialogue).getByRole("button", { name: "Ajouter l'arbre", hidden: true }))
    expect((await within(dialogue).findByRole("alert", { hidden: true })).textContent).toContain("Gardez ou retirez la variété « Golden »")
    expect(ecritures()).toHaveLength(0)
    fireEvent.click(within(dialogue).getByRole("button", { name: "Garder", hidden: true }))
    fireEvent.click(within(dialogue).getByRole("button", { name: "Ajouter l'arbre", hidden: true }))
    await waitFor(() => expect(ecritures()).toHaveLength(1))
    expect(JSON.parse(String(ecritures()[0][1]!.body))).toMatchObject({ espece: "Prunier", variete: "Golden" })
  })
})
