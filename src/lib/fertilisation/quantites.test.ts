import { describe, expect, it } from "vitest"
import { elementsKg, gParM2, masseKg, uniteConnue } from "./quantites"

describe("unité d'un intrant", () => {
  it("reconnaît les unités du formulaire, quelle que soit la casse", () => {
    expect(uniteConnue("kg")).toBe("kg")
    expect(uniteConnue("g")).toBe("g")
    expect(uniteConnue("T")).toBe("t")
    expect(uniteConnue("L")).toBe("l")
    expect(uniteConnue("m3")).toBe("m3")
  })

  it("reconnaît ce que dicte l'assistant ou ce qu'écrit un import", () => {
    expect(uniteConnue(" Litres ")).toBe("l")
    expect(uniteConnue("tonnes")).toBe("t")
    expect(uniteConnue("m³")).toBe("m3")
    expect(uniteConnue("Kg.")).toBe("kg")
  })

  it("ne devine pas une unité sans équivalent en kilos", () => {
    expect(uniteConnue("unites")).toBeNull()
    expect(uniteConnue("brouettes")).toBeNull()
    expect(uniteConnue(null)).toBeNull()
    expect(uniteConnue("")).toBeNull()
  })
})

describe("poids d'un apport", () => {
  it("convertit les masses", () => {
    expect(masseKg({ quantite: 50, unite: "kg" })).toEqual({ kg: 50, raison: null })
    expect(masseKg({ quantite: 500, unite: "g" })).toEqual({ kg: 0.5, raison: null })
    expect(masseKg({ quantite: 2, unite: "T" })).toEqual({ kg: 2000, raison: null })
  })

  it("convertit un volume quand la densité du produit est connue", () => {
    expect(masseKg({ quantite: 10, unite: "L", densite: 1.1 })).toEqual({ kg: 11, raison: null })
    expect(masseKg({ quantite: 0.5, unite: "m3", densite: 0.6 })).toEqual({ kg: 300, raison: null })
  })

  it("refuse de supposer une densité", () => {
    expect(masseKg({ quantite: 10, unite: "L" })).toEqual({ kg: null, raison: "densite" })
    expect(masseKg({ quantite: 1, unite: "m3", densite: null })).toEqual({ kg: null, raison: "densite" })
    expect(masseKg({ quantite: 1, unite: "m3", densite: 0 })).toEqual({ kg: null, raison: "densite" })
  })

  it("dit qu'une unité n'a pas d'équivalent en kilos", () => {
    expect(masseKg({ quantite: 3, unite: "unites", densite: 0.6 })).toEqual({ kg: null, raison: "unite" })
    expect(masseKg({ quantite: 3, unite: null })).toEqual({ kg: null, raison: "unite" })
  })

  it("dit qu'une quantité manque, plutôt que de compter zéro", () => {
    expect(masseKg({ quantite: null, unite: "kg" })).toEqual({ kg: null, raison: "sans_quantite" })
    expect(masseKg({ quantite: 0, unite: "kg" })).toEqual({ kg: null, raison: "sans_quantite" })
    expect(masseKg({ quantite: -4, unite: "kg" })).toEqual({ kg: null, raison: "sans_quantite" })
    expect(masseKg({ quantite: Number.NaN, unite: "kg" })).toEqual({ kg: null, raison: "sans_quantite" })
  })
})

describe("éléments apportés", () => {
  it("applique les teneurs en % du produit brut", () => {
    // 50 kg de fumier de mouton à 1,3-0,63-1,3.
    const elements = elementsKg(50, { n: 1.3, p: 0.63, k: 1.3 })
    expect(elements.n).toBeCloseTo(0.65, 10)
    expect(elements.p2o5).toBeCloseTo(0.315, 10)
    expect(elements.k2o).toBeCloseTo(0.65, 10)
  })

  it("n'arrondit pas : une petite dose ne tombe pas à zéro avant la somme", () => {
    expect(elementsKg(0.02, { n: 1.4, p: 0.95, k: 1.3 }).n).toBeCloseTo(0.00028, 12)
  })

  it("laisse inconnu le seul élément dont la teneur manque", () => {
    // Cendre de bois : pas d'azote renseigné, mais de la potasse.
    expect(elementsKg(10, { n: null, p: 2, k: 5.5 })).toEqual({ n: null, p2o5: 0.2, k2o: 0.55 })
  })

  it("garde un vrai zéro quand le produit ne contient pas l'élément", () => {
    expect(elementsKg(10, { n: 0, p: 2, k: 8 }).n).toBe(0)
  })

  it("ne compte rien sans poids ou sans fertilisant", () => {
    expect(elementsKg(null, { n: 1, p: 1, k: 1 })).toEqual({ n: null, p2o5: null, k2o: null })
    expect(elementsKg(10, null)).toEqual({ n: null, p2o5: null, k2o: null })
  })

  it("écarte une teneur négative", () => {
    expect(elementsKg(10, { n: -1, p: 1, k: 1 }).n).toBeNull()
  })
})

describe("dose au mètre carré", () => {
  it("ramène les kilos à la surface, en grammes", () => {
    // 0,65 kg d'azote sur une planche de 30 m² : 21,7 g/m², soit 217 kg/ha.
    expect(gParM2(0.65, 30)).toBeCloseTo(21.6667, 3)
  })

  it("ne s'invente pas sans surface", () => {
    expect(gParM2(0.65, null)).toBeNull()
    expect(gParM2(0.65, 0)).toBeNull()
    expect(gParM2(null, 30)).toBeNull()
  })
})
