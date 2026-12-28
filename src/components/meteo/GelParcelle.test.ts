// @vitest-environment jsdom
/** Repères de gel : le jour affiché est celui d'une gelée mesurée, il est compris. */
import { createElement } from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { statistiquesGel } from "@/lib/agroclimat/gel"
import { libelleCase } from "@/lib/agroclimat/libelles"

vi.mock("@/hooks/use-acces-service", () => ({ useAccesService: () => ({ acces: { meteo: true } }) }))
import { GelParcelle } from "./GelParcelle"

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it("annonce la dernière gelée « au plus tard le » et la première « au plus tôt le » (QA cmy7nv94v)", async () => {
  const repere = (mediane: number, prudence: number) => ({ annees: 30, anneesSansGel: 0, mediane, prudence, extreme: null })
  const gelee = { ...statistiquesGel([]), periode: { debut: 1996, fin: 2025 }, printemps: repere(97, 112), automne: repere(310, 295) }
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ etat: "pret", parcelle: { id: "p", nom: "Plein champ", exemple: false }, gelee, forteGelee: gelee })))
  render(createElement(GelParcelle, { parcelleId: "p" }))
  await screen.findByText("Gel sur Plein champ")
  expect([...document.querySelectorAll("dd")].map((d) => d.textContent)).toEqual([
    `au plus tard le ${libelleCase(97)}`, `au plus tard le ${libelleCase(112)}`, `au plus tôt le ${libelleCase(310)}`, `au plus tôt le ${libelleCase(295)}`,
  ])
})
