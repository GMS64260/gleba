import { describe, expect, it } from "vitest"

import { mutationEtapeCulture } from "./mutations"

describe("mutations des lignes du jour", () => {
  it("une étape de culture a un inverse exact", () => {
    const m = mutationEtapeCulture(42, "semis", "Radis · B1")
    expect(m.url).toBe("/api/cultures/42")
    expect(m.corps).toEqual({ semisFait: true })
    expect(m.inverse).toEqual({ semisFait: false })
    expect(m.titre).toBe("Semis noté")
    expect(m.detail).toBe("Radis · B1")
    expect(mutationEtapeCulture(7, "plantation").corps).toEqual({ plantationFaite: true })
  })
})

// Fiche du 2026-12-31 : le semis coché sur l'accueil du téléphone validait la culture qui l'avait remplacé au bureau.
describe("étape d'une culture cochée depuis l'accueil", () => {
  it("dit la version lue à la composition ; l'inverse défait le geste sans elle", async () => {
    const { mutationEtapeCulture } = await import("./mutations")
    expect(mutationEtapeCulture(5, "semis", "Radis · B1", 4)).toMatchObject({ url: "/api/cultures/5", corps: { semisFait: true, versionLue: 4 }, inverse: { semisFait: false } })
    expect(mutationEtapeCulture(5, "plantation", undefined, 0).corps).toEqual({ plantationFaite: true, versionLue: 0 })
    expect(mutationEtapeCulture(5, "semis").corps).toEqual({ semisFait: true })
    expect(mutationEtapeCulture(5, "semis", undefined, null).corps).toEqual({ semisFait: true })
  })
})

