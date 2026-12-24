// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest"
import { createElement } from "react"
import { cleanup, render, screen } from "@testing-library/react"

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => "/elevage",
}))
vi.mock("next-auth/react", () => ({
  useSession: () => ({ status: "authenticated", data: { user: { id: "acteur-fictif" } } }),
}))

import { LaitSubTab } from "./LaitSubTab"

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

// FB-B9WNSQ : deux traitements sur la même laitière, le bandeau de la saisie
// mobile annonçait la remise en vente du plus court.
it("annonce la dernière remise en vente de l'animal choisi", async () => {
  window.history.replaceState(null, "", "/elevage?sub=collecte&laitCible=animal&laitId=1")
  const attente = (traitement: string, id: number, jour: string) =>
    ({ traitement, cible: { type: "animal", id, label: `Vache ${id}` }, lait: { remiseVente: `${jour}T12:00:00.000Z` } })
  const vache = (id: number) => ({ id, nom: `Vache ${id}`, identifiant: null, sexe: "femelle", statut: "actif", lot: null,
    especeAnimale: { id: "vache", nom: "Vache", type: "mammifere_grand", production: "lait", productions: ["Lait"] } })
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json({
    data: url.includes("/animaux") ? [vache(1), vache(2)]
      : url.includes("/attentes") ? [attente("Produit court", 1, "2026-12-27"), attente("Produit long", 1, "2026-12-30"), attente("Autre vache", 2, "2027-01-15")]
        : [],
  })))
  render(createElement(LaitSubTab))
  const bandeau = (await screen.findByText("Lait à écarter")).parentElement
  expect(bandeau?.textContent).toContain("Produit long")
  expect(bandeau?.textContent).toContain("30/12/2026")
})
