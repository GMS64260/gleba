// @vitest-environment jsdom

/**
 * Page « Mes fertilisants » : les fiches de la ferme avant le catalogue, une
 * fiche du catalogue reprise à son compte, un refus du serveur rendu au champ
 * qu'il vise, et un retrait qui dit ce qu'il a fait.
 */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ContexteDroitEcriture } from "@/components/exploitation/ZoneSaisie"
import { MesFertilisants } from "./MesFertilisants"

const stables = vi.hoisted(() => ({ toast: vi.fn(), confirmer: vi.fn<(question: string, options?: object) => Promise<boolean>>(async () => true), role: "USER" }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: stables.confirmer }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "ferme", role: stables.role } } }) }))

const fiche = (extra: Record<string, unknown>) => ({ type: "amendement_organique", n: null, p: null, k: null, densite: null, nDisponiblePct: null, description: null, actif: true, personnel: false, ...extra })
const MIEN = fiche({ id: "c1", nom: "Compost du tas nord", n: 0.9, p: 0.45, k: 0.9, densite: 0.6, nDisponiblePct: 10, personnel: true, description: "Tas de 2025" })
const CATALOGUE = [
  fiche({ id: "Cendres de bois", nom: "Cendres de bois", type: "amendement_mineral", n: 0, p: 2, k: 6, densite: 0.6 }),
  fiche({ id: "Corne broyée", nom: "Corne broyée", type: "engrais_organique", n: 13, p: 0.5, k: 0, nDisponiblePct: 65 }),
]
let fiches: object[] = []
let reponseEcriture: () => Response = () => Response.json({ data: MIEN }, { status: 201 })
const fetchMock = vi.fn<typeof fetch>()
const ecritures = () => fetchMock.mock.calls.filter(([, init]) => init?.method).map(([url, init]) => ({ methode: init!.method, url: String(url), corps: init!.body ? JSON.parse(init!.body as string) : null }))
const propre = (texte: string | null | undefined) => (texte ?? "").replace(/[\u00a0\u202f]/g, " ")

const rendre = (peutEcrire = true) => render(createElement(ContexteDroitEcriture.Provider, { value: peutEcrire }, createElement(MesFertilisants)))
/** Lignes d'un groupe du tableau (0 : mes fertilisants, 1 : catalogue), sans sa ligne de titre. */
const lignesDuGroupe = (rang: number) =>
  within(within(screen.getByRole("table")).getAllByRole("rowgroup")[rang + 1]).getAllByRole("row").slice(1).map((l) => propre(l.textContent))

