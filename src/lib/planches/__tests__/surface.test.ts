import { describe, expect, it } from "vitest"
import { surfacePlanche, surfaceRetenue } from "../surface"

describe("surface d'une planche", () => {
  it("arrondit au centimètre carré", () => {
    expect(surfacePlanche(0.8, 17)).toBe(13.6)
  })

  it("ne s'invente pas à partir d'une seule mesure", () => {
    expect(surfacePlanche(1.2, null)).toBeNull()
    expect(surfacePlanche(0, 9)).toBeNull()
  })

  it("les dimensions priment sur la surface saisie", () => {
    expect(surfaceRetenue(1.6, 9, 99)).toBe(14.4)
  })

  it("une dimension à zéro retire la surface, même saisie (D337)", () => {
    expect(surfaceRetenue(0, 9, 14.4)).toBeNull()
    expect(surfaceRetenue(1.6, 0, undefined)).toBeNull()
  })

  it("sans dimension, la surface saisie reste telle quelle", () => {
    expect(surfaceRetenue(null, null, 40)).toBe(40)
    expect(surfaceRetenue(undefined, 9, undefined)).toBeUndefined()
    expect(surfaceRetenue(null, 9, null)).toBeNull()
  })
})
