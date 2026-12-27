// @vitest-environment jsdom
import { createElement } from "react"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ReleveGpsDialog } from "./ReleveGpsDialog"

type Suivi = { position: PositionCallback; erreur: PositionErrorCallback }
const suivis: Suivi[] = []
const clearWatch = vi.fn()
const fetchMock = vi.fn(async () => Response.json({}))
const arbres = [1, 2, 3].map((id) => ({ id, nom: `Arbre ${id}`, espece: null, variete: null }))
const mesurer = (lat: number, suivi = suivis[suivis.length - 1]) => act(() => suivi.position({ coords: { latitude: lat, longitude: 1, accuracy: 4 } } as GeolocationPosition))
const perdre = () => act(() => suivis[suivis.length - 1].erreur({ code: 3, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError))
const enregistrer = () => screen.getByRole("button", { name: "Enregistrer et suivant" }) as HTMLButtonElement

beforeEach(() => {
  suivis.length = 0
  fetchMock.mockClear()
  vi.stubGlobal("fetch", fetchMock)
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { geolocation: {
    watchPosition: (position: PositionCallback, erreur: PositionErrorCallback) => suivis.push({ position, erreur }), clearWatch,
  } }))
  render(createElement(ReleveGpsDialog, { open: true, onOpenChange: vi.fn(), arbres, onSaved: vi.fn() }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

// Fiche du 2026-12-27 : la position du premier arbre partait sur le suivant.
describe("relevé GPS en série : une mesure par arbre", () => {
  it("après Enregistrer, attend une mesure neuve et ignore celle de l'arbre précédent", async () => {
    mesurer(44.1)
    fireEvent.click(enregistrer())
    await screen.findByText("Arbre 2")
    expect(enregistrer().disabled).toBe(true)
    mesurer(44.1, suivis[0])
    expect(enregistrer().disabled).toBe(true)
    mesurer(44.2)
    fireEvent.click(enregistrer())
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(fetchMock.mock.calls.map((appel) => { const [url, o] = appel as unknown as [string, { body: string }]; return [url, JSON.parse(o.body).gpsLat] }))
      .toEqual([["/api/arbres/1", 44.1], ["/api/arbres/2", 44.2]])
  })
  it("après Passer, la mesure ne suit pas", () => {
    mesurer(44.1)
    fireEvent.click(screen.getByRole("button", { name: "Passer" }))
    expect(screen.getByText("Arbre 2")).toBeTruthy()
    expect(enregistrer().disabled).toBe(true)
  })
  it("signal perdu : la dernière position n'est plus proposée", () => {
    mesurer(44.1)
    perdre()
    expect(enregistrer().disabled).toBe(true)
    mesurer(44.3)
    expect(enregistrer().disabled).toBe(false)
  })
})