beforeEach(() => {
  stables.role = "USER"
  stables.toast.mockClear()
  stables.confirmer.mockClear()
  fiches = [MIEN, ...CATALOGUE]
  reponseEcriture = () => Response.json({ data: MIEN }, { status: 201 })
  fetchMock.mockReset().mockImplementation(async (_url, init) => (init?.method ? reponseEcriture() : Response.json({ data: fiches })))
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe("page Mes fertilisants", () => {
  it("montre les fiches de la ferme, puis le catalogue, avec les teneurs et un tiret pour l'inconnu", async () => {
    rendre()
    await screen.findByText("Compost du tas nord")
    const tableau = screen.getByRole("table")
    const groupes = within(tableau).getAllByRole("rowgroup").map((g) => propre(g.textContent))
    expect(groupes[1]).toContain("Mes fertilisants")
    expect(groupes[1]).toContain("Compost du tas nord")
    expect(groupes[2]).toContain("Catalogue Gleba")
    expect(groupes[2]).toContain("Corne broyée")
    // Une teneur inconnue se lit « non renseigné », jamais zéro.
    const corne = screen.getByText("Corne broyée").closest("tr")!
    expect(propre(corne.textContent)).toContain("Engrais organique")
    expect(within(corne).getAllByText("non renseigné").length).toBeGreaterThan(0)
    expect(propre(screen.getByText("Cendres de bois").closest("tr")!.textContent)).toContain("N-P₂O₅-K₂O 0-2-6")
    // Sous la largeur d'un ordinateur, tout se lit sous le nom : densité, azote disponible et note comprises.
    const mien = screen.getByText("Compost du tas nord").closest("tr")!
    const resume = mien.querySelector(".lg\\:hidden")!
    expect(propre(resume.textContent)).toBe("Amendement organique · N-P₂O₅-K₂O 0,9-0,45-0,9 · densité 0,6 kg/L · azote disponible 10 %")
    expect(within(mien).getByText("Tas de 2025").className).not.toContain("hidden")
    // Aucune colonne ne reste montrée entre téléphone et ordinateur sans son résumé.
    expect(screen.getByRole("table").innerHTML).not.toContain("md:table-cell")
  })

  it("explique quoi créer quand la ferme n'a encore aucune fiche", async () => {
    fiches = CATALOGUE
    rendre()
    expect(await screen.findByText(/Aucune fiche à vous pour l’instant/)).toBeTruthy()
    const reprises = screen.getAllByRole("button", { name: /^Ajouter aux miens/ })
    expect(reprises).toHaveLength(2)
    // Au téléphone le bouton garde un mot (« Ajouter »), pas une icône seule : le message ci-dessus le nomme.
    expect([...reprises[0].querySelectorAll("span")].map((x) => [x.textContent, x.className])).toEqual([["Ajouter", "sm:hidden"], ["Ajouter aux miens", "hidden sm:inline"]])
  })

  it("en consultation, ne propose ni création, ni modification, ni retrait", async () => {
    rendre(false)
    await screen.findByText("Compost du tas nord")
    expect(screen.queryByRole("button", { name: "Nouveau fertilisant" })).toBeNull()
    expect(screen.queryByRole("button", { name: /^Modifier/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /^Retirer/ })).toBeNull()
    expect(screen.queryByRole("button", { name: /^Ajouter aux miens/ })).toBeNull()
  })

  it("ne laisse modifier que ses fiches ; l'équipe Gleba corrige aussi le catalogue", async () => {
    const { unmount } = rendre()
    await screen.findByText("Compost du tas nord")
    expect(screen.getAllByRole("button", { name: /^Modifier/ }).map((b) => b.getAttribute("aria-label"))).toEqual(["Modifier Compost du tas nord"])
    unmount()
    stables.role = "ADMIN"
    rendre()
    await screen.findByText("Compost du tas nord")
    expect(screen.getAllByRole("button", { name: /^Modifier/ })).toHaveLength(3)
  })

  it("reprend une fiche du catalogue à son compte, valeurs préremplies, et ne la propose plus ensuite", async () => {
    rendre()
    // Le nom accessible commence par le texte visible du bouton (commande vocale).
    fireEvent.click(await screen.findByRole("button", { name: "Ajouter aux miens : Corne broyée" }))
    const dialogue = await screen.findByRole("dialog", { name: "Nouveau fertilisant" })
    const champ = (nom: string) => dialogue.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${nom}"]`)!
    expect([champ("nom").value, champ("type").value, champ("n").value, champ("p").value, champ("nDisponiblePct").value]).toEqual(["Corne broyée", "engrais_organique", "13", "0,5", "65"])
    fireEvent.change(champ("n"), { target: { value: "12,5" } })
    const reprise = fiche({ id: "c2", nom: "Corne broyée", type: "engrais_organique", n: 12.5, personnel: true })
    reponseEcriture = () => { fiches = [MIEN, reprise, ...CATALOGUE]; return Response.json({ data: reprise }, { status: 201 }) }
    fireEvent.submit(dialogue.querySelector("form")!)

    await waitFor(() => expect(stables.toast).toHaveBeenCalledWith({ title: "Fertilisant créé", description: "Corne broyée" }))
    // Les nombres partent tels qu'ils sont tapés : le serveur lit la virgule, et refuse ce qu'il ne sait pas lire.
    expect(ecritures()).toEqual([{ methode: "POST", url: "/api/stocks/fertilisants", corps: expect.objectContaining({ nom: "Corne broyée", type: "engrais_organique", n: "12,5", k: "0", densite: "" }) }])
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    await waitFor(() => expect(lignesDuGroupe(0)).toHaveLength(2))
    expect(screen.queryByRole("button", { name: "Ajouter aux miens : Corne broyée" })).toBeNull()
    // Le bouton qui avait ouvert le dialogue a disparu : le curseur revient à « Nouveau fertilisant », pas au début de la page.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Nouveau fertilisant" })))
  })

  it("rend le refus du serveur au champ qu'il désigne, et y ramène le curseur", async () => {
    rendre()
    fireEvent.click(await screen.findByRole("button", { name: "Nouveau fertilisant" }))
    const dialogue = await screen.findByRole("dialog", { name: "Nouveau fertilisant" })
    const nom = dialogue.querySelector<HTMLInputElement>('[name="nom"]')!
    fireEvent.change(nom, { target: { value: "compost du tas nord" } })
    reponseEcriture = () => Response.json({ error: "Vous avez déjà un fertilisant « Compost du tas nord ».", champ: "nom", conflit: "c1" }, { status: 409 })
    fireEvent.submit(dialogue.querySelector("form")!)

    const refus = await within(dialogue).findByRole("alert")
    expect(refus.textContent).toBe("Vous avez déjà un fertilisant « Compost du tas nord ».")
    expect(nom.getAttribute("aria-invalid")).toBe("true")
    expect(nom.getAttribute("aria-describedby")).toBe(refus.id)
    expect(document.activeElement).toBe(nom)
    // Corriger la saisie efface le refus périmé.
    fireEvent.change(nom, { target: { value: "Compost du tas sud" } })
    expect(within(dialogue).queryByRole("alert")).toBeNull()
    expect(stables.toast).not.toHaveBeenCalled()
  })

  it("propose à la part d'azote disponible le repère de la nature, sans écraser une valeur saisie", async () => {
    rendre()
    fireEvent.click(await screen.findByRole("button", { name: "Nouveau fertilisant" }))
    const dialogue = await screen.findByRole("dialog", { name: "Nouveau fertilisant" })
    const champ = (nom: string) => dialogue.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${nom}"]`)!
    fireEvent.change(champ("type"), { target: { value: "engrais_organique" } })
    expect(champ("nDisponiblePct").value).toBe("65")
    fireEvent.change(champ("type"), { target: { value: "amendement_organique" } })
    expect(champ("nDisponiblePct").value).toBe("15")
    fireEvent.change(champ("nDisponiblePct"), { target: { value: "8" } })
    fireEvent.change(champ("type"), { target: { value: "paillage" } })
    expect(champ("nDisponiblePct").value).toBe("8")
    expect(propre(dialogue.textContent)).toContain("Repère pour cette nature : 0 %.")
    // L'aide de la densité ne promet que les unités que le formulaire d'intervention propose.
    expect(propre(dialogue.textContent)).toContain("Sert à compter un apport noté en litres ou en mètres cubes.")
    // À la création, aucune fertilisation ne cite encore la fiche : pas d'avertissement d'unité.
    fireEvent.change(champ("type"), { target: { value: "liquide" } })
    expect(within(dialogue).getByRole("status").textContent).toBe("")
    // Les aides sont reliées à leur champ : un lecteur d'écran les annonce avec lui.
    const aide = (nom: string) => document.getElementById(champ(nom).getAttribute("aria-describedby")!)?.textContent ?? ""
    expect(propre(aide("densite"))).toContain("Sert à compter un apport noté en litres")
    expect(propre(aide("nDisponiblePct"))).toContain("Part de l’azote que la culture peut utiliser")
  })

  it("prévient qu'une fiche qui devient liquide, ou cesse de l'être, change l'unité des fertilisations importées", async () => {
    rendre()
    fireEvent.click(await screen.findByRole("button", { name: "Modifier Compost du tas nord" }))
    const dialogue = await screen.findByRole("dialog", { name: "Modifier le fertilisant" })
    const nature = dialogue.querySelector<HTMLSelectElement>('[name="type"]')!
    // La zone d'annonce existe avant d'avoir quelque chose à dire, et se tient sous « Nature ».
    const zone = within(dialogue).getByRole("status")
    expect(zone.textContent).toBe("")
    expect(nature.parentElement!.contains(zone)).toBe(true)
    fireEvent.change(nature, { target: { value: "liquide" } })
    expect(propre(zone.textContent)).toContain("seront lues en litres, et comptées seulement si la densité est renseignée")
    fireEvent.change(nature, { target: { value: "engrais_organique" } })
    expect(zone.textContent).toBe("")
  })

  it("montre le refus d'une teneur sous son champ, et marque ce champ", async () => {
    rendre()
    fireEvent.click(await screen.findByRole("button", { name: "Nouveau fertilisant" }))
    const dialogue = await screen.findByRole("dialog", { name: "Nouveau fertilisant" })
    fireEvent.change(dialogue.querySelector('[name="nom"]')!, { target: { value: "Sac" } })
    reponseEcriture = () => Response.json({ error: "Teneur en potasse : un pourcentage, 100 au plus.", champ: "k" }, { status: 400 })
    fireEvent.submit(dialogue.querySelector("form")!)
    const refus = await within(dialogue).findByRole("alert")
    const potasse = dialogue.querySelector<HTMLInputElement>('[name="k"]')!
    // Dans la cellule de la potasse, pas sous la grille des trois teneurs.
    expect(potasse.parentElement!.contains(refus)).toBe(true)
    expect(potasse.getAttribute("aria-invalid")).toBe("true")
    expect(potasse.className).toContain("aria-[invalid=true]:border-red-600")
    expect(document.activeElement).toBe(potasse)
  })

  it("corrige une fiche en n'envoyant sa nature que si elle change, et prévient que les apports sont recalculés", async () => {
    fiches = [fiche({ ...MIEN, type: "Organique" }), ...CATALOGUE]
    rendre()
    fireEvent.click(await screen.findByRole("button", { name: "Modifier Compost du tas nord" }))
    const dialogue = await screen.findByRole("dialog", { name: "Modifier le fertilisant" })
    expect(propre(dialogue.textContent)).toContain("Corriger une teneur recalcule aussi les apports déjà notés avec cette fiche.")
    // L'ancienne nature en texte libre reste lisible dans la liste.
    expect(dialogue.querySelector<HTMLSelectElement>('[name="type"]')!.selectedOptions[0].textContent).toBe("Organique (ancien classement)")
    fireEvent.change(dialogue.querySelector('[name="k"]')!, { target: { value: "" } })
    reponseEcriture = () => Response.json({ data: MIEN })
    fireEvent.submit(dialogue.querySelector("form")!)
    await waitFor(() => expect(stables.toast).toHaveBeenCalledWith({ title: "Fertilisant modifié", description: "Compost du tas nord" }))
    const [{ methode, corps }] = ecritures()
    expect(methode).toBe("PATCH")
    // Seul le champ changé part, avec la valeur que la fiche montrait.
    expect(corps).toEqual({ id: "c1", k: "", lues: { k: MIEN.k } })
  })

  // Fiche du 2027-01-01 : la note enregistrée au bureau ramenait l'azote corrigé entre-temps au téléphone.
  it("corrigée ailleurs sur le même champ : rien n'est écrasé, la saisie reste et le choix se confirme", async () => {
    rendre()
    fireEvent.click(await screen.findByRole("button", { name: "Modifier Compost du tas nord" }))
    const dialogue = await screen.findByRole("dialog", { name: "Modifier le fertilisant" })
    const champ = (nom: string) => dialogue.querySelector<HTMLInputElement>(`[name="${nom}"]`)!
    fireEvent.change(champ("n"), { target: { value: "5" } })
    reponseEcriture = () => Response.json({ error: "Cette fiche a été modifiée ailleurs.", code: "FICHE_CHANGEE", data: { ...MIEN, n: 8.5, p: 2, type: "engrais_organique" } }, { status: 409 })
    fireEvent.submit(dialogue.querySelector("form")!)
    expect(propre((await within(dialogue).findByRole("alert")).textContent)).toContain("nature, maintenant « Engrais organique » ; azote, maintenant « 8,5 » ; phosphore, maintenant « 2 ». Rien n’a été enregistré. Votre saisie est gardée")
    // Le phosphore corrigé ailleurs s'affiche ; l'azote garde la saisie.
    expect([champ("n").value, champ("p").value]).toEqual(["5", "2"])
    reponseEcriture = () => Response.json({ data: { ...MIEN, n: 5, p: 2 } })
    fireEvent.submit(dialogue.querySelector("form")!)
    await waitFor(() => expect(ecritures()).toHaveLength(2))
    expect(ecritures()[1].corps).toEqual({ id: "c1", n: "5", lues: { n: 8.5 } })
  })

  it("retire une fiche après confirmation, et dit si elle a été effacée ou seulement retirée des listes", async () => {
    rendre()
    reponseEcriture = () => Response.json({ success: true, supprime: false })
    fireEvent.click(await screen.findByRole("button", { name: "Retirer Compost du tas nord" }))
    await waitFor(() => expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Fertilisant retiré des listes" })))
    expect(stables.confirmer.mock.calls[0][0]).toContain("ses apports restent comptés")
    expect(ecritures()).toEqual([{ methode: "DELETE", url: "/api/stocks/fertilisants?id=c1", corps: null }])

    reponseEcriture = () => Response.json({ success: true, supprime: true })
    fireEvent.click(screen.getByRole("button", { name: "Retirer Compost du tas nord" }))
    await waitFor(() => expect(stables.toast).toHaveBeenCalledWith({ title: "Fertilisant effacé" }))
    // La ligne va disparaître : le curseur est rendu à un bouton qui reste.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Nouveau fertilisant" }))
  })

  it("ne retire rien si la question est refusée", async () => {
    stables.confirmer.mockResolvedValueOnce(false)
    rendre()
    fireEvent.click(await screen.findByRole("button", { name: "Retirer Compost du tas nord" }))
    await waitFor(() => expect(stables.confirmer).toHaveBeenCalled())
    expect(ecritures()).toEqual([])
    // La question refusée, le curseur revient au bouton qui l'a posée.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Retirer Compost du tas nord" })))
  })

  it("montre les fiches retirées sur demande, et les remet dans les listes", async () => {
    rendre()
    await screen.findByText("Compost du tas nord")
    fiches = [fiche({ ...MIEN, actif: false }), ...CATALOGUE]
    fireEvent.click(screen.getByLabelText("Afficher les fiches retirées"))
    await screen.findByText("Retirée des listes")
    expect(fetchMock.mock.calls.at(-1)![0]).toBe("/api/stocks/fertilisants?inactifs=1")
    expect(screen.queryByRole("button", { name: "Retirer Compost du tas nord" })).toBeNull()
    reponseEcriture = () => Response.json({ data: MIEN })
    fireEvent.click(screen.getByRole("button", { name: "Remettre Compost du tas nord dans les listes" }))
    await waitFor(() => expect(stables.toast).toHaveBeenCalledWith({ title: "Fertilisant remis dans les listes" }))
    expect(ecritures()).toEqual([{ methode: "PATCH", url: "/api/stocks/fertilisants", corps: { id: "c1", actif: true } }])
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Nouveau fertilisant" }))
  })

  it("dit qu'une lecture a échoué au lieu d'afficher une liste vide, et permet de réessayer", async () => {
    fetchMock.mockImplementationOnce(async () => Response.json({ error: "Erreur lors de la lecture des fertilisants" }, { status: 500 }))
    rendre()
    expect((await screen.findByRole("alert")).textContent).toContain("Les fertilisants n’ont pas pu être lus.")
    expect(screen.queryByText("Catalogue Gleba")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))
    expect(await screen.findByText("Compost du tas nord")).toBeTruthy()
  })
})
