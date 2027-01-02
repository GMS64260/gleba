// @vitest-environment jsdom

import { createElement } from "react"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { avecCleDeCreation } from "@/lib/creation-cliente"
import SaisieRecoltePage from "./page"

vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null, PageToolbar: () => null }))
vi.mock("@/components/avis/PartagerRecolte", () => ({ BoutonPartagerRecolte: () => null }))
const avis = vi.hoisted(() => vi.fn())
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: avis }) }))

function culture(id: number, nom = `Culture fictive ${id}`) {
  return {
    id, especeId: `espece-${id}`, varieteId: null, plancheId: null, longueur: null,
    dateRecolte: null, finRecolte: null, terminee: null as string | null,
    espece: { id: `espece-${id}`, nom, rendement: null, uniteRendement: "kg/m²" },
    variete: null, planche: null, totalRecolte: 0,
  }
}
// La plus ancienne est au-delà de l'ancienne limite de 500 ; une culture
// terminée partage son nom pour éprouver le filtre serveur enCours.
const cultures = [
  { ...culture(502, "Ancienne témoin terminée"), terminee: "2026-10-01" },
  ...Array.from({ length: 501 }, (_, i) => culture(501 - i, i === 500 ? "Ancienne témoin" : undefined)),
]
function reponseListe(url: string, donnees = cultures) {
  const params = new URL(url, "http://gleba.test").searchParams
  const page = Number(params.get("page") || 1)
  const pageSize = Number(params.get("pageSize") || 50)
  const recherche = (params.get("search") || "").toLocaleLowerCase("fr")
  const filtrees = donnees.filter(c =>
    (params.get("enCours") !== "1" || !c.terminee) && c.espece.nom.toLocaleLowerCase("fr").includes(recherche))
  return Response.json({
    data: filtrees.slice((page - 1) * pageSize, page * pageSize),
    total: filtrees.length, page, pageSize, totalPages: Math.ceil(filtrees.length / pageSize),
  })
}
const post = vi.fn<() => Promise<Response>>()
const fetchMock = vi.fn((url: string, options?: RequestInit): Promise<Response> => {
  if (url === "/api/recoltes" && options?.method === "POST") return post()
  return Promise.resolve(reponseListe(url))
})
const liste = () => screen.getByRole("combobox") as HTMLSelectElement
const recherche = () => screen.getByRole("searchbox", { name: "Rechercher une culture" })
function chercher(texte: string) { fireEvent.change(recherche(), { target: { value: texte } }) }
const suivante = () => screen.getByRole("button", { name: "Page suivante" })
const precedente = () => screen.getByRole("button", { name: "Page précédente" })
const ids = () => within(liste()).getAllByRole("option").map(o => (o as HTMLOptionElement).value).filter(Boolean)
async function pret() { await waitFor(() => expect(screen.queryByText("Chargement des cultures…")).toBeNull()) }
async function soumettre() {
  fireEvent.change(screen.getByLabelText("Date récolte"), { target: { value: "2026-11-18" } })
  fireEvent.change(screen.getByLabelText(/Quantité/), { target: { value: "2" } })
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer la récolte" }))
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
}

