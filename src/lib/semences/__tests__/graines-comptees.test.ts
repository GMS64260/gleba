/** Plants à repiquer : des graines comptées se comparent à des graines, avant tout arrondi en grammes (#167). */
import { describe, expect, it } from "vitest"

import { calculerBesoin } from "../calcul"
import { stockSemencesEffectifG } from "../stock-effectif"

const semis = (nbPlants: number, plus: Partial<Parameters<typeof calculerBesoin>[0]> = {}) => calculerBesoin({
  mode: "plant_repique", surfaceM2: 0, nbPlants, uniteDose: "graines_plant", doseGParM2: 1, grainesParGramme: 325, margeSecuritePct: 0,
  // L'estimation que la planification transmet à côté du compte.
  stockGrammes: plus.grainesComptees ? stockSemencesEffectifG({ stockNbGraines: plus.grainesComptees, nbGrainesG: 325 }).grammes : 0,
  ...plus,
})

describe("stock compté en graines", () => {
  it("35 graines suffisent à 35 godets, il en manque une pour 36", () => {
    expect(semis(35, { grainesComptees: 35 })).toMatchObject({ statut: "OK", manqueGraines: 0, manqueGrammes: 0 })
    const manque = semis(36, { grainesComptees: 35 })
    expect(manque).toMatchObject({ statut: "LOW", besoinGraines: 36, manqueGraines: 1 })
    expect(manque.manqueGrammes).toBeCloseTo(1 / 325, 5)
  })

  it("1 graine pour 1 godet : un besoin de 3 mg n'est pas une dose manquante", () => {
    expect(semis(1, { grainesComptees: 1 })).toMatchObject({ statut: "OK", besoinGraines: 1 })
    expect(semis(1)).toMatchObject({ statut: "MISSING", manqueGraines: 1 })
  })

  it("2 × 40 godets moins 35 graines : 45 à commander, 57 avec 15 % de marge", () => {
    expect(semis(80, { grainesComptees: 35 })).toMatchObject({ besoinGraines: 80, manqueGraines: 45 })
    expect(semis(80, { grainesComptees: 35, margeSecuritePct: 15 })).toMatchObject({ besoinGraines: 92, manqueGraines: 57 })
  })

  it("sans graines par gramme, le besoin et le stock restent des graines", () => {
    expect(semis(80, { grainesParGramme: null, stockUnites: 35 })).toMatchObject({
      besoinGrammes: 0, besoinCaieux: 80, besoinGraines: 80, manqueCaieux: 45, manqueGraines: 45, statut: "LOW",
    })
  })

  it("un poids mesuré garde la priorité : comparé en grammes, le manque dit aussi ses graines", () => {
    expect(semis(650, { stockGrammes: 1 })).toMatchObject({ besoinGrammes: 2, manqueGrammes: 1, manqueGraines: 325, statut: "LOW" })
    expect(semis(650, { stockGrammes: 2 })).toMatchObject({ manqueGrammes: 0, manqueGraines: 0, statut: "OK" })
  })
})

describe("statut et quantité à commander", () => {
  const direct = (surfaceM2: number, stockGrammes: number, margeSecuritePct = 0) =>
    calculerBesoin({ mode: "graine_directe", surfaceM2, nbPlants: 0, doseGParM2: 1, margeSecuritePct, stockGrammes })

  it("rien à commander, donc jamais « Insuffisant » (0,345 g pesés pour 0,345 g)", () => {
    expect(direct(0.345, 0.345)).toMatchObject({ manqueGrammes: 0, statut: "OK" })
    expect(direct(0.3, 0.0004)).toMatchObject({ statut: "LOW" })
  })

  it("le statut suit la marge : 9,68 g couvrent 9 g, pas 10,35 g (D91)", () => {
    expect(direct(9, 9.68)).toMatchObject({ statut: "OK" })
    expect(direct(9, 9.68, 15)).toMatchObject({ statut: "LOW", manqueGrammes: 0.67 })
    expect(direct(9, 0)).toMatchObject({ statut: "MISSING" })
  })

  it("un semis direct ne se compte pas en graines", () => {
    expect(direct(9, 1)).toMatchObject({ besoinGraines: null, manqueGraines: null })
  })
})
