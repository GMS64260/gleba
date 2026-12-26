// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ListeCartes } from "./liste-cartes"

afterEach(cleanup)

const plantes = ["Carotte", "Panais", "Radis"].map((nom) => ({ id: nom.toLowerCase(), nom }))
function afficher(choisi: string | null = null) {
  const onChoisir = vi.fn()
  const contenu = (p: { id: string; nom: string }) => createElement("span", null, p.nom, createElement("button", { type: "button" }, `Fiche ${p.nom}`))
  const proprietes = { nom: "Plantes", elements: plantes, cle: (p: { id: string }) => p.id, choisi, onChoisir }
  render(createElement(ListeCartes<{ id: string; nom: string }>, { ...proprietes, ...{ children: contenu } }))
  return onChoisir
}
const carte = (nom: string) => screen.getByRole("option", { name: new RegExp(`^${nom}`) })
const etapes = () => screen.getAllByRole("option").map((c) => c.tabIndex)

describe("liste de cartes au clavier (FB-37MBXB)", () => {
  it("compte pour une seule étape de tabulation, la carte choisie sinon la première", () => {
    afficher()
    expect(etapes()).toEqual([0, -1, -1])
    cleanup()
    afficher("radis")
    expect(etapes()).toEqual([-1, -1, 0])
    expect(carte("Radis").getAttribute("aria-selected")).toBe("true")
  })

  it("les flèches parcourent sans choisir, Entrée et Espace choisissent", () => {
    const onChoisir = afficher()
    carte("Carotte").focus()
    fireEvent.keyDown(carte("Carotte"), { key: "ArrowDown" })
    expect(document.activeElement).toBe(carte("Panais"))
    expect(etapes()).toEqual([-1, 0, -1])
    fireEvent.keyDown(carte("Panais"), { key: "End" })
    expect(document.activeElement).toBe(carte("Radis"))
    fireEvent.keyDown(carte("Radis"), { key: "ArrowDown" })
    expect(document.activeElement).toBe(carte("Radis"))
    expect(onChoisir).not.toHaveBeenCalled()
    fireEvent.keyDown(carte("Radis"), { key: "Enter" })
    fireEvent.keyDown(carte("Radis"), { key: " " })
    expect(onChoisir.mock.calls.map(([p]) => p.id)).toEqual(["radis", "radis"])
  })

  it("une touche frappée dans un bouton de la carte lui reste", () => {
    const onChoisir = afficher()
    fireEvent.keyDown(screen.getByRole("button", { name: "Fiche Panais" }), { key: "Enter" })
    expect(onChoisir).not.toHaveBeenCalled()
  })
})
