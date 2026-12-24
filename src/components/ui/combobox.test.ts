// @vitest-environment jsdom
import { createElement, useState } from "react"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { Combobox } from "./combobox"
import { clientChoisi, optionsClients } from "@/lib/comptabilite/rattachement-client"

function Essai() {
  const [valeur, setValeur] = useState("")
  return createElement(Combobox, {
    id: "variete",
    value: valeur,
    onValueChange: setValeur,
    options: [{ value: "Nord", label: "Nord" }, { value: "Sud", label: "Sud" }],
  })
}

// jsdom n'a ni ResizeObserver ni scrollIntoView, que la liste (cmdk) appelle.
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
  Element.prototype.scrollIntoView ??= () => {}
})
afterEach(cleanup)

describe("Combobox", () => {
  it("après un choix au clavier, rend le focus au champ sans rouvrir la liste", async () => {
    render(createElement(Essai))
    const champ = document.getElementById("variete") as HTMLInputElement
    fireEvent.focus(champ)
    const recherche = document.querySelector("[cmdk-input]") as HTMLInputElement
    recherche.focus()
    fireEvent.keyDown(recherche, { key: "Enter" })

    expect(champ.value).toBe("Nord")
    // Radix rend le focus après le démontage de la liste, au tour suivant.
    await waitFor(() => expect(document.activeElement).toBe(champ))
    expect(screen.queryByRole("option", { name: "Sud" })).toBeNull()
  })

  it("après un choix au pointeur, ne rouvre pas la liste", () => {
    render(createElement(Essai))
    const champ = document.getElementById("variete") as HTMLInputElement
    fireEvent.focus(champ)
    fireEvent.click(screen.getByRole("option", { name: "Sud" }))

    expect(champ.value).toBe("Sud")
    expect(screen.queryByRole("option", { name: "Nord" })).toBeNull()
  })
})

// Revue du 2026-12-19 : deux fiches du même nom se confondaient dans la liste,
// et la vente partait toujours à la première.
describe("Combobox des clients homonymes", () => {
  const fiches = [
    { id: 901, nom: "Camille Martin", ville: "Pau" },
    { id: 902, nom: "Camille Martin", ville: "Lyon" },
    { id: 903, nom: "Camille Martin", ville: "Lyon" },
  ]
  const options = optionsClients(fiches)
  function ChoixClient() {
    const [texte, setTexte] = useState("")
    return createElement("div", null,
      createElement(Combobox, { id: "client", value: texte, onValueChange: setTexte, options }),
      createElement("output", null, String(clientChoisi(options, texte)?.id ?? "aucune")))
  }

  it.each(fiches)("choisir la fiche $id de $ville désigne bien cette fiche", ({ id }) => {
    render(createElement(ChoixClient))
    fireEvent.focus(document.getElementById("client") as HTMLInputElement)
    expect(screen.getAllByRole("option")).toHaveLength(3)
    fireEvent.click(screen.getByRole("option", { name: options.find((o) => o.client.id === id)!.label }))
    expect(document.querySelector("output")!.textContent).toBe(String(id))
  })

  it("un nom saisi librement ne désigne aucune des trois", () => {
    render(createElement(ChoixClient))
    fireEvent.change(document.getElementById("client") as HTMLInputElement, { target: { value: "Camille Martin" } })
    expect(document.querySelector("output")!.textContent).toBe("aucune")
  })
})
