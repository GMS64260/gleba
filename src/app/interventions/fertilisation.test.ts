// @vitest-environment jsdom

/**
 * Formulaire d'intervention, pour une fertilisation : le fertilisant choisi au
 * catalogue et le nom noté ne se perdent pas pendant la saisie.
 */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import InterventionsPage from "./page"

const { session, toast } = vi.hoisted(() => ({ session: { user: { id: "ferme-fictive" } }, toast: vi.fn() }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: session }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: async () => true }))

const CATALOGUE = [
  { id: "Compost maison", nom: "Compost maison", type: "Organique", n: 1.5, p: 0.8, k: 1.2, densite: null, personnel: false },
  { id: "Corne broyée", nom: "Corne broyée", type: "Organique", n: 13, p: 0.5, k: 0, densite: null, personnel: false },
]
/** Fiches propres à la ferme, lues avec le catalogue quand un essai en pose. */
let fichesDeLaFerme: object[] = []
const base = {
  id: 41, date: "2026-03-10T00:00:00.000Z", type: "fertilisation", fait: true, source: "intervention",
  plancheId: "p1", plancheNom: "Nord 1", dureeMinutes: 15, nbPersonnes: 1, version: 0,
  intrantQuantite: 20, intrantUnite: "kg", intrantCout: null, intrantNumLot: null,
}
let lignes: unknown[] = []
const fetchMock = vi.fn<typeof fetch>()
const corps = () => JSON.parse(fetchMock.mock.calls.filter(([, init]) => init?.method).at(-1)![1]!.body as string)
const champ = (nom: string) => document.getElementsByName(nom)[0] as HTMLInputElement | HTMLSelectElement | undefined
const changer = (nom: string, value: string) => fireEvent.change(champ(nom)!, { target: { value } })
const propre = (texte: string | null | undefined) => (texte ?? "").replace(/[\u00a0\u202f]/g, " ")
const apercu = () => propre([...document.querySelectorAll('[role="dialog"] p[aria-live]')].map((p) => p.textContent).join(" | "))

beforeEach(() => {
  window.history.replaceState(null, "", "/interventions?annee=2026")
  fichesDeLaFerme = []
  fetchMock.mockReset().mockImplementation(async (url, init) => {
    if (init?.method === "POST" && String(url) === "/api/stocks/fertilisants") {
      const fiche = { id: "fiche-neuve", personnel: true, actif: true, ...JSON.parse(init.body as string), n: 1, p: 0.5, k: 0.9, densite: null }
      fichesDeLaFerme = [fiche]
      return Response.json({ data: fiche }, { status: 201 })
    }
    if (init?.method) return Response.json({ id: 41 })
    if (String(url).startsWith("/api/interventions?")) return Response.json({ data: lignes, stats: null })
    if (String(url).startsWith("/api/stocks/fertilisants")) return Response.json({ data: [...fichesDeLaFerme, ...CATALOGUE] })
    if (String(url).startsWith("/api/planches")) return Response.json({ data: [{ id: "p1", nom: "Nord 1" }] })
    return Response.json({ data: [] })
  })
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

/** Ouvre le formulaire de modification de la ligne, catalogue lu. */
async function modifier(ligne: object) {
  lignes = [{ ...base, ...ligne }]
  render(createElement(InterventionsPage))
  fireEvent.click(await screen.findByRole("button", { name: /^Modifier/ }))
  await screen.findByRole("dialog")
  await waitFor(() => expect([...(champ("fertilisantId") as HTMLSelectElement).options].map((o) => o.value)).toContain("Corne broyée"))
}
const enregistrer = async () => {
  fireEvent.submit(document.querySelector('[role="dialog"] form')!)
  await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method)).toBe(true))
}

