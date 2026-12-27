import { describe, expect, it } from "vitest"

import { plusProches } from "./pertinence"

const noms = (saisie: string, lignes: string[], n = 8) => plusProches(lignes, saisie, (l) => l, n)

describe("plusProches", () => {
  it("texte exact, puis début, puis début de mot, puis milieu de mot", () => {
    expect(noms("pin", ["Épinard", "Aubépine", "Noix de pin", "Pin parasol", "Pin"])).toEqual([
      "Pin", "Pin parasol", "Noix de pin", "Épinard", "Aubépine",
    ])
  })

  it("coupe après le classement, pas avant", () => {
    expect(noms("rose", ["Framboise rosée", "Groseillier", "Rose"], 1)).toEqual(["Rose"])
  })

  it("ignore casse, accents, tirets et apostrophes, et garde l'ordre reçu à rang égal", () => {
    expect(noms("ETOILE", ["Mal-étoilé", "Fleur d'étoile", "Étoile"])).toEqual(["Étoile", "Mal-étoilé", "Fleur d'étoile"])
    expect(noms("chou fleur", ["Mon chou-fleur", "Chou-fleur"])).toEqual(["Chou-fleur", "Mon chou-fleur"])
  })
})
