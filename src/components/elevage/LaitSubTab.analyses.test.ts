// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  usePathname: () => "/elevage",
}))
vi.mock("next-auth/react", () => ({
  useSession: () => ({ status: "authenticated", data: { user: { id: "acteur-fictif" } } }),
}))
const stables = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: stables.toast }) }))

import { DialogueAnalysesCollecte } from "./LaitSubTab"

// D334 : les résultats d'analyse d'une traite n'avaient aucun écran de saisie.
const collecte = {
  id: "collecte-1", date: "2026-11-30T00:00:00.000Z", traite: "Matin" as const, quantiteLitres: 12.5,
  cellulesParMl: null, mgGpl: null, mpGpl: null,
}
const fetchMock = vi.fn<typeof fetch>()
const rendre = (props: Partial<Parameters<typeof DialogueAnalysesCollecte>[0]> = {}) => {
  const onEnregistre = vi.fn()
  const onFermer = vi.fn()
  render(createElement(DialogueAnalysesCollecte, { collecte, onFermer, onEnregistre, ...props }))
  return { onEnregistre, onFermer }
}

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue(Response.json({ data: {} }))
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe("analyses d'une traite", () => {
  it("envoie cellules, taux butyreux et taux protéique saisis avec une virgule", async () => {
    const { onEnregistre } = rendre()
    fireEvent.change(screen.getByLabelText(/Cellules/), { target: { value: "650" } })
    fireEvent.change(screen.getByLabelText(/Taux butyreux/), { target: { value: "42,6" } })
    fireEvent.change(screen.getByLabelText(/Taux protéique/), { target: { value: "36,2" } })
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer les analyses" }))

    await waitFor(() => expect(onEnregistre).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("/api/elevage/collectes-lait")
    expect(init?.method).toBe("PATCH")
    expect(JSON.parse(String(init?.body))).toEqual({ id: "collecte-1", cellulesParMl: 650, mgGpl: 42.6, mpGpl: 36.2 })
  })

  it("reprend les analyses déjà saisies et efface un résultat vidé", async () => {
    rendre({ collecte: { ...collecte, cellulesParMl: 180, mgGpl: "41.5", mpGpl: "33" } })
    expect((screen.getByLabelText(/Cellules/) as HTMLInputElement).value).toBe("180")
    expect((screen.getByLabelText(/Taux butyreux/) as HTMLInputElement).value).toBe("41.5")
    fireEvent.change(screen.getByLabelText(/Taux protéique/), { target: { value: "" } })
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer les analyses" }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ id: "collecte-1", cellulesParMl: 180, mgGpl: 41.5, mpGpl: null })
  })

  it("refuse une numération saisie en valeur brute, sans rien envoyer", () => {
    rendre()
    fireEvent.change(screen.getByLabelText(/Cellules/), { target: { value: "650000" } })
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer les analyses" }))
    expect(screen.getByRole("alert").textContent).toContain("milliers")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("montre le refus du serveur et laisse la fenêtre ouverte", async () => {
    fetchMock.mockResolvedValue(Response.json({ error: "Collecte non trouvée" }, { status: 404 }))
    const { onEnregistre } = rendre()
    fireEvent.change(screen.getByLabelText(/Cellules/), { target: { value: "200" } })
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer les analyses" }))
    expect((await screen.findByRole("alert")).textContent).toContain("Collecte non trouvée")
    expect(onEnregistre).not.toHaveBeenCalled()
  })
})
