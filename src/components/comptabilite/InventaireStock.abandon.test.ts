// @vitest-environment jsdom
/**
 * Fiche du 2026-12-31 : « Abandonner » confirmé sur le téléphone supprimait le comptage que le
 * bureau venait d'enregistrer. L'abandon porte la version affichée ; refusé, le comptage à jour se relit.
 */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ toast: vi.fn(), push: vi.fn(), confirmDialog: vi.fn(async () => true) }))
vi.mock("@/components/exploitation/ZoneSaisie", async (original) => ({ ...(await original<object>()), usePeutEcrire: () => true }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: m.push }), usePathname: () => "/comptabilite/inventaires/1" }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: m.confirmDialog }))
import { InventaireStock } from "./InventaireStock"

const ligne = (compte: number | null) => ({ cle: "Carotte", categorie: "Récoltes en stock", famille: "produit", atelier: "potager", nom: "Carotte", unite: "kg", releve: 5, compte, cout: 1.8, methode: "autre", accepte: true, traitement: "stock", note: "Facture fictive" })
const fiche = (version: number, compte: number | null) => ({ data: { id: 1, version, statut: "brouillon", date: "2026-12-31", releveLe: "2026-12-31", edition: 1, motif: null, notes: null, devise: "EUR", valeur: 0, contenu: [ligne(compte)], comparaison: null, precedent: null } })
let version: number
let abandons: unknown[]
let repondre: () => Response

beforeEach(() => {
  vi.clearAllMocks()
  version = 1; abandons = []
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method !== "DELETE") return Response.json(fiche(version, version === 1 ? null : 5))
    abandons.push(JSON.parse(String(init.body)))
    return repondre()
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("l'abandon part avec la version du comptage affiché", async () => {
  repondre = () => Response.json({ data: { id: 1 } })
  render(createElement(InventaireStock, { id: 1 }))
  fireEvent.click(await screen.findByRole("button", { name: "Abandonner" }))
  await waitFor(() => expect(m.push).toHaveBeenCalledWith("/comptabilite/inventaires"))
  expect(abandons).toEqual([{ versionLue: 1 }])
})

it("enregistré depuis sur un autre poste : rien n'est abandonné, et le comptage à jour s'affiche", async () => {
  repondre = () => { version = 2; return Response.json({ error: "Cet inventaire : cette fiche a été modifiée depuis son ouverture.", code: "MODIFIE_AILLEURS", versionActuelle: 2 }, { status: 409 }) }
  render(createElement(InventaireStock, { id: 1 }))
  fireEvent.click(await screen.findByRole("button", { name: "Abandonner" }))
  await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Abandon refusé" })))
  expect(m.push).not.toHaveBeenCalled()
  // Le comptage du bureau (5 kg à 1,80 €) est maintenant sous les yeux : la ligne complète se replie, le total le dit.
  await waitFor(() => expect(document.querySelector("p.text-3xl")?.textContent?.replace(/\s/g, " ")).toBe("9,00 €"))
  // Une nouvelle demande porte la version relue.
  repondre = () => Response.json({ data: { id: 1 } })
  fireEvent.click(screen.getByRole("button", { name: "Abandonner" }))
  await waitFor(() => expect(abandons).toEqual([{ versionLue: 1 }, { versionLue: 2 }]))
})
