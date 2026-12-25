import { describe, expect, it } from "vitest"

import { parcelleParDefautPlanche } from "./parcelle-par-defaut"

describe("parcelleParDefautPlanche", () => {
  it("retient la seule parcelle, quel que soit son usage", () => {
    expect(parcelleParDefautPlanche([{ id: "a", usage: null }])).toBe("a")
  })
  it("retient le seul potager parmi plusieurs parcelles", () => {
    expect(parcelleParDefautPlanche([
      { id: "pre", usage: "prairie", couches: [] },
      { id: "potager", usage: null, couches: ["MARAICHAGE"] },
    ])).toBe("potager")
  })
  it("ne devine pas entre deux potagers, ni sans parcelle", () => {
    expect(parcelleParDefautPlanche([{ id: "a", usage: "culture" }, { id: "b", usage: "jardin" }])).toBeNull()
    expect(parcelleParDefautPlanche([])).toBeNull()
  })
})
