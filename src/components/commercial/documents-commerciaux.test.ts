// @vitest-environment jsdom
/** Facturer un bon établi sans TVA, copier un bon annulé, livrer un client désactivé (contre-revue du 2026-12-28). */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("lucide-react", () => import("@/lib/phosphor-icons"))
vi.mock("@/hooks/use-exploitation", () => ({ useExploitation: () => ({ peutEcrire: true }) }))
vi.mock("@/lib/apercu-document", () => ({ ouvrirApercu: vi.fn() }))
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: vi.fn(async () => true) }))
vi.mock("./EnvoyerDocument", () => ({ EnvoyerDocument: () => null }))
import { copieDeCommande, DocumentsCommerciaux, type DocumentVue } from "./DocumentsCommerciaux"
import { FormulaireDocument } from "./FormulaireDocument"
import { confirmDialog } from "@/lib/global-dialog"

const ligne = (id: string, description: string, tauxTVA = 0) => ({ id, description, quantite: 2, unite: "kg", prixUnitaire: 10, tauxTVA, articleStockType: null, articleStockId: null })
const bon = (plus: object = {}) => ({
  id: "b1", numero: "BL-2026-0001", type: "livraison", statut: "livre", clientId: 7, clientNom: "Client fictif", clientExonere: false, objet: "Livraison fictive", notes: null, adresseLivraison: null, categorieOperation: "biens",
  date: "2026-12-01T12:00:00.000Z", dateValidite: null, dateLivraison: "2026-12-01T12:00:00.000Z", dateAcceptation: null, totalTTC: 40, factureId: null, bonLivraison: null, commandeClient: null, mouvementsStock: [], facture: null, devisOrigine: null, version: 1,
  emetteurSnapshot: { devise: "EUR", regimeTva: "franchise-293b" }, lignes: [ligne("l1", "Miel fictif"), ligne("l2", "Bougies fictives")], ...plus,
}) as unknown as DocumentVue

