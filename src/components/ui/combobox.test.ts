// @vitest-environment jsdom
import { createElement, useState } from "react"
import { afterEach, beforeAll, describe, expect, it } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { Combobox } from "./combobox"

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
