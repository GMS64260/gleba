// @vitest-environment jsdom
/**
 * Une création faite dans une fenêtre paraît aussitôt dans l'écran resté
 * derrière (FB-21SQQS) ; l'année de l'adresse et l'action d'un lien sont
 * suivies une fois, puis l'adresse reste juste.
 */
import * as React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ abonnes: new Set<() => void>(), montages: {} as Record<string, number> }))
// `useSearchParams` suit l'API History, comme dans Next.
vi.mock("next/navigation", async () => {
  const { useMemo, useSyncExternalStore } = await import("react")
  const suivre = (f: () => void) => { m.abonnes.add(f); return () => { m.abonnes.delete(f) } }
  return {
    usePathname: () => window.location.pathname,
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
    useSearchParams: () => { const q = useSyncExternalStore(suivre, () => window.location.search); return useMemo(() => new URLSearchParams(q), [q]) },
  }
})
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "ferme-fictive" } }, status: "authenticated" }) }))

/** Onglet factice : compte ses montages et dit l'année reçue. */
const onglet = vi.hoisted(() => (nom: string) => async () => {
  const { createElement, useEffect } = await import("react")
  const Onglet = ({ year, annee }: { year?: number; annee?: number }) => {
    useEffect(() => { m.montages[nom] = (m.montages[nom] ?? 0) + 1 }, [])
    return createElement("p", null, `${nom} ${year ?? annee ?? ""}`.trim())
  }
  return { [nom]: Onglet }
})
const fenetre = vi.hoisted(() => (nom: string, evenement: string) => async () => {
  const { createElement } = await import("react")
  return { [nom]: (p: Record<string, unknown>) => (p.open ? createElement("button", { onClick: p[evenement] as () => void }, "Créer dans la fenêtre") : null) }
})
const vide = vi.hoisted(() => (...noms: string[]) => () => Object.fromEntries(noms.map((n) => [n, () => null])))

vi.mock("@/components/shell/AppHeader", vide("AppHeader"))
vi.mock("@/components/shell/ModuleTabBar", vide("ModuleTabBar"))
vi.mock("@/components/chat/ChatPanel", vide("ChatPanel"))
vi.mock("@/components/premiers-pas-banner", vide("PremiersPasBanner"))
vi.mock("@/components/tours/tour-verger", vide("TourVerger"))
vi.mock("@/components/tours/tour-maraichage", vide("TourMaraichage"))
vi.mock("@/components/verger/CalendrierTab", onglet("CalendrierTab"))
vi.mock("@/components/verger/PlantationsTab", onglet("PlantationsTab"))
vi.mock("@/components/verger/ArbresTab", vide("ArbresTab"))
vi.mock("@/components/verger/ProductionsTab", vide("ProductionsTab"))
vi.mock("@/components/verger/OperationsTab", vide("OperationsTab"))
vi.mock("@/components/verger/ReferentielTab", vide("ReferentielTab"))
vi.mock("@/components/verger/SanteTab", vide("SanteTab"))
vi.mock("@/components/verger/AssistantPlantationDialog", fenetre("AssistantPlantationDialog", "onSuccess"))
vi.mock("@/components/assistant", fenetre("AssistantDialog", "onCreation"))
vi.mock("@/components/potager/CalendrierTab", vide("CalendrierTab"))
vi.mock("@/components/potager/CulturesTab", onglet("CulturesTab"))
vi.mock("@/components/potager/TerrainTab", vide("TerrainTab"))
vi.mock("@/components/potager/PlanificationTab", vide("PlanificationTab"))
vi.mock("@/components/potager/ReferentielTab", vide("ReferentielTab"))

import VergerPage from "@/app/verger/page"
import { MaraichageHome } from "@/components/maraichage/MaraichageHome"

const ouvrir = (adresse: string, page: React.ComponentType) => {
  window.history.replaceState(null, "", adresse)
  return render(React.createElement(page))
}

beforeEach(() => {
  localStorage.clear()
  m.montages = {}
  for (const geste of ["pushState", "replaceState"] as const) {
    const origine = window.history[geste].bind(window.history)
    vi.spyOn(window.history, geste).mockImplementation((...args) => { origine(...args); m.abonnes.forEach((f) => f()) })
  }
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe("Verger", () => {
  it("la campagne créée paraît dans l'onglet Plantations déjà ouvert", async () => {
    ouvrir("/verger?tab=plantations", VergerPage)
    await waitFor(() => expect(m.montages.PlantationsTab).toBe(1))
    fireEvent.click(screen.getByTitle("Assistant Plantation"))
    fireEvent.click(await screen.findByText("Créer dans la fenêtre"))
    await waitFor(() => expect(m.montages.PlantationsTab).toBe(2))
    expect(window.location.search).toBe("?tab=plantations")
  })

  it("un lien « plantation » ouvre l'assistant une fois, sans rester dans l'adresse", async () => {
    ouvrir("/verger?tab=plantations&action=plantation", VergerPage)
    expect(await screen.findByText("Créer dans la fenêtre")).toBeTruthy()
    expect(window.location.search).toBe("?tab=plantations")
  })
})

describe("Maraîchage", () => {
  const annee = new Date().getFullYear() + 1

  it("la saison de l'adresse est affichée, et la culture créée paraît aussitôt", async () => {
    ouvrir(`/maraichage?tab=cultures&annee=${annee}`, MaraichageHome)
    expect(await screen.findByText(`CulturesTab ${annee}`)).toBeTruthy()
    fireEvent.click(screen.getByTitle("Assistant culture"))
    const avant = m.montages.CulturesTab
    fireEvent.click(await screen.findByText("Créer dans la fenêtre"))
    window.history.replaceState(null, "", `/maraichage?tab=cultures&annee=${annee}`)
    await waitFor(() => expect(m.montages.CulturesTab).toBeGreaterThan(avant))
    expect(screen.getByText(`CulturesTab ${annee}`)).toBeTruthy()
  })
})
