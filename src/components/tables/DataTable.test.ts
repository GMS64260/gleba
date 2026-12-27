// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { ColumnDef } from "@tanstack/react-table"
import { DataTable } from "./DataTable"

type Ligne = { id: string; nom: string | null; rang: number }
const LIGNES: Ligne[] = [
  { id: "a", nom: null, rang: 3 },
  { id: "b", nom: "Zinnia", rang: 1 },
  { id: "c", nom: "Épinard", rang: 2 },
  { id: "d", nom: "Endive", rang: 4 },
]
const colonnes: ColumnDef<Ligne>[] = [
  { id: "nom", accessorFn: (l) => l.nom, header: "Nom", cell: ({ row }) => row.original.nom ?? "Sans nom" },
  { accessorKey: "rang", header: "Rang" },
]
const table = (props: Partial<Parameters<typeof DataTable<Ligne, unknown>>[0]> = {}) =>
  createElement(DataTable<Ligne, unknown>, { columns: colonnes, data: LIGNES, emptyMessage: "Aucune planche. Ajoutez la première.", ...props })
const noms = () => screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent)

afterEach(cleanup)

describe("tableau commun", () => {
  it("cherche sans accent, même si la première ligne n'a pas de nom (FB-8V5XOQ)", () => {
    render(table())
    fireEvent.change(screen.getByPlaceholderText("Rechercher..."), { target: { value: "epinard" } })
    expect(noms()).toEqual(["Épinard"])
  })

  it("range les noms dans l'ordre alphabétique français (FB-MOTQG6)", () => {
    render(table({ data: LIGNES.slice(1) }))
    fireEvent.click(screen.getByRole("button", { name: /Nom/ }))
    expect(noms()).toEqual(["Endive", "Épinard", "Zinnia"])
  })

  it("une recherche sans résultat ne se lit pas comme une liste vide (FB-ADYXIS)", () => {
    render(table())
    fireEvent.change(screen.getByPlaceholderText("Rechercher..."), { target: { value: "radiss" } })
    expect(screen.getByText("Aucune ligne ne correspond à cette recherche.")).toBeTruthy()
    expect(screen.queryByText(/Aucune planche/)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Effacer la recherche" }))
    expect(noms()).toHaveLength(4)
  })

  it("garde le message de la page sans donnée, ou quand le serveur cherche", () => {
    const { unmount } = render(table({ data: [] }))
    fireEvent.change(screen.getByPlaceholderText("Rechercher..."), { target: { value: "x" } })
    expect(screen.getByText("Aucune planche. Ajoutez la première.")).toBeTruthy()
    unmount()
    render(table({ data: [], onSearch: vi.fn(), searchValue: "x" }))
    expect(screen.getByText("Aucune planche. Ajoutez la première.")).toBeTruthy()
  })

  it("ouvre une ligne au clavier et exporte les lignes affichées, dans l’ordre affiché", () => {
    const onRowClick = vi.fn(), onExport = vi.fn()
    render(table({ onRowClick, onExport, data: LIGNES.slice(1) }))
    const ligne = screen.getByText("Zinnia").closest("tr")!
    expect(ligne.tabIndex).toBe(0)
    fireEvent.keyDown(ligne, { key: "Enter" })
    expect(onRowClick).toHaveBeenCalledWith(LIGNES[1])
    fireEvent.change(screen.getByPlaceholderText("Rechercher..."), { target: { value: "n" } })
    fireEvent.click(screen.getByRole("button", { name: /Nom/ }))
    fireEvent.click(screen.getByRole("button", { name: /Export/ }))
    expect(onExport.mock.calls[0][0].map((l: Ligne) => l.nom)).toEqual(["Endive", "Épinard", "Zinnia"])
  })
})
