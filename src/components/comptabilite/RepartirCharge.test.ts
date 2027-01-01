// @vitest-environment jsdom
/** Partager une dépense : un excès se dit pendant la saisie et disparaît une fois corrigé (QA cmy7pbxiy). */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@/components/exploitation/ZoneSaisie", async (original) => ({ ...(await original<object>()), usePeutEcrire: () => true }))
const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))
import { RepartirCharge } from "./RepartirCharge"

const envois: unknown[] = []
beforeEach(() => {
  envois.length = 0
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") { envois.push(JSON.parse(String(init.body))); return Response.json({ data: {} }) }
    return Response.json({ data: {
      depense: { id: 4, description: "Assurance fictive", date: "2026-12-01", montant: 67.23, atelier: "autre" }, devise: "EUR", active: null, historique: [],
      periode: { du: "2026-01-01", au: "2026-12-31" }, mesures: { heures: { potager: 12, verger: null, elevage: null }, surface: { potager: null, verger: null, elevage: null } },
    } })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const saisir = (atelier: RegExp, valeur: string) => fireEvent.change(screen.getByLabelText(atelier), { target: { value: valeur } })
const ouvrir = async (base: string) => {
  render(createElement(RepartirCharge, { depenseId: 4, partagee: false, onChange: () => {} }))
  fireEvent.click(screen.getByRole("button", { name: "Partager" }))
  fireEvent.change(await screen.findByLabelText("Partager selon"), { target: { value: base } })
}
const texte = () => document.body.textContent!.replace(/\s/g, " ")

it("montants : l'excès se dit avant la validation, puis s'efface dès la correction", async () => {
  await ouvrir("montant")
  saisir(/Maraîchage/, "25"); saisir(/Verger/, "20"); saisir(/Élevage/, "25")
  expect(screen.getByRole("status").textContent!.replace(/\s/g, " ")).toBe("Les parts font 70,00 €, soit 2,77 € de trop.")
  // Pas de répartition « réduite à proportion » présentée comme valide.
  expect(texte()).not.toContain("24,01")
  expect(texte()).not.toContain("Toute la charge est affectée")
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }))
  expect(screen.getByRole("alert").textContent).toContain("de trop")
  expect(envois).toEqual([])

  saisir(/Élevage/, "22,23")
  expect(screen.queryByRole("alert")).toBeNull()
  expect(screen.getByRole("status").textContent).toBe("Toute la charge est affectée.")
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }))
  await waitFor(() => expect(envois).toHaveLength(1))
})

it("pourcentages : au-delà de 100 %, l'écart se dit aussi", async () => {
  await ouvrir("pourcentage")
  saisir(/Maraîchage/, "70"); saisir(/Verger/, "40")
  expect(screen.getByRole("status").textContent!.replace(/\s/g, " ")).toBe("Les parts font 110 %, soit 10 % de trop.")
  saisir(/Verger/, "30")
  expect(screen.getByRole("status").textContent).toBe("Toute la charge est affectée.")
})

// Fiche du 2027-01-01 : « Retirer le partage » resté ouvert sur 60 / 40 supprimait le partage à 25 / 75 fait entre-temps.
it("partagée autrement ailleurs : le retrait est refusé, la fenêtre montre le partage du moment et repart de lui", async () => {
  const cle = (id: string, potager: number) => ({
    id, base: "pourcentage", parts: [{ atelier: "potager", valeur: potager }, { atelier: "verger", valeur: 100 - potager }], depasse: false,
    parAtelier: { potager, verger: 100 - potager, elevage: 0, autre: 0 }, du: "2026-01-01", au: "2026-12-31", auteur: null, creeeLe: "2026-12-01T10:00:00.000Z", remplaceeLe: null, remplaceePar: null, remplaceeMotif: null,
  })
  let active = cle("partage-1", 60)
  const retraits: string[] = []
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "DELETE") {
      retraits.push(new URL(url, "http://localhost").searchParams.get("vu")!)
      return retraits.at(-1) === active.id ? Response.json({ data: {} }) : Response.json({ error: "Modifié ailleurs.", code: "FICHE_CHANGEE" }, { status: 409 })
    }
    return Response.json({ data: {
      depense: { id: 4, description: "Charge fictive", date: "2026-12-01", montant: 100, atelier: "potager" }, devise: "EUR", active, historique: [],
      periode: { du: "2026-01-01", au: "2026-12-31" }, mesures: { heures: { potager: null, verger: null, elevage: null }, surface: { potager: null, verger: null, elevage: null } },
    } })
  }))
  render(createElement(RepartirCharge, { depenseId: 4, partagee: true, onChange: () => {} }))
  fireEvent.click(screen.getByRole("button", { name: "Partage" }))
  await waitFor(() => expect((screen.getByLabelText(/Maraîchage/) as HTMLInputElement).value).toBe("60"))
  active = cle("partage-2", 25)
  fireEvent.change(screen.getByLabelText(/Pourquoi ce changement/), { target: { value: "Erreur" } })
  fireEvent.click(screen.getByRole("button", { name: "Retirer le partage" }))
  await waitFor(() => expect(screen.getByRole("alert").textContent!.replace(/\s/g, " ")).toContain("maintenant partagée ainsi : Maraîchage 25,00 €, Verger 75,00 €"))
  expect((screen.getByLabelText(/Maraîchage/) as HTMLInputElement).value).toBe("25")
  fireEvent.click(screen.getByRole("button", { name: "Retirer le partage" }))
  await waitFor(() => expect(retraits).toEqual(["partage-1", "partage-2"]))
  await waitFor(() => expect(stables.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Partage retiré" })))
})
