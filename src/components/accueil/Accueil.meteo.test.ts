// @vitest-environment jsdom

import * as React from "react"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/** Tant que la météo se lit, ou si elle est en panne, l'accueil n'accuse pas une parcelle manquante. */

const m = vi.hoisted(() => ({ service: { acces: null as { meteo: boolean; ia: boolean } | null, erreur: false } }))
vi.mock("next/navigation", () => ({ usePathname: () => "/aujourdhui", useRouter: () => ({ push() {} }) }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "authenticated" }) }))
vi.mock("@/hooks/use-acces-service", () => ({ useAccesService: () => m.service }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }), toast: vi.fn() }))
vi.mock("@/components/elevage/BesoinsBoutique", () => ({ BesoinsBoutique: () => null }))
vi.mock("@/components/shell/LienNoter", () => ({ LienNoter: () => null }))
vi.mock("./TuilePlan", () => ({ TuilePlan: () => null }))
vi.mock("./TuileAgent", () => ({ TuileAgent: () => null, alerteMeteoPrioritaire: () => null }))

import { Accueil } from "./Accueil"

const accueilVide = {
  date: "2026-10-08", annee: 2026, exploitation: { nom: "Ferme" }, modules: ["maraichage"], elements: [],
  plan: { planches: [], arbres: [], objets: [] },
  reperes: { maraichage: null, comptabilite: null, semaine: null },
  elevage: null, optionnelles: {}, sourcesEnErreur: ["tâches"],
}
let carte: () => Promise<Response>

beforeEach(() => {
  m.service = { acces: { meteo: true, ia: false }, erreur: false }
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }))
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/api/carte") return carte()
    if (url.startsWith("/api/accueil/aujourdhui")) return Response.json(accueilVide)
    return Response.json({})
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const texte = () => document.body.textContent ?? ""

describe("Accueil : météo", () => {
  it("annonce la lecture en cours, pas une parcelle manquante", async () => {
    carte = () => new Promise(() => {})
    render(React.createElement(Accueil))
    await screen.findByText(/lecture de la météo/)
    expect(texte()).not.toContain("parcelle géolocalisée")
  })

  it("reste en attente tant que les droits du compte ne sont pas lus", async () => {
    m.service = { acces: null, erreur: false }
    carte = async () => Response.json([])
    render(React.createElement(Accueil))
    await waitFor(() => expect(texte()).toContain("8 octobre"))
    expect(texte()).toContain("lecture de la météo")
    expect(texte()).not.toContain("parcelle géolocalisée")
  })

  it("dit la panne en français", async () => {
    carte = async () => { throw new TypeError("Failed to fetch") }
    render(React.createElement(Accueil))
    await waitFor(() => expect(texte()).toContain("météo indisponible pour le moment"))
    expect(texte()).toContain("Prévisions indisponibles : Pas de connexion au serveur")
    expect(texte()).not.toContain("Failed to fetch")
    expect(texte()).not.toContain("parcelle géolocalisée")
  })

  it("demande de placer la ferme quand il n'y a vraiment aucune parcelle", async () => {
    carte = async () => Response.json([])
    render(React.createElement(Accueil))
    await waitFor(() => expect(texte()).toContain("Aucune parcelle géolocalisée"))
  })
})
