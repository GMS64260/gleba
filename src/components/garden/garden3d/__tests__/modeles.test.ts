import { describe, expect, it } from "vitest"
import { indexer, modeleArbre, modeleCulture, periodeVariete3D, varietes3D } from "../modeles"
import { saisonArbre } from "../saisons"
import type { Arbre3D, Culture3D } from "../types"

const fichier = (i: number) => i.toString(16).padStart(24, "0") + ".glb"
const url = (i: number) => "/dl/plan-3d/modeles/" + fichier(i)
const stade = (i: number, taille = 1): [string, number, number] => [fichier(i), taille, 1]
const tomate = { espece: "Tomate", groupe: "legume", base: null, variete: null }
const pommier = { espece: "Pommier", groupe: "arbre_fruitier", base: null, variete: null }
const catalogue = indexer({
  E1: { ...tomate, stades: {
    levee: stade(1), jeune: stade(2), vegetatif: stade(3), floraison: stade(4), "fruit-vert": stade(5), adulte: stade(6),
  } },
  V1: { ...tomate, base: "E1", variete: "Cocktail", stades: { adulte: stade(7) } },
  V2: { ...tomate, base: "E2", variete: "Mauvaise association", stades: { adulte: stade(8) } },
  E2: { ...pommier, stades: {
    repos: stade(10, 3), jeunes_feuilles: stade(11, 3.5), maturite: stade(12, 4), formation: stade(13, 4),
  } },
  V3: { ...pommier, base: "E2", variete: "Gala", recolte: [35, 4], stades: { maturite: stade(14, 4) } },
  F1: { ...pommier, espece: "Pin maritime", groupe: "foret", stades: { repos: stade(15), maturite: stade(16) } },
  B1: { ...pommier, espece: "Pin maritime", groupe: "bocage", stades: { repos: stade(17), maturite: stade(18) } },
})
const culture: Culture3D = {
  id: 1, varieteId: "Cocktail", croissance: 1, itp: null, nbRangs: null, espacement: null,
  espece: { id: "Tomate", nom: "Plant", couleur: null, etalement: null, famille: null },
}
const arbre: Arbre3D = {
  id: 1, type: "fruitier", nom: "Arbre", especeId: "Pommier", variete: "Gala",
  posX: 0, posY: 0, envergure: 4, couleur: null,
}

describe("catalogue de modèles 3D", () => {
  it("affiche les stades de l’espèce puis le fruit propre à la variété", () => {
    expect(modeleCulture(catalogue, culture, 0)).toBeUndefined()
    expect([0.06, 0.2, 0.3, 0.5, 0.7, 1].map(t => modeleCulture(catalogue, culture, t)))
      .toEqual([1, 2, 3, 4, 5, 7].map(url))
  })

  it("distingue le plant adulte du stade de récolte fourni par le cultivar", () => {
    const ail = { ...tomate, espece: "Ail" }
    const catalogueAil = indexer({
      E: { ...ail, stades: { adulte: stade(20), maturite: stade(21) } },
      V: { ...ail, base: "E", variete: "Clédor", stades: { maturite: stade(22) } },
    })
    const plant = { ...culture, espece: { ...culture.espece, id: "Ail" }, varieteId: "Clédor" }
    expect(modeleCulture(catalogueAil, plant, 0.88)).toBe(url(20))
    expect(modeleCulture(catalogueAil, plant, 1)).toBe(url(22))
    expect(modeleCulture(catalogueAil, { ...plant, varieteId: null }, 1)).toBe(url(21))
  })

  it("isole les variétés par espèce et garde un jardin sans catalogue", () => {
    expect(varietes3D(catalogue, "Tomate")).toEqual(["Cocktail"])
    expect(modeleCulture(catalogue, { ...culture, varieteId: "Gala" })).toBe(url(6))
    expect(modeleCulture(undefined, culture)).toBeUndefined()
    expect(modeleArbre(undefined, arbre, 5, "Pommier")).toBeUndefined()
  })

  it("refuse les chemins libres, les URL distantes et les échelles invalides", () => {
    const invalide = indexer({ E: { ...tomate, stades: {
      jeune: ["../essai.glb", 1, 1], vegetatif: ["https://example.org/" + fichier(3), 1, 1], adulte: stade(7, 0),
    } } })
    for (const t of [0.2, 0.3, 1]) expect(modeleCulture(invalide, culture, t)).toBeUndefined()
  })

  it("garde une échelle commune au tronc d’hiver et aux branches en fruits", () => {
    expect(modeleArbre(catalogue, arbre, 0, "Pommier")).toEqual({ url: url(10), diametre: 3, diametreAdulte: 4 })
    expect(modeleArbre(catalogue, arbre, 5, "Pommier")?.url).toBe(url(14))
    expect(modeleArbre(catalogue, arbre, 5, "")?.url).toBe(url(11))
    expect(modeleArbre(catalogue, { ...arbre, productif: false }, 4, "Pommier")?.url).toBe(url(11))
  })

  it("distingue bocage et forêt même avec une essence en texte libre", () => {
    const pin = { ...arbre, especeId: null, espece: " pin maritime " }
    expect(modeleArbre(catalogue, { ...pin, type: "forestier" }, 0, "")?.url).toBe(url(15))
    expect(modeleArbre(catalogue, { ...pin, type: "haie" }, 0, "")?.url).toBe(url(17))
  })

  it("suit la variété du verger et les récoltes à cheval sur le Nouvel An", () => {
    const periodeRecolteVariete = periodeVariete3D(catalogue, "Pommier", "Gala")
    expect(periodeVariete3D(catalogue, "Tomate", "Gala")).toBeUndefined()
    expect(saisonArbre(35, { ...arbre, periodeRecolteVariete }).saison).toBe(5)
    expect(saisonArbre(39, { ...arbre, periodeRecolteVariete }).espece).toBe("")
    const oranger = { ...arbre, especeId: "Oranger", periodeRecolteVariete: { semaineRecolte: 48, dureeRecolte: 8 } }
    expect([48, 52, 1, 3, 4].map(s => saisonArbre(s, oranger).saison)).toEqual([5, 5, 5, 5, 0])
  })
})
