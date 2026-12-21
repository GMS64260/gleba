import { describe, expect, it } from "vitest"
import { MESSAGE_AVIS_RESERVES, refusCompteDemo } from "./refus-demo"

describe("refusCompteDemo", () => {
  it("reconnaît le refus du compte de démonstration", () => {
    expect(refusCompteDemo(403, { error: "…", code: "COMPTE_DEMO" })).toBe(MESSAGE_AVIS_RESERVES)
  })
  it("laisse les autres refus et les pannes en erreur", () => {
    expect(refusCompteDemo(403, { error: "…", code: "COMPTE_INACTIF" })).toBeNull()
    expect(refusCompteDemo(500, { code: "COMPTE_DEMO" })).toBeNull()
    expect(refusCompteDemo(403, null)).toBeNull()
    expect(refusCompteDemo(403, "COMPTE_DEMO")).toBeNull()
  })
})