beforeEach(() => {
  fetchMock.mockClear()
  post.mockReset().mockResolvedValue(Response.json({ id: 900, unite: "kg" }))
  fetchMock.mockImplementation((url: string, options?: RequestInit) => {
    if (url === "/api/recoltes" && options?.method === "POST") return post()
    return Promise.resolve(reponseListe(url))
  })
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe("Saisie de récolte : accès paginé aux cultures", () => {
  it("retrouve la 501e culture active par recherche et poste exactement son id", async () => {
    render(createElement(SaisieRecoltePage))
    await pret()
    expect(ids()).not.toContain("1")
    expect(fetchMock).toHaveBeenCalledTimes(1) // pas de chargement intégral au montage
    chercher("Ancienne témoin")
    await screen.findByRole("option", { name: "#1 · Ancienne témoin" })
    expect(ids()).toEqual(["1"])
    fireEvent.change(liste(), { target: { value: "1" } })
    await soumettre()
    const appel = fetchMock.mock.calls.find(([, options]) => options?.method === "POST")!
    expect(JSON.parse(appel[1]!.body as string)).toMatchObject({ cultureId: 1, especeId: "espece-1", quantite: 2 })
    for (const [url] of fetchMock.mock.calls.filter(([url]) => url.startsWith("/api/cultures"))) {
      const params = new URL(url, "http://gleba.test").searchParams
      expect(params.get("enCours")).toBe("1")
      expect(Number(params.get("pageSize"))).toBeLessThanOrEqual(50)
    }
  })

  it("parcourt les pages sans doublons et conserve la sélection, même hors recherche", async () => {
    render(createElement(SaisieRecoltePage))
    await pret()
    const premierePage = ids()
    expect(premierePage).toHaveLength(50)
    fireEvent.change(liste(), { target: { value: premierePage[0] } })
    fireEvent.click(suivante())
    await screen.findByText("Page 2 sur 11")
    expect(liste().value).toBe(premierePage[0])
    expect(new Set(ids()).size).toBe(ids().length)
    expect(ids().filter(id => premierePage.includes(id))).toEqual([premierePage[0]])
    chercher("Ancienne témoin")
    await screen.findByRole("option", { name: "#1 · Ancienne témoin" })
    expect(liste().value).toBe(premierePage[0])
    expect(new Set(ids()).size).toBe(ids().length)
    await soumettre()
    expect(JSON.parse(fetchMock.mock.calls.find(([, options]) => options?.method === "POST")![1]!.body as string).cultureId).toBe(Number(premierePage[0]))
    chercher("")
    await screen.findByText("Page 1 sur 11")
    expect(ids()).toEqual(premierePage)
    expect((precedente() as HTMLButtonElement).disabled).toBe(true)
    expect(new Set(ids()).size).toBe(ids().length)
  })

  it("atteint aussi la dernière culture par pagination seule et permet de revenir", async () => {
    render(createElement(SaisieRecoltePage))
    await pret()
    const visites = new Set(ids())
    for (let page = 2; page <= 11; page++) {
      fireEvent.click(suivante())
      await screen.findByText(`Page ${page} sur 11`)
      for (const id of ids()) {
        expect(visites.has(id)).toBe(false)
        visites.add(id)
      }
    }
    expect(visites.size).toBe(501)
    expect(ids()).toEqual(["1"])
    fireEvent.change(liste(), { target: { value: "1" } })
    fireEvent.click(precedente())
    await screen.findByText("Page 10 sur 11")
    expect(liste().value).toBe("1")
  })

  it("explique une recherche vide et garde la sélection", async () => {
    render(createElement(SaisieRecoltePage))
    await pret()
    fireEvent.change(liste(), { target: { value: "501" } })
    chercher("Introuvable")
    expect(await screen.findByText(/Aucune culture en cours ne correspond/)).toBeTruthy()
    expect(liste().value).toBe("501")
    chercher("")
    await screen.findByText("Page 1 sur 11")
    expect(liste().value).toBe("501")
  })

  it("distingue l'absence de cultures d'une recherche sans résultat", async () => {
    fetchMock.mockImplementation(url => Promise.resolve(reponseListe(url, [])))
    render(createElement(SaisieRecoltePage))
    expect(await screen.findByText(/Aucune culture en cours\. Créez une culture/)).toBeTruthy()
  })

  it("retire les doublons d'id d'une réponse et protège Entrée dans la recherche", async () => {
    fetchMock.mockImplementation(url => Promise.resolve(reponseListe(url, [culture(7), culture(7), culture(8)])))
    render(createElement(SaisieRecoltePage))
    await pret()
    expect(ids()).toEqual(["7", "8"])
    fireEvent.change(liste(), { target: { value: "7" } })
    fireEvent.change(screen.getByLabelText(/Quantité/), { target: { value: "2" } })
    const evenement = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })
    fireEvent(recherche(), evenement)
    expect(evenement.defaultPrevented).toBe(true)
    expect(post).not.toHaveBeenCalled()
  })

  it("affiche l'erreur réseau et réessaie la page échouée sans perdre la sélection", async () => {
    render(createElement(SaisieRecoltePage))
    await pret()
    fireEvent.change(liste(), { target: { value: "501" } })
    fetchMock.mockRejectedValueOnce(new TypeError("Échec réseau fictif"))
    fireEvent.click(suivante())
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", expect.stringContaining("n'ont pas pu être chargées"))
    expect(liste().value).toBe("501")
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))
    await screen.findByText("Page 2 sur 11")
    expect(liste().value).toBe("501")
  })

  it("écarte les réponses périmées et annule les recherches remplacées", async () => {
    render(createElement(SaisieRecoltePage))
    await pret()
    let resoudre!: (r: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { resoudre = resolve }))
    chercher("Culture fictive")
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    const signal = fetchMock.mock.calls[1][1]!.signal!
    chercher("Ancienne témoin")
    await screen.findByRole("option", { name: "#1 · Ancienne témoin" })
    expect(signal.aborted).toBe(true)
    // Même un transport qui ignore AbortSignal ne doit pas rétablir l'ancienne réponse.
    await act(async () => { resoudre(reponseListe("/api/cultures?enCours=1&search=Culture%20fictive")) })
    expect(ids()).toEqual(["1"])
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("regroupe une frappe rapide en une seule requête et annule au démontage", async () => {
    render(createElement(SaisieRecoltePage))
    await pret()
    vi.useFakeTimers()
    for (const texte of ["A", "An", "Anc", "Ancienne témoin"]) chercher(texte)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const signal = fetchMock.mock.calls[1][1]!.signal!
    cleanup()
    expect(signal.aborted).toBe(true)
  })

  it("garde visible le refus métier du POST après changement de recherche", async () => {
    post.mockResolvedValueOnce(Response.json({ error: "La récolte précède la plantation." }, { status: 400 }))
    render(createElement(SaisieRecoltePage))
    await pret()
    fireEvent.change(liste(), { target: { value: "501" } })
    await soumettre()
    expect(await screen.findByText("La récolte précède la plantation.")).toBeTruthy()
    chercher("Ancienne témoin")
    await screen.findByRole("option", { name: "#1 · Ancienne témoin" })
    expect(screen.getByText("La récolte précède la plantation.")).toBeTruthy()
    expect(liste().value).toBe("501")
  })
})

