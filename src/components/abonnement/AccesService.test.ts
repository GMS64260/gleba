// @vitest-environment jsdom
/** La page ne se monte qu'une fois : retirée pendant la lecture de l'accès, elle se chargeait deux fois et perdait ses liens à ouverture unique. */
import * as React from "react"
import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { GardePageService } from "./AccesService"

const etat = vi.hoisted(() => ({ session: null as null | { user: { id: string } }, chemin: "/verger", acces: null as null | object, erreur: false }))
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: etat.session }) }))
vi.mock("next/navigation", () => ({ usePathname: () => etat.chemin, useSearchParams: () => new URLSearchParams() }))
vi.mock("@/hooks/use-acces-service", () => ({ useAccesService: () => ({ acces: etat.acces, erreur: etat.erreur }) }))

const montages = vi.fn()
function Page() {
  React.useEffect(() => { montages() }, [])
  return React.createElement("p", null, "Écran du verger")
}
const garde = () => React.createElement(GardePageService, null, React.createElement(Page))
beforeEach(() => { montages.mockClear(); Object.assign(etat, { session: null, chemin: "/verger", acces: null, erreur: false }) })
afterEach(cleanup)

it("la page reste en place pendant que la session puis l'accès se lisent", () => {
  const { rerender } = render(garde())
  for (const suite of [{ session: { user: { id: "u" } } }, { erreur: true }, { acces: { etat: "gratuit-vie" }, erreur: false }]) {
    act(() => { Object.assign(etat, suite); rerender(garde()) })
    expect(screen.getByText("Écran du verger")).toBeTruthy()
  }
  expect(montages).toHaveBeenCalledTimes(1)
})

it("une fonction que l'offre ne comprend pas est refusée dès que l'accès est connu", () => {
  Object.assign(etat, { session: { user: { id: "u" } }, chemin: "/meteo", acces: { etat: "gratuit", maraichage: true, verger: true, elevage: true, facturation: true, commun: true, ia: false, meteo: false, boutique: false, gestion: false } })
  render(garde())
  expect(screen.queryByText("Écran du verger")).toBeNull()
  expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("comprise dans Complet")
})
