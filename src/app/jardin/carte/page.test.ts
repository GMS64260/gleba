// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { Fragment, createElement, type ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }))
// La carte Leaflet et ses outils ne se montent pas sous jsdom : seul l'éditeur
// de tracé est représenté, par un bouton qui rend le tracé corrigé.
const TRACE_CORRIGE = JSON.stringify({ type: "Polygon", coordinates: [[[2.44, 44.93], [2.46, 44.93], [2.46, 44.95], [2.44, 44.93]]] })
vi.mock("next/dynamic", () => ({
  default: () => ({ children, isEditing, onEditComplete, isDrawing, onDrawComplete }: { children?: ReactNode; isEditing?: boolean; onEditComplete?: (g: string) => void; isDrawing?: boolean; onDrawComplete?: (g: string) => void }) =>
    createElement(Fragment, null, children,
      isEditing && onEditComplete ? createElement("button", { type: "button", onClick: () => onEditComplete(TRACE_CORRIGE) }, "Rendre le tracé corrigé") : null,
      isDrawing && onDrawComplete ? createElement("button", { type: "button", onClick: () => onDrawComplete(TRACE_CORRIGE) }, "Rendre le dessin") : null),
}))
const confirmer = vi.hoisted(() => vi.fn())
vi.mock("@/lib/global-dialog", () => ({ confirmDialog: confirmer }))
// `toast` doit garder son identité : le chargement des parcelles en dépend.
const toast = vi.hoisted(() => vi.fn())
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))

import CartePage from "./page"

const parcelle = {
  id: "parcelle-fictive",
  nom: "Parcelle témoin",
  geometry: JSON.stringify({ type: "Polygon", coordinates: [[[2.44, 44.93], [2.45, 44.93], [2.45, 44.94], [2.44, 44.93]]] }),
  surface: 1200,
  couches: [],
}

beforeEach(() => {
  window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })
  vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL) => {
    if (String(url) === "/api/carte") return Response.json([parcelle])
    return new Response(null, { status: 404 })
  }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("carte des parcelles sur téléphone", () => {
  it("masque la fiche pendant l'édition du tracé pour laisser les sommets recevoir le geste", async () => {
    render(createElement(CartePage))
    fireEvent.click(await screen.findByText("Parcelle témoin"))

    const fiche = () => screen.getByText("Modifier la parcelle").closest("div.absolute")
    expect(fiche()?.className).not.toContain("max-md:hidden")

    fireEvent.click(screen.getByRole("button", { name: /Modifier le tracé/ }))
    // La fiche reste montée (saisie gardée), seulement masquée sous 768 px.
    expect(fiche()?.className).toContain("max-md:hidden")
    expect(screen.getByRole("button", { name: /Valider/ })).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: /Annuler/ }))
    expect(fiche()?.className).not.toContain("max-md:hidden")
  })

  it("la masque aussi pendant le déplacement de la parcelle", async () => {
    render(createElement(CartePage))
    fireEvent.click(await screen.findByText("Parcelle témoin"))
    fireEvent.click(screen.getByRole("button", { name: /Déplacer/ }))
    expect(screen.getByText("Modifier la parcelle").closest("div.absolute")?.className).toContain("max-md:hidden")
  })
})

