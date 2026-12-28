import { describe, expect, it } from "vitest"
import { manqueSemis, type EntreeManqueSemis } from "../manque-semis"

// Laitue fictive : 100 plants à repiquer, 1 graine par godet, marge 15 % (115 graines).
const repique = (variete: EntreeManqueSemis["variete"], plus: Partial<EntreeManqueSemis> = {}) => manqueSemis({
  espece: { nom: "Laitue", modeSemis: "plant_repique", uniteDose: "graines_plant", doseSemis: 1, margeSecuritePct: 15, tauxGermination: 80 },
  variete, surfaceM2: 10, nbPlants: 100, semisPrevu: true, plantationPrevue: true, ...plus,
})
// Radis : 10 m² à 2 g/m² (20 g, 23 g avec la marge).
const direct = (variete: EntreeManqueSemis["variete"], nom = "Radis") => manqueSemis({
  espece: { nom, modeSemis: "graine_directe", uniteDose: "g_m2", doseSemis: 2, margeSecuritePct: 15 },
  variete, surfaceM2: 10, nbPlants: 0, semisPrevu: true, plantationPrevue: false,
})

describe("graines manquantes à la saisie d'un semis", () => {
  it("rouge sous le besoin brut", () => {
    expect(repique({ userStockNbGraines: 80 })).toMatchObject({
      niveau: "rouge", unite: "graines", manque: 20, besoinBrut: 100, besoin: 115, stock: { graines: 80 }, estime: false,
    })
  })
  it("ambre quand seul le besoin brut est couvert", () => {
    expect(repique({ userStockNbGraines: 100 })).toMatchObject({ niveau: "ambre", manque: 15, margePct: 15, tauxGermination: 80 })
  })
  it("rien à dire quand la marge est couverte", () => {
    expect(repique({ userStockNbGraines: 115 })).toEqual({ niveau: "couvert" })
  })
  it("sans marge sur l'espèce, pas de niveau ambre", () => {
    expect(repique({ userStockNbGraines: 100 }, { espece: { nom: "Laitue", modeSemis: "plant_repique", margeSecuritePct: 0 } }))
      .toEqual({ niveau: "couvert" })
  })
  it("stock en poids : le manque en graines est une estimation", () => {
    expect(repique({ userStockGraines: 0.1, nbGrainesG: 800 })).toMatchObject({
      niveau: "rouge", manque: 20, estime: true, stock: { grammes: 0.1 },
    })
  })
  it("stock en poids sans graines par gramme : non vérifiable", () => {
    expect(repique({ userStockGraines: 2 }, {
      espece: { nom: "Plante inconnue", modeSemis: "plant_repique", uniteDose: "graines_plant", doseSemis: 1 },
    })).toEqual({ niveau: "non_verifiable", stock: { grammes: 2 } })
  })
  it("semis direct : en grammes, dans l'unité du besoin", () => {
    expect(direct({ userStockGraines: 12 })).toMatchObject({ niveau: "rouge", unite: "g", manque: 8, besoinBrut: 20, besoin: 23 })
    expect(direct({ userStockGraines: 21 })).toMatchObject({ niveau: "ambre", manque: 2 })
  })
  it("semis direct, stock compté : poids estimé, ou non vérifiable sans graines par gramme", () => {
    expect(direct({ userStockNbGraines: 1000 })).toMatchObject({ niveau: "rouge", manque: 10, estime: true, stock: { grammes: 10, graines: 1000 } })
    expect(direct({ userStockNbGraines: 1000 }, "Plante inconnue")).toEqual({ niveau: "non_verifiable", stock: { graines: 1000 } })
  })
  it("semis direct : rend les graines par gramme retenues, variété puis espèce", () => {
    expect(direct({ userStockGraines: 12 })).toMatchObject({ grainesParGramme: 100 })
    expect(direct({ userStockGraines: 12, nbGrainesG: 90 })).toMatchObject({ grainesParGramme: 90 })
    expect(direct({ userStockGraines: 12 }, "Plante inconnue")).toMatchObject({ grainesParGramme: null })
    expect(repique({ userStockNbGraines: 80 })).toMatchObject({ grainesParGramme: null })
  })
  it("plant à repiquer sans graines par gramme : le stock montré est celui comparé, les graines comptées", () => {
    expect(repique({ userStockGraines: 2, userStockNbGraines: 80 }, {
      espece: { nom: "Plante inconnue", modeSemis: "plant_repique", uniteDose: "graines_plant", doseSemis: 1 },
    })).toMatchObject({ niveau: "rouge", manque: 20, stock: { graines: 80 } })
  })
  it("ne s'applique pas : bulbes, plants achetés, plants prêts sans graines, plants inconnus", () => {
    expect(manqueSemis({ espece: { modeSemis: "bulbe_caieu" }, variete: {}, surfaceM2: 10, nbPlants: 100, semisPrevu: false, plantationPrevue: true })).toBeNull()
    expect(repique({ userStockNbGraines: 0 }, { semisPrevu: false })).toBeNull()
    expect(repique({ userStockPlants: 100 })).toBeNull()
    expect(repique({ userStockNbGraines: 80 }, { nbPlants: null })).toBeNull()
  })
})
