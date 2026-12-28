// @vitest-environment jsdom
import { createElement } from "react"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ usePathname: () => "/boutique/fictive" }))
vi.mock("lucide-react", () => import("@/lib/phosphor-icons"))
import { CookieBanner } from "./CookieBanner"

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); document.body.removeAttribute("data-scroll-locked"); document.body.removeAttribute("style") })

const bandeau = () => screen.queryByRole("dialog", { name: "Bannière cookies" })

it.each([
  ["défilement verrouillé", () => document.body.setAttribute("data-scroll-locked", "1"), () => document.body.removeAttribute("data-scroll-locked")],
  ["page inerte", () => { document.body.style.pointerEvents = "none" }, () => { document.body.style.pointerEvents = "" }],
])("le bandeau s’efface devant une fenêtre ouverte (%s) et revient ensuite, sans choix à sa place", async (_cas, ouvrir, fermer) => {
  render(createElement(CookieBanner))
  expect(bandeau()).toBeTruthy()
  act(ouvrir)
  await waitFor(() => expect(bandeau()).toBeNull())
  expect(localStorage.length).toBe(0)
  act(fermer)
  await waitFor(() => expect(bandeau()).toBeTruthy())
})