describe("carte des parcelles : échecs dits", () => {
  it("une liste non lue ne passe pas pour une ferme sans parcelle", async () => {
    let panne = true
    vi.mocked(fetch).mockImplementation(async (url) => {
      if (String(url) !== "/api/carte") return new Response(null, { status: 404 })
      return panne ? Response.json({ error: "Panne fictive" }, { status: 503 }) : Response.json([parcelle])
    })
    render(createElement(CartePage))
    expect((await screen.findByRole("alert")).textContent).toContain("Impossible de charger vos parcelles")
    expect(screen.queryByText(/Aucune parcelle/)).toBeNull()
    expect(screen.queryByText("0 parcelle")).toBeNull()
    panne = false
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }))
    expect(await screen.findByText("Parcelle témoin")).toBeTruthy()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("un tracé refusé reste à l'écran et se valide de nouveau", async () => {
    let refuser = true
    vi.mocked(fetch).mockImplementation(async (url, options) => {
      if (options?.method === "PUT") return refuser ? Response.json({ error: "Le contour se croise." }, { status: 400 }) : Response.json(parcelle)
      return String(url) === "/api/carte" ? Response.json([parcelle]) : new Response(null, { status: 404 })
    })
    render(createElement(CartePage))
    fireEvent.click(await screen.findByText("Parcelle témoin"))
    fireEvent.click(screen.getByRole("button", { name: /Modifier le tracé/ }))
    fireEvent.click(screen.getByRole("button", { name: "Rendre le tracé corrigé" }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: expect.stringContaining("Le contour se croise.") })))
    // Toujours en édition : le travail n'est pas à refaire.
    expect(screen.getByRole("button", { name: /Valider/ })).toBeTruthy()
    refuser = false
    fireEvent.click(screen.getByRole("button", { name: "Rendre le tracé corrigé" }))
    await waitFor(() => expect(screen.queryByRole("button", { name: /Valider/ })).toBeNull())
  })
})