let documents: DocumentVue[]
let factures: Array<Record<string, unknown>>
let regime: string
let fiches: object[]
beforeEach(() => {
  documents = [bon()]; factures = []; regime = "reel-normal"; fiches = [{ id: 7, nom: "Client fictif", exonererTVA: false }]
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: RequestInit) => {
    if (url.startsWith("/api/comptabilite/documents/facturer")) {
      const corps = JSON.parse(String(options!.body)); factures.push(corps)
      return corps.tauxParLigne
        ? Response.json({ data: { id: 12, numero: "F-2026-0012" } }, { status: 201 })
        : Response.json({ error: "Cette vente est soumise à la TVA : choisissez le taux de chaque ligne.", code: "FISCALITE_CHANGEE", tauxRequis: true, lignesSansTaux: [{ id: "l1", description: "Miel fictif" }, { id: "l2", description: "Bougies fictives" }] }, { status: 422 })
    }
    if (url.startsWith("/api/comptabilite/documents?")) return Response.json({ data: documents, total: documents.length })
    return Response.json({ data: url.includes("clients") ? fiches : url.includes("exploitation") ? { regimeTva: regime, devise: "EUR" } : [] })
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("bon établi sans TVA, vente taxée : un taux par ligne est demandé, puis envoyé ligne par ligne", async () => {
  const onFacture = vi.fn()
  render(createElement(DocumentsCommerciaux, { type: "livraison", onFacture }))
  fireEvent.click(await screen.findByRole("checkbox", { name: "Sélectionner BL-2026-0001" }))
  fireEvent.click(screen.getByRole("button", { name: "Facturer la sélection" }))
  const fenetre = within(await screen.findByRole("dialog"))
  expect(fenetre.queryByLabelText(/Miel fictif/)).toBeNull()
  fireEvent.submit(fenetre.getByRole("button", { name: "Confirmer et générer la facture" }).closest("form")!)

  fireEvent.change(await fenetre.findByLabelText(/Miel fictif/), { target: { value: "5.5" } })
  fireEvent.change(fenetre.getByLabelText(/Bougies fictives/), { target: { value: "20" } })
  await waitFor(() => expect((fenetre.getByRole("button", { name: "Confirmer et générer la facture" }) as HTMLButtonElement).disabled).toBe(false))
  fireEvent.submit(fenetre.getByRole("button", { name: "Confirmer et générer la facture" }).closest("form")!)
  await waitFor(() => expect(onFacture).toHaveBeenCalledOnce())
  expect(factures.map((f) => f.tauxParLigne)).toEqual([undefined, { l1: 5.5, l2: 20 }])
})

describe("copie d'un bon annulé", () => {
  it("livre toujours la commande tant que celle-ci attend, et seulement dans ce cas", () => {
    const de = (statut: string, commande: string | null, type = "livraison") => copieDeCommande({ type, statut, commandeClient: commande && { statut: commande } } as unknown as DocumentVue)
    expect(de("annule", "confirmee")).toBe(true)
    expect(de("annule", "livree")).toBe(false)
    expect(de("annule", null)).toBe(false)
    expect(de("livre", "confirmee")).toBe(false)
    expect(de("annule", "confirmee", "devis")).toBe(false)
  })
})

describe("formulaire repris d'un document établi sans TVA", () => {
  const ouvrir = (initial: DocumentVue) => {
    const onSauver = vi.fn<(contenu: unknown) => Promise<void>>(async () => {})
    render(createElement(FormulaireDocument, { type: "livraison", initial, copie: true, onSauver, onFermer: vi.fn() }))
    return onSauver
  }

  it("la ferme est maintenant taxée : aucun taux n'est repris à 0 % sans le dire", async () => {
    ouvrir(bon())
    expect((await screen.findByRole("note")).textContent).toContain("établi sans TVA")
    const taux = screen.getAllByLabelText("TVA") as HTMLSelectElement[]
    expect(taux.map((t) => [t.value, t.required])).toEqual([["", true], ["", true]])
  })

  it("toujours en franchise : rien n'est demandé", async () => {
    regime = "franchise-293b"
    ouvrir(bon())
    await waitFor(() => expect(screen.getByRole("option", { name: /Client fictif/ })).toBeTruthy())
    expect(screen.queryByRole("note")).toBeNull()
  })

  it("client désactivé depuis la commande : le formulaire dit pourquoi il manque", async () => {
    fiches = []
    ouvrir(bon({ statut: "annule", commandeClient: { id: "c1", statut: "confirmee", clientId: 7, clientNom: "Client fictif" } }))
    expect(await screen.findByText(/Client fictif.*(désactivé|réactiv)/)).toBeTruthy()
  })
})

// Revue du 2026-12-28 : sans ligne liée au stock, un bon livré ne se reprenait pas et sa commande restait close.
it("un bon livré se reprend toujours : retour en stock, ou livraison annulée quand rien n'en est sorti", async () => {
  documents = [bon({ commandeClient: { id: "c1", clientId: 7, clientNom: "Client fictif", statut: "livree" } }), bon({ id: "b2", numero: "BL-2026-0002", mouvementsStock: [{ quantite: 2 }] })]
  render(createElement(DocumentsCommerciaux, { type: "livraison", onFacture: vi.fn() }))
  fireEvent.click(await screen.findByRole("button", { name: "Annuler la livraison" }))
  expect(screen.getAllByRole("button", { name: "Retour en stock" })).toHaveLength(1)
  await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/comptabilite/documents/b1", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ action: "retourner", versionLue: 1 }) })))
  expect(vi.mocked(confirmDialog)).toHaveBeenCalledWith(expect.stringContaining("Sa commande reprend ce qui reste à livrer."), expect.objectContaining({ title: "Annuler cette livraison ?" }))
})

// Fiche du 2026-12-31 : « Émettre » confirmé sur le téléphone à 6 €, pendant que le bureau passait le bon à 15 €.
it("l'action part avec la version du document affiché ; modifié ailleurs, le refus se lit et la liste est relue", async () => {
  documents = [bon({ statut: "brouillon", version: 0, totalTTC: 6 })]
  const habituel = vi.mocked(fetch).getMockImplementation()!
  const actions: unknown[] = []
  vi.mocked(fetch).mockImplementation(async (url, options) => {
    if (options?.method !== "PATCH") return habituel(url, options)
    actions.push(JSON.parse(String(options.body)))
    // Le bureau a enregistré 5 kg entre-temps : la liste relue le montrera.
    documents = [bon({ statut: "brouillon", version: 1, totalTTC: 15 })]
    return Response.json({ error: "Document : cette fiche a été modifiée depuis son ouverture (autre onglet, autre appareil ou autre membre). Rien n'a été enregistré.", code: "MODIFIE_AILLEURS", versionActuelle: 1 }, { status: 409 })
  })
  render(createElement(DocumentsCommerciaux, { type: "livraison", onFacture: vi.fn() }))
  expect(await screen.findByText(/6,00\s€/)).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Émettre" }))
  expect(await screen.findByText(/cette fiche a été modifiée depuis son ouverture/)).toBeTruthy()
  expect(actions).toEqual([{ action: "emettre", versionLue: 0 }])
  // Le bon à jour s'affiche : la décision se reprend sur lui.
  expect(await screen.findByText(/15,00\s€/)).toBeTruthy()
  expect(screen.queryByText(/6,00\s€/)).toBeNull()
  // Le motif reste affiché une fois la liste relue : sans lui, rien ne dit pourquoi le bon n'est pas émis.
  expect(screen.getByText(/cette fiche a été modifiée depuis son ouverture/)).toBeTruthy()
})

