// @vitest-environment jsdom
import { createElement, useState } from "react"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { GpsPositionButton } from "./GpsPositionButton"

let repondre!: PositionCallback
beforeEach(() => vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { geolocation: { getCurrentPosition: (ok: PositionCallback) => { repondre = ok } } })))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const position = { coords: { latitude: 44, longitude: 1, accuracy: 5 } } as GeolocationPosition

describe("bouton Ma position : réponse tardive", () => {
  it("rend la position au formulaire du moment, pas à celui du clic", async () => {
    const recu = vi.fn()
    // Forme la plus exposée : un rappel qui recopie l'état lu à l'affichage.
    function Fiche() {
      const [notes, setNotes] = useState("")
      return createElement("div", null,
        createElement("input", { "aria-label": "Notes", value: notes, onChange: (e: { target: { value: string } }) => setNotes(e.target.value) }),
        createElement(GpsPositionButton, { onPosition: (fix) => recu({ notes, lat: fix.lat }) }))
    }
    render(createElement(Fiche))
    fireEvent.click(screen.getByRole("button", { name: "Ma position" }))
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "chancre au tronc" } })
    await act(async () => repondre(position))
    expect(recu).toHaveBeenCalledWith({ notes: "chancre au tronc", lat: 44 })
  })
  it("ignore la réponse arrivée après la fermeture", async () => {
    const recu = vi.fn()
    const vue = render(createElement(GpsPositionButton, { onPosition: recu }))
    fireEvent.click(screen.getByRole("button", { name: "Ma position" }))
    vue.unmount()
    await act(async () => repondre(position))
    expect(recu).not.toHaveBeenCalled()
  })
})
