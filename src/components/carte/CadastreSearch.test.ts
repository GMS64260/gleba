// @vitest-environment jsdom
import { createElement } from "react"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import CadastreSearch from "./CadastreSearch"

const parcelle = {
  geometry: { type: "MultiPolygon", coordinates: [] },
  properties: { idu: "39476000AB0012", section: "AB", numero: "0012", contenance: 12345, code_insee: "39476", nom_com: "Saint-Aubin" },
}
let communes: { nom: string; code: string; codesPostaux: string[] }[]
const fetchMock = vi.fn(async (url: string) => {
  if (url.startsWith("/api/carte/communes")) return Response.json(communes)
  if (url.startsWith("/api/carte/cadastre")) return Response.json({ features: [parcelle] })
  throw new Error(`Requête inattendue : ${url}`)
})
const lecturesCadastre = () => fetchMock.mock.calls.map(([url]) => url).filter((url) => url.startsWith("/api/carte/cadastre"))

beforeEach(() => {
  fetchMock.mockClear()
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const chercher = async (saisie: string, onImport = vi.fn(async () => true)) => {
  render(createElement(CadastreSearch, { onImport }))
  fireEvent.change(screen.getByPlaceholderText("Commune (ex: Aurillac)"), { target: { value: saisie } })
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Rechercher" })) })
  return onImport
}

describe("recherche cadastrale", () => {
  it("demande laquelle quand deux communes portent le même nom", async () => {
    communes = [
      { nom: "Saint-Aubin", code: "02671", codesPostaux: ["02300"] },
      { nom: "Saint-Aubin", code: "39476", codesPostaux: ["39410"] },
      { nom: "Saint-Aubin-Celloville", code: "76558", codesPostaux: ["76520"] },
    ]
    await chercher("saint aubin")
    expect(lecturesCadastre()).toEqual([])
    expect(screen.queryByText(/Celloville/)).toBeNull()
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Saint-Aubin (39410)" })) })
    expect(lecturesCadastre()).toEqual(["/api/carte/cadastre?commune=39476"])
    expect(screen.getByText("Saint-Aubin - AB 0012")).toBeTruthy()
  })

  it("prend sans demander la seule commune du nom exact", async () => {
    communes = [
      { nom: "Aurillac", code: "15014", codesPostaux: ["15000"] },
      { nom: "Aurillac-sur-Vendinelle", code: "31000", codesPostaux: ["31460"] },
    ]
    await chercher("Aurillac")
    expect(lecturesCadastre()).toEqual(["/api/carte/cadastre?commune=15014"])
  })

  it("nomme la commune quand la recherche part d'un code INSEE", async () => {
    await chercher("39476")
    expect(screen.getByText("Saint-Aubin - AB 0012")).toBeTruthy()
    expect(screen.getByText("1,23 ha")).toBeTruthy()
  })

  it("laisse réimporter une parcelle dont l'import a échoué", async () => {
    const onImport = await chercher("39476", vi.fn(async () => false))
    const bouton = () => screen.getByTitle(/Importer cette parcelle|Parcelle déjà importée/) as HTMLButtonElement
    await act(async () => { fireEvent.click(bouton()) })
    await waitFor(() => expect(bouton().disabled).toBe(false))
    expect(bouton().title).toBe("Importer cette parcelle")
    onImport.mockResolvedValue(true)
    await act(async () => { fireEvent.click(bouton()) })
    await waitFor(() => expect(bouton().title).toBe("Parcelle déjà importée"))
    expect(bouton().disabled).toBe(true)
  })
})