/** FB-OWE64H : la saisie de la fiche ne se perd plus quand on agit sur la carte. */
describe("carte des parcelles : saisie de la fiche", () => {
  const autre = { ...parcelle, id: "autre-parcelle", nom: "Autre parcelle", notes: "Note de l'autre" }
  let enregistrees: Array<{ id: string; corps: Record<string, unknown> }>
  let serveur: Array<typeof parcelle & { notes?: string; version?: number }>

  beforeEach(() => {
    // Ordinateur : la liste reste affichée à côté de la fiche.
    window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })
    confirmer.mockReset().mockResolvedValue(true)
    enregistrees = []
    serveur = [{ ...parcelle, notes: "Note enregistrée", version: 3 }, { ...autre, version: 1 }]
    vi.mocked(fetch).mockImplementation(async (url, options) => {
      const id = String(url).match(/^\/api\/carte\/([\w-]+)$/)?.[1]
      if (id && options?.method === "PUT") {
        const corps = JSON.parse(String(options.body))
        enregistrees.push({ id, corps })
        serveur = serveur.map((p) => (p.id === id ? { ...p, ...corps } : p))
        return Response.json(serveur.find((p) => p.id === id))
      }
      if (String(url) === "/api/carte" && options?.method === "POST") {
        enregistrees.push({ id: "nouvelle", corps: JSON.parse(String(options.body)) })
        return Response.json({ id: "creee" }, { status: 201 })
      }
      return String(url) === "/api/carte" ? Response.json(serveur) : new Response(null, { status: 404 })
    })
  })

  const note = () => screen.getByLabelText("Notes") as HTMLTextAreaElement
  const ouvrir = async (nom: string) => fireEvent.click(await screen.findByRole("button", { name: nom }))

  it("valider un déplacement garde la fiche ouverte et la note en cours, puis l'enregistre", async () => {
    render(createElement(CartePage))
    await ouvrir("Parcelle témoin")
    fireEvent.change(note(), { target: { value: "Nouveau relevé" } })
    fireEvent.click(screen.getByRole("button", { name: /^Déplacer$/ }))
    fireEvent.click(screen.getByRole("button", { name: "Rendre le tracé corrigé" }))
    await waitFor(() => expect(screen.queryByRole("button", { name: /Valider/ })).toBeNull())
    expect(enregistrees).toEqual([{ id: parcelle.id, corps: { geometry: TRACE_CORRIGE } }])
    expect(note().value).toBe("Nouveau relevé")
    expect(screen.getByText("Modifications non enregistrées.")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }))
    await waitFor(() => expect(screen.queryByLabelText("Notes")).toBeNull())
    expect(enregistrees[1]).toEqual({ id: parcelle.id, corps: expect.objectContaining({ notes: "Nouveau relevé", versionLue: 3 }) })
  })

  it("sans saisie en cours, valider un déplacement ferme la fiche comme avant", async () => {
    render(createElement(CartePage))
    await ouvrir("Parcelle témoin")
    fireEvent.click(screen.getByRole("button", { name: /^Déplacer$/ }))
    fireEvent.click(screen.getByRole("button", { name: "Rendre le tracé corrigé" }))
    await waitFor(() => expect(screen.queryByLabelText("Notes")).toBeNull())
  })

  it("choisir une autre parcelle garde la note de la première, signalée dans la liste", async () => {
    render(createElement(CartePage))
    await ouvrir("Parcelle témoin")
    fireEvent.change(note(), { target: { value: "Nouveau relevé" } })
    await ouvrir("Autre parcelle")
    await waitFor(() => expect(note().value).toBe("Note de l'autre"))
    expect(screen.queryByText("Modifications non enregistrées.")).toBeNull()
    expect(screen.getAllByText("Fiche à enregistrer")).toHaveLength(1)
    await ouvrir("Parcelle témoin")
    await waitFor(() => expect(note().value).toBe("Nouveau relevé"))
    fireEvent.click(screen.getByRole("button", { name: "Les annuler" }))
    expect(note().value).toBe("Note enregistrée")
    expect(screen.queryByText("Fiche à enregistrer")).toBeNull()
    expect(enregistrees).toEqual([])
  })

  it("une parcelle dessinée ne se perd pas sans question, et ne se crée qu'une fois", async () => {
    confirmer.mockResolvedValue(false)
    render(createElement(CartePage))
    await screen.findByRole("button", { name: "Parcelle témoin" })
    fireEvent.click(screen.getByRole("button", { name: /Dessiner/ }))
    fireEvent.click(screen.getByRole("button", { name: "Rendre le dessin" }))
    fireEvent.change(screen.getByLabelText("Nom *"), { target: { value: "Pré neuf" } })
    await ouvrir("Autre parcelle")
    await waitFor(() => expect(confirmer).toHaveBeenCalledTimes(1))
    expect((screen.getByLabelText("Nom *") as HTMLInputElement).value).toBe("Pré neuf")
    const enregistrer = screen.getByRole("button", { name: "Enregistrer" })
    fireEvent.click(enregistrer)
    fireEvent.click(enregistrer)
    await waitFor(() => expect(screen.queryByLabelText("Nom *")).toBeNull())
    expect(enregistrees).toEqual([{ id: "nouvelle", corps: expect.objectContaining({ nom: "Pré neuf", geometry: TRACE_CORRIGE }) }])
  })

  it("redessiner alors qu'une parcelle attend sa création demande d'abord", async () => {
    confirmer.mockResolvedValueOnce(false)
    render(createElement(CartePage))
    await screen.findByRole("button", { name: "Parcelle témoin" })
    fireEvent.click(screen.getByRole("button", { name: /Dessiner/ }))
    fireEvent.click(screen.getByRole("button", { name: "Rendre le dessin" }))
    fireEvent.change(screen.getByLabelText("Nom *"), { target: { value: "Pré neuf" } })
    fireEvent.click(screen.getByRole("button", { name: /Dessiner/ }))
    await waitFor(() => expect(confirmer).toHaveBeenCalledTimes(1))
    // Refusé : le nom saisi est toujours là, aucun nouveau tracé n'est lancé.
    expect((screen.getByLabelText("Nom *") as HTMLInputElement).value).toBe("Pré neuf")
    expect(screen.queryByRole("button", { name: "Rendre le dessin" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /Dessiner/ }))
    await screen.findByRole("button", { name: "Rendre le dessin" })
    expect(screen.queryByLabelText("Nom *")).toBeNull()
  })
})