// Fiche du 2026-12-31 : la réponse lente de la première pesée vidait la cagette suivante, déjà tapée.
describe("Saisie de récolte : réponse lente", () => {
  const envoyerLentement = async () => {
    let repondre!: (r: Response) => void
    post.mockReturnValueOnce(new Promise<Response>((ok) => { repondre = ok }))
    render(createElement(SaisieRecoltePage))
    await pret()
    fireEvent.change(liste(), { target: { value: "501" } })
    await soumettre()
    return () => repondre(Response.json({ id: 900, unite: "kg" }, { status: 201 }))
  }
  const quantite = () => (screen.getByLabelText(/Quantité/) as HTMLInputElement).value

  it("la saisie suivante, tapée pendant l'envoi pour une autre culture, n'est pas vidée au retour", async () => {
    const repondre = await envoyerLentement()
    // Pendant l'envoi : une autre culture, cherchée puis choisie, et le poids de sa cagette.
    chercher("Ancienne témoin")
    await screen.findByRole("option", { name: "#1 · Ancienne témoin" })
    fireEvent.change(liste(), { target: { value: "1" } })
    expect(liste().value).toBe("1")
    fireEvent.change(screen.getByLabelText(/Quantité/), { target: { value: "3,75" } })
    repondre()
    await screen.findByText("Total session (1 saisie)")
    expect(quantite()).toBe("3,75")
    expect(liste().value).toBe("1")
  })

  it("la même culture, un autre poids tapé pendant l'envoi : il reste ; rien de retapé : le champ se vide", async () => {
    const repondre = await envoyerLentement()
    fireEvent.change(screen.getByLabelText(/Quantité/), { target: { value: "4,5" } })
    repondre()
    await screen.findByText("Total session (1 saisie)")
    expect(quantite()).toBe("4,5")
    cleanup()
    post.mockReset().mockResolvedValue(Response.json({ id: 901, unite: "kg" }))
    render(createElement(SaisieRecoltePage))
    await pret()
    fireEvent.change(liste(), { target: { value: "501" } })
    await soumettre()
    await screen.findByText("Total session (1 saisie)")
    expect(quantite()).toBe("")
  })
})

