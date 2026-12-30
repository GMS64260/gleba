// @vitest-environment jsdom
import { createElement, type FunctionComponent, type ReactNode } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ListeRepliable } from "./liste-repliable"

afterEach(cleanup)
const poser = (noms: string[], plus: object = {}) =>
  createElement(ListeRepliable as unknown as FunctionComponent<Record<string, unknown>>, { elements: noms, limite: 2, nom: "espèces", ...plus }, ((nom: string) => createElement("span", { key: nom }, nom)) as unknown as ReactNode)

describe("« +3 » ouvre ce qu'il annonce (fiche du 2026-12-27)", () => {
  it("déplie puis replie, sans déclencher la ligne qui le porte", () => {
    const ouvrirFiche = vi.fn()
    render(createElement("div", { onClick: ouvrirFiche }, poser(["Ail", "Basilic", "Carotte", "Dahlia"])))
    expect(screen.queryByText("Carotte")).toBeNull()
    const bouton = screen.getByRole("button", { name: "+2 espèces, tout afficher" })
    expect(bouton.getAttribute("aria-expanded")).toBe("false")
    fireEvent.click(bouton)
    expect(screen.getByText("Dahlia")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Réduire la liste des espèces" }))
    expect(screen.queryByText("Dahlia")).toBeNull()
    expect(ouvrirFiche).not.toHaveBeenCalled()
  })

  it("garde Entrée pour lui, mais laisse Échap fermer la fiche ou la fenêtre qui le porte", () => {
    const touche = vi.fn()
    render(createElement("div", { onKeyDown: (e: { key: string }) => touche(e.key) }, poser(["Ail", "Basilic", "Carotte", "Dahlia"])))
    const bouton = screen.getByRole("button", { name: "+2 espèces, tout afficher" })
    fireEvent.keyDown(bouton, { key: "Enter" })
    fireEvent.keyDown(bouton, { key: "Escape" })
    expect(touche.mock.calls).toEqual([["Escape"]])
  })

  it("un seul élément caché se montre au lieu de s'annoncer", () => {
    render(poser(["Ail", "Basilic", "Carotte"]))
    expect(screen.getByText("Carotte")).toBeTruthy()
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("énumère en ligne avec son séparateur", () => {
    const { container } = render(poser(["Ail", "Basilic", "Carotte", "Dahlia"], { separateur: ", " }))
    expect(container.textContent).toMatch(/^Ail, Basilic \+2/)
  })
})
