import { describe, expect, it } from "vitest"

import type { ApportsPlanche } from "@/lib/fertilisation/synthese"
import { lignesCsvApports } from "./ApportsFerme"

const ligne = (surcharge: Partial<ApportsPlanche>): ApportsPlanche => ({
  plancheId: "p1", plancheNom: "Nord 1", surfaceM2: 12.5, nonComptes: 0,
  total: { n: 0.3456, p2o5: 0.16, k2o: 0.24, partiels: [], apports: 2 },
  ...surcharge,
})

describe("export CSV des apports par planche", () => {
  it("écrit les kilos puis les doses, en nombres que le tableur additionne", () => {
    const [entete, premiere] = lignesCsvApports([ligne({})])
    expect(entete).toEqual(["Planche", "Surface (m2)", "Apports", "Apports non comptés", "N (kg)", "P2O5 (kg)", "K2O (kg)", "N (g/m2)", "P2O5 (g/m2)", "K2O (g/m2)", "Total partiel"])
    expect(premiere).toEqual(["Nord 1", 12.5, 2, 0, 0.346, 0.16, 0.24, 27.6, 12.8, 19.2, ""])
  })

  it("laisse vides la surface et les doses inconnues, et nomme les éléments dont le total est un minimum", () => {
    const [, sansPlanche] = lignesCsvApports([ligne({ plancheId: null, plancheNom: null, surfaceM2: null, nonComptes: 1, total: { n: 0.3, p2o5: 0, k2o: 0, partiels: ["p2o5", "k2o"], apports: 2 } })])
    expect(sansPlanche).toEqual(["Sans planche", null, 2, 1, 0.3, 0, 0, null, null, null, "P2O5 K2O"])
  })
})
