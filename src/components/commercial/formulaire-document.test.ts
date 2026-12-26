// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("lucide-react", () => import("@/lib/phosphor-icons"))
import { FormulaireDocument } from "./FormulaireDocument"
import type { DocumentVue } from "./DocumentsCommerciaux"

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
