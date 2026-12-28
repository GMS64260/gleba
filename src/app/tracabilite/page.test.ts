// @vitest-environment jsdom

import * as React from "react"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import TracabilitePage from "./page"

const m = vi.hoisted(() => ({ session: { user: { id: "ferme-test" } } }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: m.session }) }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => ({ devise: "EUR" }) }))
vi.mock("@/components/shell/AppHeader", () => ({ AppHeader: () => null, PageToolbar: () => null }))

const phytoVide = {
  registre: [],
  stats: { totalTraitements: 0, produitsUtilises: [], nbProduitsDistincts: 0, surfaceTotalTraitee: 0, nbIncomplets: 0, periodeDebut: null, periodeFin: null },
}
const culture = {
  id: 7,
  identification: { espece: "Tomate", famille: null, variete: null, bio: true, planche: "P1", surface: 12, ilot: null, typePlanche: null },
  dates: { semis: "2026-03-02", plantation: "2026-05-04", premiereRecolte: "2026-07-20", derniereRecolte: null },
  avancement: { semisFait: true, plantationFaite: true, recolteFaite: true, terminee: null },
  recoltes: [], totalRecolte: 12, totalRecolteTexte: "12 kg", interventions: [], fertilisations: [], traitementsPhyto: [],
  chronologie: [{ date: "2026-05-02", type: "fertilisation", description: "Compost : 30 kg", precision: "Compost forestier, 30 kg, lot LOT-FICTIF" }],
  notes: null,
}
const registreCulture = {
  registre: [culture],
  parEspece: { Tomate: [culture] },
  stats: { totalCultures: 1, nbEspeces: 1, totalRecoltes: 12, totalRecoltesTexte: "12 kg", totalInterventions: 0 },
}

const panne = async () => Response.json({ error: "Erreur interne" }, { status: 500 })
let reponse: () => Promise<Response>

beforeEach(() => {
  // Les lots bloqués, en tête de page, se lisent à part : ici, aucun.
  vi.stubGlobal("fetch", vi.fn((url: string) => (url === "/api/tracabilite/blocages" ? Promise.resolve(Response.json({ data: [] })) : reponse())))
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.replaceState(null, "", "/tracabilite")
})

const ouvrir = (registre: string) => {
  window.history.replaceState(null, "", `/tracabilite?registre=${registre}`)
  render(React.createElement(TracabilitePage))
}

describe("Traçabilité : un registre illisible n'est pas un registre vide", () => {
  it.each([
    ["phyto", "Aucun traitement phytosanitaire enregistré"],
    ["culture", "Aucune culture enregistrée"],
    ["sanitaire", "Aucun soin"],
    ["elevage", "Aucun"],
  ])("registre %s en panne : le dit au lieu de « %s »", async (registre, texteVide) => {
    reponse = panne
    ouvrir(registre)

    expect((await screen.findByRole("alert")).textContent).toContain("n’a pas pu être chargé")
    expect(document.body.textContent).not.toContain(texteVide)
  })

  it("réseau coupé : même message, puis « Réessayer » affiche le registre", async () => {
    reponse = async () => { throw new TypeError("Failed to fetch") }
    ouvrir("phyto")
    await screen.findByRole("alert")
    // Sans le registre, on ne sait pas si des fiches sont incomplètes : pas d'export officiel.
    const exportPdf = screen.getByRole("button", { name: /Export PDF officiel/ }) as HTMLButtonElement
    expect(exportPdf.disabled).toBe(true)

    reponse = async () => Response.json(phytoVide)
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))

    expect(await screen.findByText(/Aucun traitement phytosanitaire enregistré/)).toBeTruthy()
    expect(screen.queryByRole("alert")).toBeNull()
    expect(exportPdf.disabled).toBe(false)
  })

  it("module fermé au membre : le motif du serveur reste affiché, sans « Réessayer »", async () => {
    reponse = async () => Response.json({ error: "Votre accès n’ouvre pas l’élevage." }, { status: 403 })
    ouvrir("elevage")

    expect((await screen.findByRole("alert")).textContent).toContain("n’ouvre pas l’élevage")
    expect(screen.queryByRole("button", { name: "Réessayer" })).toBeNull()
  })
})

describe("Traçabilité : registre de culture imprimé", () => {
  it("imprime la chronologie de chaque culture, même repliée à l'écran", async () => {
    reponse = async () => Response.json(registreCulture)
    ouvrir("culture")
    await waitFor(() => expect(document.body.textContent).toContain("Planche: P1"))
    expect(document.body.textContent).not.toContain("Compost : 30 kg")

    act(() => { window.dispatchEvent(new Event("beforeprint")) })
    expect(document.body.textContent).toContain("Compost : 30 kg")
    // Produit, quantité et lot sous la description (FB-ZXSYC3).
    expect(document.body.textContent).toContain("Compost forestier, 30 kg, lot LOT-FICTIF")

    act(() => { window.dispatchEvent(new Event("afterprint")) })
    expect(document.body.textContent).not.toContain("Compost : 30 kg")
  })
})

describe("Traçabilité : l'exercice suit jusqu'au dossier de contrôle (FB-OJUGYA)", () => {
  it.each([
    ["sans aucun soin", { carnet: [], stats: {} }],
    ["avec l'adresse donnée par le serveur", { carnet: [], stats: {}, meta: { avertissement: "Résumé.", dossierComplet: { url: "/elevage?tab=alimentation&sub=registre", libelle: "dossier complet" } } }],
  ])("le résumé de 2025 ouvre le dossier de 2025, %s", async (_, corps) => {
    reponse = async () => Response.json(corps)
    ouvrir("sanitaire&annee=2025")
    const lien = await screen.findByRole("link", { name: /Ouvrir le/ })
    expect(new URL(lien.getAttribute("href")!, "http://localhost").searchParams.get("annee")).toBe("2025")
    expect(lien.getAttribute("href")).toContain("sub=registre")
  })
})
