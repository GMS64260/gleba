// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, render } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import type { VenteCommercialeVerger } from "@/lib/verger/suivi-commercial-types"
import { RevenusProductions } from "./SuiviVenteCommerciale"

const ferme = vi.hoisted(() => ({ devise: "XPF" as "EUR" | "XPF" | null }))
vi.mock("@/hooks/use-devise", () => ({ useDevise: () => ferme.devise }))
afterEach(cleanup)

const lignes = (direct: number, commercial: object[] = []) => {
  const { container } = render(createElement(RevenusProductions, { direct, commercial: commercial as VenteCommercialeVerger[] }))
  return [...container.querySelectorAll("p")].map((p) => p.textContent!.replace(/\s/g, " "))
}

it("les ventes directes comptent dans la monnaie de la ferme, une pièce dans la sienne", () => {
  expect(lignes(3031)).toEqual(["3 031 F CA"])
  expect(lignes(3000, [{ revenuTTC: 500, devise: "XPF" }, { revenuTTC: 12, devise: "EUR" }])).toEqual(["3 500 F CA", "12,00 € CA"])
})

it("monnaie pas encore lue : aucun montant annoncé", () => {
  ferme.devise = null
  expect(lignes(3031)).toEqual([])
})
