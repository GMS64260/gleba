import { describe, expect, it } from "vitest"
import { rangerRetoursParStatut, TRI_RETOURS_RECENTS } from "./ordre-retours"

describe("ordre des retours de /admin/bugs (D313)", () => {
  it("demande à la base les plus récents, sans tri par statut avant la limite", () => {
    expect(TRI_RETOURS_RECENTS).toEqual([{ createdAt: "desc" }, { id: "desc" }])
  })

  it("range les retours choisis par statut, puis du plus récent au plus ancien", () => {
    const j = (n: number) => new Date(Date.UTC(2026, 10, n))
    const ranges = rangerRetoursParStatut([
      { id: "resolu-recent", status: "RESOLVED" as const, createdAt: j(29) },
      { id: "ouvert-ancien", status: "OPEN" as const, createdAt: j(2) },
      { id: "en-cours", status: "IN_PROGRESS" as const, createdAt: j(10) },
      { id: "ouvert-recent", status: "OPEN" as const, createdAt: j(28) },
    ])
    expect(ranges.map((r) => r.id)).toEqual(["ouvert-recent", "ouvert-ancien", "en-cours", "resolu-recent"])
  })
})
