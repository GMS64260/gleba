// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/irrigation-conseil", () => ({ computeConseilIrrigation: vi.fn() }))

import { conseil, culture, JOUR, plan, reserve } from "@/lib/__tests__/fixtures/conseil-arrosage"
import { bilanArrosage } from "@/lib/jardin/arrosage-plan"
import { CoucheArrosage } from "./CoucheArrosage"

afterEach(cleanup)

const place = { posX: 0, posY: 0, rotation2D: 0, largeur: 0.8, longueur: 10 }

describe("manque d'eau sur le plan 2D", () => {
  it("ne couvre que les planches qui manquent d'eau", () => {
    const fraiche = culture("bien", reserve(3)), seche = culture("sec", reserve(40)), exclue = culture("exclue", reserve(48), { aIrriguer: false })
    const sansMeteo = culture("meteo", null, { sansMeteo: "meteo-indisponible" })
    const sansTaille = culture("taille", reserve(40))
    Object.assign(sansTaille.planche!, { largeur: null, longueur: null })
    const cultures = [fraiche, seche, sansMeteo, sansTaille, exclue]
    const planches = [...cultures.map(c => plan(c.planche!.id, [c])), plan("vide")]
    const { planches: eau } = bilanArrosage(conseil(cultures), planches, JOUR)
    const { container } = render(createElement("svg", null,
      createElement(CoucheArrosage, { planches: planches.map(p => ({ ...place, id: p.id })), eau, scale: 16 })))
    // Assez d'eau, hors arrosage ou sans culture : la planche garde son aspect.
    const dessinees = [...container.querySelectorAll("[data-eau]")]
    expect(dessinees.map(g => g.getAttribute("data-eau"))).toEqual(["critique", "inconnu", "inconnu"])
    const [critique, ...inconnues] = dessinees
    expect(critique.innerHTML).toContain("url(#eau-critique)")
    // Besoin inconnu : un bord en pointillés, ni voile ni motif de sécheresse.
    for (const g of inconnues) {
      expect(g.innerHTML).toContain("stroke-dasharray")
      expect([...g.querySelectorAll("rect")].map(r => r.getAttribute("fill"))).toEqual(["none", "none"])
    }
  })
})
