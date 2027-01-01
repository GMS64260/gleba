// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("lucide-react", () => import("@/lib/phosphor-icons"))
import { FormulaireDocument } from "./FormulaireDocument"
import type { DocumentVue } from "./DocumentsCommerciaux"
import type { CommandeVue } from "@/lib/commandes/service"

const fuseau = process.env.TZ
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(JSON.stringify({ data: url.includes("clients") ? [{ id: 7, nom: "Client fictif", exonererTVA: false }] : url.includes("exploitation") ? { regimeTva: "reel-normal", devise: "EUR" } : [] }), { status: 200 })))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  if (fuseau === undefined) delete process.env.TZ
  else process.env.TZ = fuseau
})

/** Une pièce est rangée à midi UTC : minuit du lendemain à Wallis-et-Futuna. */
const brouillon = {
  id: "d1", type: "devis", statut: "brouillon", clientId: 7, objet: "Légumes fictifs", notes: null, adresseLivraison: null, categorieOperation: "biens",
  date: "2026-10-05T12:00:00.000Z", dateValidite: "2026-11-04T12:00:00.000Z", dateLivraison: "2026-10-10T12:00:00.000Z",
  lignes: [{ description: "Panier fictif", quantite: 1, unite: "piece", prixUnitaire: 10, tauxTVA: 5.5, articleStockType: null, articleStockId: null }],
} as unknown as DocumentVue

it.each(["Europe/Paris", "Pacific/Wallis", "Pacific/Tahiti", "America/Martinique"])("rouvrir puis enregistrer un devis ne déplace aucune date (%s)", async (zone) => {
  process.env.TZ = zone
  // Le fuseau est bien pris en compte : sans quoi l'essai ne prouverait rien.
  expect(new Date(brouillon.date).getDate()).toBe(zone === "Pacific/Wallis" ? 6 : 5)
  const onSauver = vi.fn<(contenu: unknown) => Promise<void>>(async () => {})
  render(createElement(FormulaireDocument, { type: "devis", initial: brouillon, onSauver, onFermer: vi.fn() }))
  const valeur = async (nom: RegExp) => (await screen.findByLabelText(nom) as HTMLInputElement).value
  expect([await valeur(/Date du brouillon/), await valeur(/Valable jusqu/), await valeur(/Livraison prévue/)]).toEqual(["2026-10-05", "2026-11-04", "2026-10-10"])
  await waitFor(() => expect(screen.getByRole("option", { name: /Client fictif/ })).toBeTruthy())
  fireEvent.submit(document.querySelector("form")!)
  await waitFor(() => expect(onSauver).toHaveBeenCalledOnce())
  expect(onSauver.mock.calls[0][0]).toMatchObject({ date: "2026-10-05", dateValidite: "2026-11-04", dateLivraison: "2026-10-10" })
})

it("une ligne reliée au stock dit le nom lu quand il a été choisi ; passée en ligne libre, elle ne le dit plus", async () => {
  const lot = { type: "recolte", id: "12", nom: "Radis fictif", categorie: "Récoltes maraîchères", disponible: 2.5, unite: "kg", prixTTC: 4, tauxTVA: 5.5, statutBio: null, href: "/maraichage/recoltes" }
  const servir = globalThis.fetch
  vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.includes("documents/stock") ? Response.json({ data: [lot] }) : servir(url))))
  const onSauver = vi.fn<(contenu: unknown) => Promise<void>>(async () => {})
  render(createElement(FormulaireDocument, { type: "devis", initial: { ...brouillon, lignes: [] } as unknown as DocumentVue, preselection: "recolte:12", onSauver, onFermer: vi.fn() }))
  const libre = await screen.findByRole("button", { name: /Passer en ligne libre/ })
  await waitFor(() => expect(screen.getByRole("option", { name: /Client fictif/ })).toBeTruthy())
  const enregistrer = () => fireEvent.submit(document.querySelector("form")!)
  enregistrer()
  await waitFor(() => expect(onSauver).toHaveBeenCalledOnce())
  expect(onSauver.mock.calls[0][0]).toMatchObject({ lignes: [{ articleStockId: "12", articleNom: "Radis fictif" }] })
  await waitFor(() => expect((libre as HTMLButtonElement).isConnected).toBe(true))
  fireEvent.click(libre)
  enregistrer()
  await waitFor(() => expect(onSauver).toHaveBeenCalledTimes(2))
  const [ligne] = (onSauver.mock.calls[1][0] as { lignes: Array<Record<string, unknown>> }).lignes
  expect(ligne).toMatchObject({ description: "Radis fictif", articleStockId: null })
  expect(ligne.articleNom).toBeUndefined()
})

it("bon d'une commande : deux caisses du même lot gardent chacune leur nom, et la ligne retirée emporte le sien", async () => {
  const lot = { type: "recolte", id: "12", nom: "Poireau fictif", categorie: "Récoltes maraîchères", disponible: 8, unite: "kg", prixTTC: 4, tauxTVA: 5.5, statutBio: null, href: "/maraichage/recoltes" }
  const servir = globalThis.fetch
  vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.includes("documents/stock") ? Response.json({ data: [lot] }) : servir(url))))
  const caisse = (nom: string, quantite: number) => ({ recolteId: 12, especeId: "poireau", unite: "kg", quantite, aPorter: quantite, caisse: nom })
  const commande = {
    id: "c1", clientId: 7, clientNom: "Client fictif", dateLivraison: "2027-01-01", lots: [caisse("QA 1", 1.375), caisse("QA 2", 4.625)],
    suivi: [{ especeId: "poireau", produit: "Poireau fictif", unite: "kg", commande: 6, livre: 0, enBon: 0, reste: 6, aPreparer: 6 }],
  } as unknown as CommandeVue
  const onSauver = vi.fn<(contenu: unknown) => Promise<void>>(async () => {})
  render(createElement(FormulaireDocument, { type: "livraison", commande, onSauver, onFermer: vi.fn() }))
  expect(await screen.findByText(/Ligne 1 .*Caisse QA 1/)).toBeTruthy()
  expect(screen.getByText(/Ligne 2 .*Caisse QA 2/)).toBeTruthy()
  await waitFor(() => expect(screen.getByRole("option", { name: /Client fictif/ })).toBeTruthy())
  fireEvent.click(screen.getByRole("button", { name: "Retirer la ligne 1" }))
  fireEvent.change(screen.getByLabelText(/^Objet/), { target: { value: "Départ caisse QA 2" } })
  fireEvent.submit(document.querySelector("form")!)
  await waitFor(() => expect(onSauver).toHaveBeenCalledOnce())
  expect(onSauver.mock.calls[0][0]).toMatchObject({ lignes: [{ quantite: 4.625, articleStockId: "12", caisse: "QA 2" }] })
})
