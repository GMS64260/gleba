import { describe, expect, it } from "vitest"

import { varieteAConfirmer, varietesAProposer } from "../variete-arbre"

const espece = (id: string, nom: string | null = null, userId: string | null = null) => ({ id, nom, userId, type: "arbre_fruitier" })
const especes = [espece("Pommier"), espece("Prunier"), espece("ckperso", "Prunier d'Ente", "moi")]
const referentiel = [
  { id: "Golden", especeId: "Pommier" }, { id: "Quetsche", especeId: "Prunier" }, { id: "ckv1", nom: "Mon ente", especeId: "ckperso" },
]
const arbres = [
  { variete: "Reinette du voisin", espece: "Pommier", especeId: "Pommier" },
  { variete: "Prune de mamie", espece: "prunier", especeId: null },
  { variete: "Conférence", espece: "Poirier", especeId: null },
  { variete: null, espece: "Prunier" },
]
const proposer = (e: string | null) => varietesAProposer({ espece: e, referentiel, arbres, especes, userId: "moi" }).sort()

describe("varietesAProposer", () => {
  it("un prunier ne propose ni pommes ni poires, quelle que soit la casse", () => {
    expect(proposer("Prunier")).toEqual(["Prune de mamie", "Quetsche"])
    expect(proposer(" prunier ")).toEqual(["Prune de mamie", "Quetsche"])
  })
  it("une espèce personnelle se retrouve par son nom, une espèce hors catalogue par son texte", () => {
    expect(proposer("Prunier d'Ente")).toEqual(["Mon ente"])
    expect(proposer("poirier")).toEqual(["Conférence"])
  })
  it("sans espèce, tout est proposé", () => expect(proposer("")).toHaveLength(6))
})

describe("varieteAConfirmer", () => {
  const demander = (variete: string, choisiePour: string, e: string) =>
    varieteAConfirmer({ variete, choisiePour, espece: e, proposees: proposer(e), especes, userId: "moi" })
  it.each([
    ["Golden", "Pommier", "Prunier", true],
    ["Golden", "Pommier", "pommier", false],
    ["quetsche", "Pommier", "Prunier", false],
    ["Golden", "", "Prunier", false],
    ["Golden", "Pommier", "", false],
    ["", "Pommier", "Prunier", false],
  ])("« %s » choisie pour « %s », espèce « %s » : %s", (v, pour, e, attendu) => expect(demander(v, pour, e)).toBe(attendu))
})
