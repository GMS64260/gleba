// @vitest-environment jsdom
/** Bandeau météo : jamais le relevé d'une parcelle sous le nom d'une autre (FB-GLEXU9). */
import { createElement } from "react"
import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@/hooks/use-acces-service", () => ({ useAccesService: () => ({ acces: { meteo: true } }) }))
vi.mock("lucide-react", () => import("@/lib/phosphor-icons"))
vi.mock("./MeteoWidget", () => ({ MeteoWidget: () => null }))
vi.mock("@/components/lunaire/LunaireWidget", () => ({ LunaireWidget: () => null }))
import { HeaderMeteoWidget } from "./HeaderMeteoWidget"

const parcelles = ["a", "b"].map((id) => ({ id, nom: `Parcelle ${id.toUpperCase()}`, centroidLat: 45, centroidLng: 3 }))
const releve = (temperature: number) => ({ actuelle: { temperature, weatherCode: 0, weatherDescription: "Ciel dégagé", humidity: 50, windSpeed: 5 }, alertes: [] })
const choisir = (id: string) => act(async () => { window.dispatchEvent(new CustomEvent("gleba:parcelle-meteo", { detail: id })) })

let meteoB: () => Promise<Response>
beforeEach(() => {
  window.localStorage.setItem("gleba_meteo_parcelle", "a")
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/api/carte") return Response.json(parcelles)
    return url.endsWith("=a") ? Response.json(releve(21)) : meteoB()
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear() })

it("météo refusée pour la nouvelle parcelle : elle est dite indisponible", async () => {
  meteoB = async () => new Response("{}", { status: 502 })
  render(createElement(HeaderMeteoWidget))
  await screen.findByText("21°C")
  await choisir("b")
  await screen.findByText("Météo indisponible")
  expect(screen.queryByText("21°C")).toBeNull()
})

it("pendant la lecture de la nouvelle parcelle, le relevé de l'ancienne n'est plus affiché", async () => {
  let repondre!: (r: Response) => void
  meteoB = () => new Promise((resolve) => { repondre = resolve })
  render(createElement(HeaderMeteoWidget))
  await screen.findByText("21°C")
  await choisir("b")
  expect(screen.queryByText("21°C")).toBeNull()
  await act(async () => repondre(Response.json(releve(8))))
  await screen.findByText("8°C")
  expect(screen.getByText("Parcelle B")).toBeTruthy()
})
