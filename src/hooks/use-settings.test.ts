// @vitest-environment jsdom
// FB-PXDTUH — une couleur choisie sur l'ordinateur restait inconnue du téléphone.

import { cleanup, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SETTINGS_KEY, defaultSettings, useSettings } from "./use-settings"

const local = () => JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null")
const repondre = (corps: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => Response.json(corps, { status })))

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe("réglages du plan", () => {
  it("les réglages du compte s'appliquent sur un appareil neuf, et y restent", async () => {
    repondre({ gardenSettings: { plancheColor: "#3366ff", defaultPlancheLargeur: 1.2 } })
    const { result } = renderHook(() => useSettings())
    expect(result.current.plancheColor).toBe(defaultSettings.plancheColor)
    await waitFor(() => expect(result.current.plancheColor).toBe("#3366ff"))
    expect(result.current.defaultPlancheLargeur).toBe(1.2)
    expect(local().plancheColor).toBe("#3366ff")
  })

  it("le compte fait foi sur une copie plus ancienne de ce navigateur", async () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ plancheColor: "#111111" }))
    repondre({ gardenSettings: { plancheColor: "#3366ff" } })
    const { result } = renderHook(() => useSettings())
    await waitFor(() => expect(result.current.plancheColor).toBe("#3366ff"))
  })

  it.each([
    ["serveur en panne", () => repondre({ error: "Panne" }, 500)],
    ["aucun réglage enregistré", () => repondre({})],
    ["réponse qui n'est pas un objet", () => repondre([])],
    ["hors connexion", () => vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch") }))],
  ])("%s : la copie de ce navigateur reste", async (_, panne) => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ plancheColor: "#111111" }))
    panne()
    const { result } = renderHook(() => useSettings())
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    await new Promise((r) => setTimeout(r, 0))
    expect(result.current.plancheColor).toBe("#111111")
    expect(local().plancheColor).toBe("#111111")
  })

  it("garde l'image de fond d'avant le stockage sur le serveur, avec son calage", async () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ plancheColor: "#111111", backgroundImage: "data:image/png;base64,AAAA", backgroundScale: 0.25 }))
    repondre({ gardenSettings: { plancheColor: "#3366ff", backgroundImage: null, backgroundScale: 0.1 } })
    const { result } = renderHook(() => useSettings())
    await waitFor(() => expect(result.current.plancheColor).toBe("#3366ff"))
    expect(local()).toMatchObject({ plancheColor: "#3366ff", backgroundImage: "data:image/png;base64,AAAA", backgroundScale: 0.25 })
  })
})
