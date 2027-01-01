// @vitest-environment jsdom
/**
 * Fiche du 2026-12-31 : la fenêtre « Traiter » restée ouverte reportait une échéance qu'un autre poste venait de
 * relier à sa facture, et la sortie attendue doublait. Le geste dit le traitement que la fenêtre montrait ;
 * refusé, rien n'est enregistré et la trésorerie se relit.
 */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@/components/exploitation/ZoneSaisie", async (original) => ({ ...(await original<object>()), usePeutEcrire: () => true }))
const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
import { Tresorerie } from "./Tresorerie"

const echeance = { cle: "prevision:p1:2027-01-01", jour: "2027-01-01", montant: -16_835, statut: "engage", libelle: "Aliment fictif", nature: "charges", atelier: "elevage", enRetardDepuis: null, lien: null, prevision: { id: "p1", occurrence: "2027-01-01", vu: "etat=prevue" }, piece: null }
const prevision = { id: "p1", sens: "sortie", libelle: "Aliment fictif", nature: "charges", montant: 16_835, jour: "2027-01-01", rythme: "unique", jusquAu: null, engagee: true, atelier: "elevage", notes: null, version: 1, occurrences: [] as object[] }
const lecture = (plus: object = {}) => ({ data: { jour: "2027-01-01", devise: "EUR", depart: { total: 100_000, poches: [], horsReleve: 0 }, flux: [echeance], aTraiter: [echeance], realises: [], previsions: [prevision], manques: [], ...plus } })

let lectures: number
let servie: () => object
let reponse: () => Response
const envois: Array<Record<string, unknown>> = []
beforeEach(() => {
  vi.clearAllMocks()
  lectures = 0
  envois.length = 0
  servie = () => lecture()
  reponse = () => Response.json({ data: { previsionId: "p1" } })
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "PUT") { envois.push(JSON.parse(String(init.body))); return reponse() }
    if (String(url).includes("/tresorerie/occurrences")) return Response.json({ data: { candidats: [], autres: 0 } })
    lectures += 1
    return Response.json(servie())
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const reporter = async () => {
  render(createElement(Tresorerie))
  fireEvent.click(await screen.findByRole("button", { name: "Traiter Aliment fictif" }))
  fireEvent.change(await screen.findByLabelText("Que s’est-il passé ?"), { target: { value: "deplacer" } })
  fireEvent.change(screen.getByLabelText("Attendu le"), { target: { value: "2027-01-03" } })
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }))
  await waitFor(() => expect(envois).toHaveLength(1))
}

it("le report dit le traitement que la fenêtre montrait", async () => {
  await reporter()
  expect(envois[0]).toMatchObject({ geste: "deplacer", previsionId: "p1", occurrence: "2027-01-01", jour: "2027-01-03", vu: "etat=prevue" })
  await waitFor(() => expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Nouveau jour enregistré" })))
})

it("échéance reliée ailleurs entre-temps : rien n'est annoncé comme enregistré, la fenêtre se ferme sur la trésorerie relue", async () => {
  reponse = () => Response.json({ error: "Cette échéance de « Aliment fictif » a été traitée depuis l’ouverture de la fenêtre : elle est maintenant reliée à une pièce. Rien n’a été enregistré.", code: "FICHE_CHANGEE" }, { status: 409 })
  // La trésorerie relue ne montre plus l'échéance à traiter : sa pièce la remplace.
  const avant = () => lecture()
  servie = avant
  await reporter()
  servie = () => lecture({ flux: [], aTraiter: [], previsions: [{ ...prevision, occurrences: [{ jour: "2027-01-01", etat: "reliee", nouveauJour: null, montant: null, piece: "depense:12" }] }] })
  await waitFor(() => expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", title: "Échéance traitée ailleurs", description: expect.stringContaining("reliée à une pièce") })))
  expect(stables.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Nouveau jour enregistré" }))
  await waitFor(() => expect(screen.queryByText("Traiter cette échéance")).toBeNull())
  expect(lectures).toBeGreaterThan(1)
})

it("rétablir dit aussi le traitement affiché, et relit la trésorerie quand il a changé", async () => {
  const { vueOccurrence } = await import("@/lib/comptabilite/tresorerie")
  const deplacee = { jour: "2027-01-01", etat: "deplacee" as const, nouveauJour: "2027-01-03", montant: 16_835, piece: null }
  servie = () => lecture({ aTraiter: [], previsions: [{ ...prevision, occurrences: [deplacee] }] })
  reponse = () => Response.json({ error: "Cette échéance de « Aliment fictif » a été traitée depuis l’ouverture de la fenêtre : elle est maintenant reliée à une pièce. Rien n’a été enregistré.", code: "FICHE_CHANGEE" }, { status: 409 })
  render(createElement(Tresorerie))
  fireEvent.click(await screen.findByRole("button", { name: /Rétablir l’échéance du 01\/01\/2027, Aliment fictif/ }))
  await waitFor(() => expect(envois).toHaveLength(1))
  expect(envois[0]).toEqual({ geste: "retablir", previsionId: "p1", occurrence: "2027-01-01", vu: vueOccurrence(deplacee) })
  expect((await screen.findByText(/elle est maintenant reliée à une pièce/)).textContent).toContain("Rien n’a été enregistré")
  await waitFor(() => expect(lectures).toBeGreaterThan(1))
})
