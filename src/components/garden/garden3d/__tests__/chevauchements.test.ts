import { describe, expect, it } from "vitest"
import { etiquettesLisibles, type BoiteEtiquette } from "../chevauchements"
import { reculVueBasse } from "../cadrage"

const boite = (id: string, x: number, distance = 10, y = 0): BoiteEtiquette =>
  ({ id, x, y, largeur: 60, hauteur: 22, distance })

describe("étiquettes du plan 3D (FB-9IASDD)", () => {
  it("garde toutes les étiquettes qui ne se touchent pas", () => {
    expect([...etiquettesLisibles([boite("a", 0), boite("b", 70), boite("c", 0, 10, 30)], null)].sort()).toEqual(["a", "b", "c"])
  })

  it("montre la plus proche en cas de chevauchement", () => {
    expect([...etiquettesLisibles([boite("loin", 0, 20), boite("pres", 30, 5)], null)]).toEqual(["pres"])
  })

  it("garde toujours la planche sélectionnée, même plus lointaine", () => {
    const boites = [boite("a", 0, 1), boite("choisie", 30, 50), boite("b", 60, 2)]
    expect([...etiquettesLisibles(boites, "choisie", new Set(["a", "b"]))]).toEqual(["choisie"])
  })

  it("conserve l'étiquette déjà visible quand l'ordre des distances s'inverse", () => {
    expect([...etiquettesLisibles([boite("a", 0, 10.1), boite("b", 30, 10)], null, new Set(["a"]))]).toEqual(["a"])
  })
})

it("recule la caméra dans une vue basse seulement (FB-0RLSF0)", () => {
  expect(reculVueBasse(232, 116)).toBeCloseTo(1.54, 2)
  expect(reculVueBasse(670, 116)).toBe(1)
  expect(reculVueBasse(232, 0)).toBe(1)
})
