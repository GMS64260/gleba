import { describe, expect, it } from "vitest"
import { formatEntites, formatSurface } from "./parcelle-constants"

describe("entités rattachées à une parcelle", () => {
  it("compte les ouvrages du plan, seuls ou avec une planche (D406)", () => {
    expect(formatEntites({ planches: 0, arbres: 0, lotsAnimaux: 0, objetsJardin: 1 })).toBe("1 objet du plan")
    expect(formatEntites({ planches: 1, arbres: 0, lotsAnimaux: 0, objetsJardin: 2 })).toBe("1 planche, 2 objets du plan")
  })
  it("reste muet sans rien de rattaché, y compris pour une réponse sans le décompte des objets", () => {
    expect(formatEntites({ planches: 0, arbres: 0, lotsAnimaux: 0 })).toBe("")
  })
})

describe("surface d'une parcelle", () => {
  it("s'écrit en m² sous un hectare (D405)", () => {
    expect(formatSurface(0.04)).toBe("400 m²")
    expect(formatSurface(1.5)).toBe("1.50 ha")
    expect(formatSurface(null)).toBe("-")
  })
})
