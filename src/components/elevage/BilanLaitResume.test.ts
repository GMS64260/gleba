// @vitest-environment jsdom
import { createElement } from "react"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { BilanLaitResume } from "./BilanLaitResume"
import type { BilanLait } from "@/lib/elevage/bilan-lait"

afterEach(cleanup)

describe("BilanLaitResume", () => {
  // D403 — à une décimale, 8,42 + 6,04 s'affichaient 8,4 + 6 pour 14,5 collectés.
  it("affiche les volumes au centilitre, comme la grille de collecte", () => {
    const bilan = {
      debut: "2026-12-01", fin: "2026-12-07", nbCollectes: 3, ventesHorsLitres: 0,
      collecte: 14.46, ecarte: 0, livre: 8.42, venduCru: 0, transforme: 6.04, nonAffecte: 0,
    } as unknown as BilanLait
    render(createElement(BilanLaitResume, { bilans: { jours7: bilan, mois: bilan } }))
    expect(screen.getAllByText("14,46 L").length).toBeGreaterThan(0)
    expect(screen.getAllByText("8,42 L").length).toBeGreaterThan(0)
    expect(screen.getAllByText("6,04 L").length).toBeGreaterThan(0)
  })
})
