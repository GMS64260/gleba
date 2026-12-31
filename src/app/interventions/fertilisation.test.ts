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
  { id: "Compost maison", nom: "Compost maison", type: "Organique", n: 1.5, p: 0.8, k: 1.2, densite: null },
  { id: "Corne broyée", nom: "Corne broyée", type: "Organique", n: 13, p: 0.5, k: 0, densite: null },
]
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
  fetchMock.mockReset().mockImplementation(async (url, init) => {
    if (init?.method) return Response.json({ id: 41 })
    if (String(url).startsWith("/api/interventions?")) return Response.json({ data: lignes, stats: null })
    if (String(url).startsWith("/api/stocks/fertilisants")) return Response.json({ data: CATALOGUE })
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
    expect(apercu()).not.toContain("hors catalogue")
    expect(champ("fertilisantId")!.value).toBe("")
    fireEvent.click(screen.getByRole("button", { name: "Choisir cette fiche" }))
    expect(champ("fertilisantId")!.value).toBe("Compost maison")
    expect(apercu()).toContain("Cet apport : N 0,3 kg · P₂O₅ 0,16 kg · K₂O 0,24 kg.")
    await enregistrer()
    expect(corps()).toMatchObject({ fertilisantId: "Compost maison", intrantNom: "Compost maison" })
  })

  it("prévient qu'un produit absent du catalogue n'est pas compté", async () => {
    await modifier({ fertilisantId: null, intrantNom: "Compost du voisin" })
    expect(apercu()).toContain("Produit hors catalogue")
    expect(screen.queryByRole("button", { name: "Choisir cette fiche" })).toBeNull()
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