describe("Reprise d’une pesée sur l’écran", () => {
  afterEach(() => window.localStorage.clear())

  function ouvrir(dejaCharge: boolean, seconde = false) {
    const radis = {
      ...culture(5, "Radis"), porteePesee: "a".repeat(64),
      longueur: 10, planche: { id: "p", largeur: 1, longueur: 10, surface: 10 },
      espece: { id: "espece-5", nom: "Radis", rendement: 2, uniteRendement: "kg_m2" },
      recoltes: dejaCharge ? [{ id: 900 }] : [],
      totalRecolte: dejaCharge ? 2 : 0, totalRecolteParUnite: { kg: dejaCharge ? 2 : 0 },
    }
    fetchMock.mockImplementation((url, options) => {
      if (url === "/api/recoltes" && options?.method === "POST") return post()
      return Promise.resolve(Response.json({ data: [radis], totalPages: 1 }))
    })
    vi.stubGlobal("fetch", avecCleDeCreation(fetchMock as unknown as typeof fetch, async () => seconde))
    render(createElement(SaisieRecoltePage))
  }

  it.each([true, false])("compte la pesée une seule fois, déjà chargée ou non (%s)", async (chargee) => {
    post.mockResolvedValueOnce(Response.json({ id: 900, unite: "kg" }, {
      status: 201, headers: { "x-creation-deja-faite": new Date().toISOString() },
    }))
    ouvrir(chargee)
    await pret()
    fireEvent.change(liste(), { target: { value: "5" } })
    await soumettre()
    await screen.findByText("Total session (1 saisie)")
    expect(screen.getByText(/Déjà récolté/).textContent).toMatch(/: 2 kg/)
    expect(screen.getByText(/Restant estimé/).textContent).toMatch(/: 18 kg/)
  })

  // Fiche du 2026-12-31 : 3,125 kg pesés s'affichaient « Déjà récolté : 3,13 kg » et le reste 11,88 kg.
  it("le cumul pesé et le reste estimé gardent le gramme", async () => {
    post.mockResolvedValueOnce(Response.json({ id: 900, unite: "kg" }, { status: 201 }))
    ouvrir(false)
    await pret()
    fireEvent.change(liste(), { target: { value: "5" } })
    fireEvent.change(screen.getByLabelText("Date récolte"), { target: { value: "2026-11-18" } })
    fireEvent.change(screen.getByLabelText(/Quantité/), { target: { value: "3,125" } })
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer la récolte" }))
    await screen.findByText("Total session (1 saisie)")
    expect(screen.getByText(/Déjà récolté/).textContent).toMatch(/: 3,125 kg/)
    expect(screen.getByText(/Restant estimé/).textContent).toMatch(/: 16,875 kg/)
  })

  // Reprise de la fiche du 2027-01-01 : 2 kg/m² ne sont pas 2 bottes/m².
  it("unité changée ailleurs : la quantité reste, et l'ancien rendement ne sert plus d'estimation", async () => {
    post.mockResolvedValueOnce(Response.json({ error: "Cette culture se récolte en botte.", unite: "botte" }, { status: 400 }))
    ouvrir(false)
    await pret()
    fireEvent.change(liste(), { target: { value: "5" } })
    expect(screen.getByText(/Restant estimé/).textContent).toMatch(/: 20 kg/)
    await soumettre()
    await screen.findByText(/Pas d’estimation : le rendement de cette espèce ou la surface/)
    expect(screen.queryByText(/Restant estimé/)).toBeNull()
    expect((screen.getByLabelText(/Quantité/) as HTMLInputElement).value).toBe("2")
    post.mockResolvedValueOnce(Response.json({ id: 901, unite: "botte" }, { status: 201 }))
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer la récolte" }))
    await screen.findByText("Total session (1 saisie)")
    const envoyees = fetchMock.mock.calls.filter(([, options]) => options?.method === "POST").map(([, options]) => JSON.parse(options!.body as string).uniteAttendue)
    expect(envoyees).toEqual(["kg", "botte"])
  })

  it("unité changée ailleurs : une quantité proposée par l'estimation s'efface, 20 kg ne deviennent pas 20 bottes", async () => {
    post.mockResolvedValueOnce(Response.json({ error: "Cette culture se récolte en botte.", unite: "botte" }, { status: 400 }))
    ouvrir(false)
    await pret()
    fireEvent.change(liste(), { target: { value: "5" } })
    const champ = screen.getByLabelText(/Quantité/) as HTMLInputElement
    await waitFor(() => expect(champ.value).toBe("20"))
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer la récolte" }))
    await waitFor(() => expect(champ.value).toBe(""))
  })

  it("compte aussi la première cagette après la perte de sa réponse puis le choix d’en ajouter une seconde", async () => {
    post.mockRejectedValueOnce(new TypeError("Pas de connexion au serveur. Réessayez."))
      .mockResolvedValueOnce(Response.json({ id: 900, unite: "kg" }, {
        status: 201, headers: { "x-creation-deja-faite": new Date().toISOString() },
      }))
      .mockResolvedValueOnce(Response.json({ id: 901, unite: "kg" }, { status: 201 }))
    ouvrir(false, true)
    await pret()
    fireEvent.change(liste(), { target: { value: "5" } })
    await soumettre()
    expect((await screen.findByRole("alert")).textContent).toMatch(/connexion.*mêmes valeurs.*vérifiez d’abord les récoltes/)
    expect((screen.getByLabelText(/Quantité/) as HTMLInputElement).value).toBe("2")
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer la récolte" }))
    await screen.findByText("Total session (2 saisies)")
    expect(screen.getByText(/Déjà récolté/).textContent).toMatch(/: 4 kg/)
    expect(screen.getByText(/Restant estimé/).textContent).toMatch(/: 16 kg/)
    expect(screen.queryByRole("alert")).toBeNull()
  })

  // Fiche du 2027-01-02 : 1,625 kg corrigés à 2,625 kg au bureau, le téléphone affichait encore 1,625 kg.
  it.each([[false, 1, "3"], [true, 2, "5"]] as const)("relit le poids corrigé ailleurs quand l'envoi était déjà enregistré (seconde pesée : %s)", async (seconde, saisies, total) => {
    post.mockResolvedValueOnce(Response.json({ id: 900, unite: "kg", quantite: 2 }, {
      status: 201, headers: { "x-creation-deja-faite": new Date().toISOString() },
    })).mockResolvedValueOnce(Response.json({ id: 901, unite: "kg", quantite: 2 }, { status: 201 }))
    ouvrir(false, seconde)
    const simulacre = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((url, options) => url === "/api/cultures/5"
      ? Promise.resolve(Response.json({ id: 5, recoltes: [{ id: 900, quantite: 3, unite: "kg" }, ...(seconde ? [{ id: 901, quantite: 2, unite: "kg" }] : [])], totalRecolte: Number(total), totalRecolteParUnite: { kg: Number(total) } }))
      : simulacre(url, options))
    await pret()
    fireEvent.change(liste(), { target: { value: "5" } })
    await soumettre()
    await waitFor(() => expect(screen.getByText(/Déjà récolté/).textContent).toContain(`: ${total} kg`))
    expect(screen.getByText(`Total session (${saisies} saisie${saisies > 1 ? "s" : ""})`).parentElement?.textContent).toContain(`${total} kg`)
    expect((screen.getByLabelText(/Quantité/) as HTMLInputElement).value).toBe("")
    // La première cagette a été corrigée ; la seconde, qui vient de partir, garde son poids.
    expect(avis).toHaveBeenLastCalledWith(seconde
      ? { title: "Récolte enregistrée", description: "2 kg de Radis" }
      : { title: "Récolte déjà enregistrée, corrigée depuis", description: "3 kg de Radis" })
  })

  // Fiche du 2027-01-02 : annulée dans Tâches, la pesée était confirmée et son poids restait affiché.
  it("pesée retirée au bureau : le refus reste affiché, le cumul est relu et la saisie gardée", async () => {
    post.mockResolvedValueOnce(Response.json({ error: "Votre envoi précédent a été annulé depuis.", code: "ENVOI_ANNULE" }, { status: 409 }))
    ouvrir(true)
    const simulacre = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((url, options) => url === "/api/cultures/5"
      ? Promise.resolve(Response.json({ id: 5, recoltes: [], totalRecolte: 0, totalRecolteParUnite: {} }))
      : simulacre(url, options))
    await pret()
    fireEvent.change(liste(), { target: { value: "5" } })
    expect(screen.getByText(/Déjà récolté/).textContent).toMatch(/: 2 kg/)
    await soumettre()
    expect((await screen.findByRole("alert")).textContent).toContain("annulé depuis")
    await waitFor(() => expect(screen.queryByText(/Déjà récolté/)).toBeNull())
    expect(screen.queryByText(/Total session/)).toBeNull()
    expect((screen.getByLabelText(/Quantité/) as HTMLInputElement).value).toBe("2")
  })

  it("une pesée vendue en partie depuis garde son poids entier : personne ne l'a corrigée", async () => {
    post.mockResolvedValueOnce(Response.json({ id: 900, unite: "kg", quantite: 2 }, {
      status: 201, headers: { "x-creation-deja-faite": new Date().toISOString() },
    }))
    ouvrir(false)
    const simulacre = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((url, options) => url === "/api/cultures/5"
      ? Promise.resolve(Response.json({ id: 5, recoltes: [{ id: 900, quantite: 0.5, unite: "kg" }, { id: 950, quantite: 1.5, unite: "kg", recolteOrigineId: 900 }], totalRecolte: 2, totalRecolteParUnite: { kg: 2 } }))
      : simulacre(url, options))
    await pret()
    fireEvent.change(liste(), { target: { value: "5" } })
    await soumettre()
    await screen.findByText("Total session (1 saisie)")
    await waitFor(() => expect(avis).toHaveBeenLastCalledWith({ title: "Récolte enregistrée", description: "2 kg de Radis" }))
    expect(screen.getByText("Total session (1 saisie)").parentElement?.textContent).toContain("2 kg")
    expect(screen.getByText(/Déjà récolté/).textContent).toMatch(/: 2 kg/)
  })
})
