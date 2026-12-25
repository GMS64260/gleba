import { describe, expect, it } from "vitest"
import { rangeeAilleurs } from "./rangement-annee"

describe("saisie datée d'une autre année que la liste affichée", () => {
  it("le dit pour une dépense de décembre saisie en janvier", () => {
    expect(rangeeAilleurs("2026-12-28", 2027)).toBe("Rangée en 2026 : choisissez cette année pour la voir.")
    expect(rangeeAilleurs("2026-12-28T08:30", 2027)).toContain("2026")
  })
  it("ne dit rien quand la ligne apparaît dans la liste, ni sans date", () => {
    expect(rangeeAilleurs("2027-01-04", 2027)).toBeNull()
    expect(rangeeAilleurs("", 2027)).toBeNull()
    expect(rangeeAilleurs(null, 2027)).toBeNull()
  })
})
