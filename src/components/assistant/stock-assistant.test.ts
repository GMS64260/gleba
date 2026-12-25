import { describe, expect, it } from "vitest"
import type { VarieteData } from "./AssistantDialog"
import { aDuStock, trierVarietesParStock, verifierStock } from "./stock-assistant"

const variete = (champs: Partial<VarieteData>): VarieteData => ({ id: "v", especeId: "e", ...champs })

describe("badge et tri de l'assistant", () => {
  it("un nombre de graines sans poids compte comme en stock", () => {
    expect(aDuStock(variete({ userStockNbGraines: 30 }))).toBe(true)
    expect(aDuStock(variete({ userStockNbGraines: 0, userStockGraines: 0 }))).toBe(false)
  })
  it("la variété comptée en graines passe devant les variétés sans stock", () => {
    const tri = trierVarietesParStock([
      variete({ id: "vide" }),
      variete({ id: "comptee", userStockNbGraines: 30 }),
    ])
    expect(tri.map((v) => v.id)).toEqual(["comptee", "vide"])
  })
})

describe("vérification du stock au récapitulatif, sans poids", () => {
  const base = { grainesParPlant: 2, besoinDirectG: null, quantitePlants: 50 }

  it("compare le besoin en graines au nombre de graines, sans graines/g", () => {
    expect(verifierStock({ ...base, variete: variete({ userStockNbGraines: 120 }) })).toEqual({
      suffisant: true, stockActuel: 120, besoin: 100, unite: "graines",
    })
    expect(verifierStock({ ...base, variete: variete({ userStockNbGraines: 99, userStockPlants: 500 }) })).toEqual({
      suffisant: false, stockActuel: 99, besoin: 100, unite: "graines",
    })
  })
  it("sans graines par plant : une graine par plant", () => {
    expect(verifierStock({ ...base, grainesParPlant: 0, variete: variete({ userStockNbGraines: 60 }) })).toEqual({
      suffisant: true, stockActuel: 60, besoin: 50, unite: "graines",
    })
  })
  it("sans graines par plant, des plants en stock restent comparés en plants", () => {
    expect(
      verifierStock({ ...base, grainesParPlant: 0, variete: variete({ userStockNbGraines: 60, userStockPlants: 80 }) }),
    ).toEqual({ suffisant: true, stockActuel: 80, besoin: 50, unite: "plants" })
  })
  it("semis direct dosé en grammes : nombre de graines converti avec les graines/g", () => {
    expect(
      verifierStock({ ...base, besoinDirectG: 2, variete: variete({ userStockNbGraines: 900, nbGrainesG: 300 }) }),
    ).toEqual({ suffisant: true, stockActuel: 3, besoin: 2, unite: "g", nbGrainesEstime: 900 })
  })
  it("semis direct dosé en grammes sans graines/g : non vérifiable", () => {
    expect(verifierStock({ ...base, besoinDirectG: 2, especeNom: "Plante inconnue", variete: variete({ userStockNbGraines: 900 }) })).toEqual({
      suffisant: false, stockActuel: 900, besoin: 2, unite: "poids-non-converti",
    })
  })
  it("sans graines/g sur la variété : repli sur la valeur de l'espèce", () => {
    expect(
      verifierStock({ ...base, besoinDirectG: 2, especeNom: "Radis", variete: variete({ userStockNbGraines: 900 }) }),
    ).toEqual({ suffisant: true, stockActuel: 9, besoin: 2, unite: "g", nbGrainesEstime: 900 })
  })
  it("un poids saisi reste prioritaire sur le nombre de graines", () => {
    expect(
      verifierStock({ ...base, variete: variete({ userStockGraines: 1, userStockNbGraines: 5, nbGrainesG: 200 }) }),
    ).toEqual({ suffisant: true, stockActuel: 1, besoin: 0.5, unite: "g" })
  })
})
