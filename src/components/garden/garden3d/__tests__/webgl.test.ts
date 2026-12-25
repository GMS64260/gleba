// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

vi.mock("next/dynamic", () => ({ default: () => () => createElement("div", { "data-testid": "scene" }) }))

import { Garden3DView } from "../index"

afterEach(() => { cleanup(); vi.restoreAllMocks() })
const data = { planches: [], objets: [], arbres: [] }

it("prévient la page au lieu de monter la scène sans WebGL (FB-RDWXH6)", () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
  const onIndisponible = vi.fn()
  render(createElement(Garden3DView, { data, onIndisponible }))
  expect(onIndisponible).toHaveBeenCalledOnce()
  expect(screen.queryByTestId("scene")).toBeNull()
})

it("monte la scène et rend le contexte d'essai quand WebGL répond", () => {
  const loseContext = vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ getExtension: () => ({ loseContext }) } as never)
  const onIndisponible = vi.fn()
  render(createElement(Garden3DView, { data, onIndisponible }))
  expect(screen.getByTestId("scene")).toBeTruthy()
  expect(loseContext).toHaveBeenCalledOnce()
  expect(onIndisponible).not.toHaveBeenCalled()
})
