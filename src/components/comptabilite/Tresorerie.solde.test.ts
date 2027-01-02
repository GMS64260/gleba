// @vitest-environment jsdom
/**
 * QA-190 : « Relever » restait ouvert sur le téléphone pendant qu'on recomptait la caisse au bureau, et remplaçait ce
 * comptage sans le montrer. Le relevé part avec celui que la fenêtre montrait ; refusé, il se confirme après lecture.
 */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@/components/exploitation/ZoneSaisie", async (original) => ({ ...(await original<object>()), usePeutEcrire: () => true }))
const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
import { Tresorerie } from "./Tresorerie"

const caisse = (id: string, montant: number) => ({ id: null, nom: "Caisse", type: "caisse", solde: { id, jour: "2027-01-02", montant }, mouvements: 0, actuel: montant, releveAu: null })
let poche: object, lectures: number, reponses: Response[]
const envois: Array<Record<string, unknown>> = []
beforeEach(() => {
  vi.clearAllMocks()
  poche = caisse("a", 6086); lectures = 0; reponses = []; envois.length = 0
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") { envois.push(JSON.parse(String(init.body))); return reponses.shift()! }
    lectures += 1
    return Response.json({ data: { jour: "2027-01-02", devise: "EUR", depart: { total: 6086, poches: [poche], horsReleve: 0 }, flux: [], aTraiter: [], realises: [], previsions: [], manques: [] } })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const ouvrir = async (montant: string) => {
  render(createElement(Tresorerie))
  fireEvent.click(await screen.findByRole("button", { name: "Relever le solde, Caisse" }))
  fireEvent.change(await screen.findByLabelText("Solde"), { target: { value: montant } })
}
const enregistrer = async (nb: number) => {
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }))
  await waitFor(() => expect(envois).toHaveLength(nb))
}
const fait = () => Response.json({ data: { id: "z" } }, { status: 201 })

it.each([["FICHE_CHANGEE", "Un solde est déjà relevé, que cette fenêtre ne montrait pas : 52,86 €."], ["ENVOI_ANNULE", "Votre relevé de 72,86 € avait bien été enregistré, puis il a été remplacé : 52,86 €."]])("relevé remplacé ailleurs (%s) : la fenêtre le dit, garde la saisie, et un second envoi le remplace", async (code, error) => {
  await ouvrir("72,86")
  reponses = [Response.json({ error, code, actuel: { id: "b" } }, { status: 409 }), fait()]
  poche = caisse("b", 5286)
  await enregistrer(1)
  expect((await screen.findByRole("alert")).textContent).toContain("52,86")
  expect((screen.getByLabelText("Solde") as HTMLInputElement).value).toBe("72,86")
  // La page derrière montre déjà le comptage du bureau.
  await waitFor(() => expect(lectures).toBe(2))
  await enregistrer(2)
  expect(envois).toEqual([{ poche: { type: "caisse" }, jour: "2027-01-02", montant: 72.86, vu: "a" }, { poche: { type: "caisse" }, jour: "2027-01-02", montant: 72.86, vu: "b" }])
  await waitFor(() => expect(stables.toast).toHaveBeenCalledWith({ title: "Solde relevé" }))
})

it("un autre soir que celui affiché : la fenêtre dit qu'elle n'en montrait aucun", async () => {
  await ouvrir("50")
  fireEvent.change(screen.getByLabelText("Au soir du"), { target: { value: "2026-12-31" } })
  reponses = [fait()]
  await enregistrer(1)
  expect(envois[0]).toMatchObject({ jour: "2026-12-31", vu: null })
})

it("un refus ordinaire ne change pas ce que la fenêtre a lu", async () => {
  await ouvrir("50")
  reponses = [Response.json({ error: "Montant trop grand." }, { status: 400 }), fait()]
  await enregistrer(1)
  await screen.findByText("Montant trop grand.")
  await enregistrer(2)
  expect(envois[1]).toMatchObject({ vu: "a" })
})

// Contre-relecture du 2027-01-02 : la réponse perdue, « enregistrez de nouveau » créait un second compte.
it("un compte neuf qu'un envoi perdu avait créé : la fenêtre le vise ensuite, sans en créer un second", async () => {
  await ouvrir("72,86")
  fireEvent.change(screen.getByLabelText("Où"), { target: { value: "nouveau" } })
  reponses = [Response.json({ error: "Le compte « Compte courant » existe déjà, avec 52,86 €.", code: "FICHE_CHANGEE", actuel: { id: "b", compte: { id: "c1", nom: "Compte courant" } } }, { status: 409 }), fait()]
  await enregistrer(1)
  await screen.findByRole("alert")
  const ou = screen.getByLabelText("Où") as HTMLSelectElement
  expect([ou.value, ou.selectedOptions[0].textContent, screen.queryByLabelText("Nom du compte")]).toEqual(["c1", "Compte courant", null])
  await enregistrer(2)
  expect(envois.map((e) => [e.poche, e.vu])).toEqual([[{ type: "nouveau", nom: "Compte courant" }, null], [{ type: "banque", id: "c1" }, "b"]])
})

it("un envoi précédent abouti sous un autre montant : la page derrière se relit pour le montrer", async () => {
  await ouvrir("50")
  reponses = [Response.json({ error: "Votre envoi précédent avait bien été enregistré.", code: "DEJA_ENREGISTRE" }, { status: 409 })]
  await enregistrer(1)
  await waitFor(() => expect(lectures).toBe(2))
})
