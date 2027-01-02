// @vitest-environment jsdom
/** QA-187 et QA-188 à l'écran : la saisie rapide n'envoie que ce qui a changé, un refus garde la saisie et relit la liste. */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest"
import { OperationsTab } from "./OperationsTab"

const toast = vi.hoisted(() => vi.fn())
const confirmer = vi.hoisted(() => vi.fn())
vi.mock("@/lib/global-dialog", async (original) => ({ ...(await original<object>()), confirmDialog: confirmer }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => "EUR" }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/verger", useSearchParams: () => new URLSearchParams() }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "acteur-fictif" } }, status: "authenticated" }) }))

const arbre = { id: 9, nom: "Pommier fictif", type: "fruitier", espece: "Pommier", variete: null }
const taille = (plus: object = {}) => ({
  id: 1, arbreId: 9, arbre, date: "2027-01-01T00:00:00.000Z", type: "taille", description: "Cour", produit: null, quantite: null, unite: null, cout: 12.5, tempsHeures: null,
  datePrevue: null, fenetreDebut: null, dateLimite: null, abandonneeLe: null, fait: true, notes: null, materiel: [], ...plus,
})
let liste: object[], reponses: Response[]
const envois = () => vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "PUT").map(([, init]) => JSON.parse(String(init!.body)))
const lectures = () => vi.mocked(fetch).mock.calls.filter(([url, init]) => String(url).startsWith("/api/arbres/operations?") && !init?.method).length

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})
beforeEach(() => {
  liste = [taille()]; reponses = []; toast.mockClear(); confirmer.mockReset()
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => init?.method ? reponses.shift()! : Response.json(
    url.startsWith("/api/arbres/operations") ? liste : url === "/api/arbres" ? [arbre] : { data: [] },
  )))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const saisirTemps = async () => {
  render(createElement(OperationsTab, { annee: 2027 }))
  fireEvent.click((await screen.findAllByRole("button", { name: /(Saisir|Modifier) le temps/ }))[0])
  return within(await screen.findByRole("dialog"))
}

it("noter la durée n'envoie pas le coût, et dit celui qui a été corrigé entre-temps", async () => {
  const fenetre = await saisirTemps()
  fireEvent.change(fenetre.getByLabelText("Temps de travail (h)"), { target: { value: "1,75" } })
  reponses = [Response.json(taille({ cout: 18.75, tempsHeures: 1.75 }))]
  fireEvent.click(fenetre.getByRole("button", { name: "Enregistrer" }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: "Coût et temps enregistrés", description: "Le coût, corrigé entre-temps sur un autre écran, reste à 18,75 €." }))
  expect(envois()).toEqual([{ tempsHeures: 1.75, vu: { tempsHeures: null } }])
  expect(screen.getByTestId("cout-operations-annee").textContent).toMatch(/18,75/)
})

