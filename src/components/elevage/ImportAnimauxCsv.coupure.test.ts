// @vitest-environment jsdom
/**
 * Revue du 2026-12-19 : une date d'arrivée corrigée par l'import peut écarter
 * une traite déjà transformée. Une coupure réseau en cours de fichier arrêtait
 * l'import sans bilan, et l'alerte du fromage touché se perdait.
 */
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const espions = vi.hoisted(() => ({
  toast: vi.fn(),
  alerte: vi.fn<(message: string, options?: { title?: string }) => Promise<void>>().mockResolvedValue(undefined),
}))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: espions.toast }) }))
vi.mock("@/lib/global-dialog", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/global-dialog")>(), alertDialog: espions.alerte }))

import { ImportAnimauxCsv } from "./ImportAnimauxCsv"

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe("import CSV interrompu par une coupure", () => {
  it("rend le bilan, garde la ligne coupée et ouvre l'alerte des lignes enregistrées", async () => {
    const cheptel = [{ id: 1, identifiant: "FR000000000001" }, { id: 2, identifiant: "FR000000000002" }]
    const fromagesEcartes = { message: "Une traite de ce fromage vient d’être écartée.", lots: [{ lotFromageId: "l1", nom: "Tomme · T-1", laitEcarte: { collectes: 1, litres: 10 }, piecesRestantes: 3, sorties: [] }] }
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "PATCH") return Response.json({ data: cheptel })
      if (JSON.parse(String(init.body)).id === 1) return Response.json({ data: { id: 1 }, fromagesEcartes })
      throw new TypeError("Failed to fetch")
    }))
    const onImported = vi.fn()
    render(createElement(ImportAnimauxCsv, { especes: [{ id: "chevre_fictive", nom: "Chèvre fictive" }], animauxExistants: cheptel, onImported }))
    fireEvent.click(screen.getByRole("button", { name: "Importer CSV" }))
    fireEvent.click(await screen.findByRole("checkbox"))
    const csv = "espece;identifiant;date_arrivee\nchevre_fictive;FR000000000001;2026-10-01\nchevre_fictive;FR000000000002;2026-10-02\n"
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [{ name: "troupeau.csv", text: async () => csv }] } })
    fireEvent.click(await screen.findByRole("button", { name: "Importer 2" }))

    await waitFor(() => expect(espions.alerte).toHaveBeenCalledTimes(1))
    expect(espions.alerte.mock.calls[0][0]).toBe(fromagesEcartes.message)
    expect(espions.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "1 mis à jour", description: expect.stringContaining("ligne 3: connexion interrompue") }))
    expect(onImported).toHaveBeenCalledTimes(1)
    // La ligne coupée reste chargée, et le bouton est de nouveau utilisable.
    expect((await screen.findByRole("button", { name: "Importer 1" }) as HTMLButtonElement).disabled).toBe(false)
  })
})