describe("fertilisation dans le formulaire d'intervention", () => {
  it("retrouve le fertilisant choisi quand le type change puis redevient « Fertilisation »", async () => {
    await modifier({ fertilisantId: "Compost maison", intrantNom: "Compost maison" })
    changer("type", "desherbage")
    expect(champ("fertilisantId")).toBeUndefined()
    changer("type", "fertilisation")
    expect(champ("fertilisantId")!.value).toBe("Compost maison")
    expect(apercu()).toContain("Cet apport : N 0,3 kg")
    await enregistrer()
    expect(corps()).toMatchObject({ type: "fertilisation", fertilisantId: "Compost maison", intrantNom: "Compost maison" })
  })

  it("n'envoie pas le fertilisant d'une intervention devenue autre chose, et garde le nom noté", async () => {
    await modifier({ fertilisantId: "Compost maison", intrantNom: "Compost maison" })
    changer("type", "desherbage")
    await enregistrer()
    expect(corps()).toMatchObject({ type: "desherbage", fertilisantId: "", intrantNom: "Compost maison" })
  })

  it("rend le nom tapé à la main quand on renonce à la fiche essayée", async () => {
    await modifier({ fertilisantId: null, intrantNom: "Compost du voisin, tas n° 2" })
    changer("fertilisantId", "Corne broyée")
    expect(champ("intrantNom")).toBeUndefined()
    changer("fertilisantId", "")
    expect(champ("intrantNom")!.value).toBe("Compost du voisin, tas n° 2")
    await enregistrer()
    expect(corps()).toMatchObject({ fertilisantId: "", intrantNom: "Compost du voisin, tas n° 2" })
  })

  it("montre le nom noté quand il diffère de la fiche, et le garde à l'enregistrement", async () => {
    await modifier({ fertilisantId: "Compost maison", intrantNom: "Compost du tas n° 2" })
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("Noté « Compost du tas n° 2 » sur cette intervention.")
    await enregistrer()
    expect(corps()).toMatchObject({ fertilisantId: "Compost maison", intrantNom: "Compost du tas n° 2" })
  })

  it("ne répète pas le nom de la fiche quand le nom noté est le sien", async () => {
    await modifier({ fertilisantId: "Compost maison", intrantNom: "compost  maison" })
    expect(document.querySelector('[role="dialog"]')!.textContent).not.toContain("Noté «")
  })

  it("propose la fiche du catalogue à un produit tapé sous son nom, sans la choisir d'office", async () => {
    await modifier({ fertilisantId: null, intrantNom: "compost maison" })
    expect(apercu()).toContain("« Compost maison » est au catalogue.")
    expect(apercu()).not.toContain("sans fiche")
    expect(champ("fertilisantId")!.value).toBe("")
    const proposition = screen.getByRole("button", { name: "Choisir cette fiche" })
    // Un lien dans une phrase se reconnaît sans survol, et se tient sous le nom, pas après la quantité et le coût.
    expect(proposition.className).toContain("underline")
    expect(champ("intrantNom")!.closest("div")!.parentElement!.contains(proposition)).toBe(true)
    fireEvent.click(proposition)
    expect(champ("fertilisantId")!.value).toBe("Compost maison")
    // Le bouton a disparu avec le choix : le curseur est au sélecteur.
    expect(document.activeElement).toBe(champ("fertilisantId"))
    expect(apercu()).toContain("Cet apport : N 0,3 kg · P₂O₅ 0,16 kg · K₂O 0,24 kg.")
    await enregistrer()
    expect(corps()).toMatchObject({ fertilisantId: "Compost maison", intrantNom: "Compost maison" })
  })

  it("prévient qu'un produit sans fiche n'est pas compté", async () => {
    await modifier({ fertilisantId: null, intrantNom: "Compost du voisin" })
    expect(apercu()).toContain("Produit sans fiche")
    expect(screen.queryByRole("button", { name: "Choisir cette fiche" })).toBeNull()
  })

  it("range les fiches de la ferme avant le catalogue, et préfère la sienne à l'homonyme du catalogue", async () => {
    fichesDeLaFerme = [{ id: "c1", nom: "Compost maison", type: "amendement_organique", n: 0.9, p: 0.4, k: 0.9, densite: 0.6, personnel: true }]
    await modifier({ fertilisantId: null, intrantNom: "compost maison" })
    const groupes = [...(champ("fertilisantId") as HTMLSelectElement).querySelectorAll("optgroup")]
    expect(groupes.map((g) => [g.label, [...g.querySelectorAll("option")].map((o) => o.value)])).toEqual([
      ["Mes fertilisants", ["c1"]],
      ["Catalogue Gleba", ["Compost maison", "Corne broyée"]],
    ])
    expect(apercu()).toContain("« Compost maison » est dans vos fertilisants.")
    fireEvent.click(screen.getByRole("button", { name: "Choisir cette fiche" }))
    expect(champ("fertilisantId")!.value).toBe("c1")
  })

  it("crée la fiche d'un produit sans quitter la saisie : elle devient le fertilisant choisi, et l'intervention n'est pas envoyée", async () => {
    await modifier({ fertilisantId: null, intrantNom: "Compost du voisin" })
    fireEvent.click(screen.getByRole("button", { name: "Créer sa fiche" }))
    const fiche = await screen.findByRole("dialog", { name: "Nouveau fertilisant" })
    // Le nom déjà tapé est repris.
    const nom = fiche.querySelector<HTMLInputElement>('input[name="nom"]')!
    expect(nom.value).toBe("Compost du voisin")
    fireEvent.change(fiche.querySelector('input[name="n"]')!, { target: { value: "1" } })
    fireEvent.submit(fiche.querySelector("form")!)

    await waitFor(() => expect(champ("fertilisantId")!.value).toBe("fiche-neuve"))
    // « Créer sa fiche » a disparu avec le choix de la fiche : le curseur revient au sélecteur, pas au début du formulaire.
    await waitFor(() => expect(document.activeElement).toBe(champ("fertilisantId")))
    const envois = fetchMock.mock.calls.filter(([, init]) => init?.method).map(([url, init]) => `${init!.method} ${String(url)}`)
    expect(envois).toEqual(["POST /api/stocks/fertilisants"])
    expect(JSON.parse(fetchMock.mock.calls.find(([, init]) => init?.method)![1]!.body as string)).toMatchObject({ nom: "Compost du voisin", n: "1", p: "", type: null })
    // La liste relue montre la fiche parmi celles de la ferme, et l'apport se calcule.
    await waitFor(() => expect((champ("fertilisantId") as HTMLSelectElement).querySelector('optgroup[label="Mes fertilisants"] option')?.textContent).toContain("Compost du voisin"))
    expect(apercu()).toContain("Cet apport : N 0,2 kg")
    await enregistrer()
    expect(corps()).toMatchObject({ fertilisantId: "fiche-neuve", intrantNom: "Compost du voisin" })
  })

  it("crée une fertilisation depuis le lien de la planche : type, planche et fiche pré-remplis", async () => {
    window.history.replaceState(null, "", `/interventions?prefill=${encodeURIComponent("type=fertilisation&plancheId=p1")}`)
    render(createElement(InterventionsPage))
    await screen.findByRole("dialog")
    await waitFor(() => expect((champ("fertilisantId") as HTMLSelectElement).options.length).toBe(3))
    changer("fertilisantId", "Corne broyée")
    changer("intrantQuantite", "1,5")
    changer("dureeMinutes", "20")
    expect(apercu()).toContain("Cet apport : N 0,2 kg")
    await enregistrer()
    expect(corps()).toMatchObject({ type: "fertilisation", plancheId: "p1", cultureId: null, fertilisantId: "Corne broyée", intrantNom: "Corne broyée" })
  })

  it("affiche l'apport calculé d'une ligne reliée, même sans nom ni lot notés", async () => {
    const apport = { n: 0.3, p2o5: 0.16, k2o: 0.24, nonCalcule: null }
    lignes = [{ ...base, notes: "Épandu avant la pluie", fertilisantId: "Compost maison", intrantNom: null, apport }]
    const { container } = render(createElement(InterventionsPage))
    await screen.findByRole("button", { name: /^Modifier/ })
    for (const bouton of container.querySelectorAll('button[aria-expanded="false"]')) fireEvent.click(bouton)
    expect(propre(container.textContent)).toContain("Apport : N 0,3 kg · P₂O₅ 0,16 kg · K₂O 0,24 kg")
  })
})