it("rien de changé : la fenêtre se ferme sans rien envoyer", async () => {
  const fenetre = await saisirTemps()
  fireEvent.click(fenetre.getByRole("button", { name: "Enregistrer" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  expect(envois()).toEqual([])
})

it("coût corrigé des deux côtés : la saisie reste, et un second envoi remplace en connaissance de cause", async () => {
  const fenetre = await saisirTemps()
  fireEvent.change(fenetre.getByLabelText("Coût (€)"), { target: { value: "10" } })
  reponses = [
    Response.json({ error: "Corrigé entre-temps sur un autre écran : coût, maintenant 18,75.", code: "FICHE_CHANGEE", actuel: { cout: 18.75 } }, { status: 409 }),
    Response.json(taille({ cout: 10 })),
  ]
  fireEvent.click(fenetre.getByRole("button", { name: "Enregistrer" }))
  expect((await fenetre.findByRole("alert")).textContent).toContain("maintenant 18,75")
  expect((fenetre.getByLabelText("Coût (€)") as HTMLInputElement).value).toBe("10")
  fireEvent.click(fenetre.getByRole("button", { name: "Enregistrer" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  expect(envois()).toEqual([{ cout: 10, vu: { cout: 12.5 } }, { cout: 10, vu: { cout: 18.75 } }])
})

it("correction de la fiche : même règle, et la liste se relit si la personne renonce", async () => {
  render(createElement(OperationsTab, { annee: 2027 }))
  // Sur ordinateur, la ligne entière ouvre le dossier.
  fireEvent.click(await screen.findByText("Cour"))
  const dossier = within(await screen.findByRole("dialog"))
  fireEvent.click(dossier.getByRole("button", { name: "Corriger" }))
  fireEvent.change(dossier.getByLabelText(/^Coût/), { target: { value: "10" } })
  reponses = [
    Response.json({ error: "Corrigé entre-temps", code: "FICHE_CHANGEE", actuel: { cout: 18.75 } }, { status: 409 }),
    Response.json({ error: "Corrigé entre-temps", code: "FICHE_CHANGEE", actuel: { cout: 20 } }, { status: 409 }),
  ]
  for (let i = 0; i < 2; i++) {
    fireEvent.click(dossier.getByRole("button", { name: "Enregistrer la correction" }))
    await waitFor(() => expect(envois()).toHaveLength(i + 1))
    await waitFor(() => expect((dossier.getByRole("button", { name: "Enregistrer la correction" }) as HTMLButtonElement).disabled).toBe(false))
  }
  // La durée et la consigne, intactes, ne partent jamais.
  expect(envois()).toEqual([{ cout: 10, vu: { cout: 12.5 } }, { cout: 10, vu: { cout: 18.75 } }])
  const avant = lectures()
  liste = [taille({ cout: 20 })]
  fireEvent.click(dossier.getByRole("button", { name: "Annuler" }))
  await waitFor(() => expect(lectures()).toBe(avant + 1))
  await waitFor(() => expect(screen.getByTestId("cout-operations-annee").textContent).toMatch(/20,00/))
})

it("replanifié ici, noté fait ailleurs : le dossier se relit au lieu de redater le travail", async () => {
  liste = [taille({ fait: false, datePrevue: "2027-01-01T00:00:00.000Z" })]
  render(createElement(OperationsTab, { annee: 2027 }))
  fireEvent.click(await screen.findByText("Cour"))
  const dossier = within(await screen.findByRole("dialog"))
  fireEvent.click(dossier.getByRole("button", { name: "Corriger" }))
  fireEvent.change(dossier.getByLabelText(/^Date/), { target: { value: "2027-01-09" } })
  reponses = [Response.json({ error: "Ce travail a été noté fait le 02/01/2027 sur un autre écran.", code: "FICHE_CHANGEE", actuel: { fait: true } }, { status: 409 })]
  liste = [taille({ date: "2027-01-02T00:00:00.000Z", datePrevue: "2027-01-01T00:00:00.000Z" })]
  const avant = lectures()
  fireEvent.click(dossier.getByRole("button", { name: "Enregistrer la correction" }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ variant: "destructive", title: "Correction non enregistrée", description: "Ce travail a été noté fait le 02/01/2027 sur un autre écran." }))
  expect(envois()).toEqual([{ date: "2027-01-09", datePrevue: "2027-01-09", vu: { date: "2027-01-01T00:00:00.000Z", datePrevue: "2027-01-01T00:00:00.000Z", fait: false } }])
  await waitFor(() => expect(lectures()).toBe(avant + 1))
  expect(screen.queryByRole("button", { name: "Enregistrer la correction" })).toBeNull()
})

it.each([[true, 2], [false, 1]])("« Fait » après l'arrachage : le dernier jour en place est proposé (accepté : %s)", async (accepte, nb) => {
  liste = [taille({ type: "greffe", fait: false, datePrevue: "2027-01-02T00:00:00.000Z", cout: 8.75 })]
  render(createElement(OperationsTab, { annee: 2027 }))
  const bouton = (await screen.findAllByRole("button", { name: /^Fait : Greffe/ }))[0]
  confirmer.mockResolvedValue(accepte)
  reponses = [
    Response.json({ error: "« Pommier fictif » a été retiré le 01/01/2027.", champ: "date", motif: "« Pommier fictif » a été retiré le 01/01/2027.", dernierJour: "2027-01-01" }, { status: 409 }),
    Response.json(taille({ type: "greffe", cout: 8.75 })),
  ]
  fireEvent.click(bouton)
  await waitFor(() => expect(confirmer).toHaveBeenCalledWith(expect.stringMatching(/^« Pommier fictif » a été retiré le 01\/01\/2027\. Si le travail a été fait avant/), expect.objectContaining({ title: "Noter ce travail au 01/01/2027 ?", variant: "default" })))
  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  expect(envois()).toHaveLength(nb)
  expect(envois()[nb - 1]).toMatchObject({ fait: true, ...(accepte ? { date: "2027-01-01" } : {}) })
  expect(toast.mock.calls[0][0].variant).toBe(accepte ? undefined : "destructive")
})

it("« Fait » refusé sur un arbre retiré : le motif s'affiche et la liste se relit", async () => {
  liste = [taille({ type: "greffe", fait: false, datePrevue: "2027-01-02T00:00:00.000Z", cout: 8.75 })]
  render(createElement(OperationsTab, { annee: 2027 }))
  const bouton = (await screen.findAllByRole("button", { name: /^Fait : Greffe/ }))[0]
  const avant = lectures()
  reponses = [Response.json({ error: "« Pommier fictif » a été retiré le 01/01/2027.", champ: "date" }, { status: 409 })]
  liste = []
  fireEvent.click(bouton)
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ variant: "destructive", title: "Mise à jour refusée", description: "« Pommier fictif » a été retiré le 01/01/2027." }))
  await waitFor(() => expect(lectures()).toBe(avant + 1))
  await waitFor(() => expect(screen.queryByRole("button", { name: /^Fait : Greffe/ })).toBeNull())
})
