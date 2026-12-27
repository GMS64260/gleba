import { describe, expect, it } from "vitest"
import { COTE_GOUTTE, etiquettesLisibles, type BoiteEtiquette } from "../chevauchements"
import { reculVueBasse } from "../cadrage"

const boite = (id: string, x: number, distance = 10, y = 0): BoiteEtiquette =>
  ({ id, x, y, largeur: 60, hauteur: 22, distance })

describe("étiquettes du plan 3D (FB-9IASDD)", () => {
  it("garde toutes les étiquettes qui ne se touchent pas", () => {
    expect([...etiquettesLisibles([boite("a", 0), boite("b", 70), boite("c", 0, 10, 30)], null).keys()].sort()).toEqual(["a", "b", "c"])
  })

  it("montre la plus proche en cas de chevauchement", () => {
    expect([...etiquettesLisibles([boite("loin", 0, 20), boite("pres", 30, 5)], null).keys()]).toEqual(["pres"])
  })

  it("garde toujours la planche sélectionnée, même plus lointaine", () => {
    const boites = [boite("a", 0, 1), boite("choisie", 30, 50), boite("b", 60, 2)]
    expect([...etiquettesLisibles(boites, "choisie", new Set(["a", "b"])).keys()]).toEqual(["choisie"])
  })

  it("conserve l'étiquette déjà visible quand l'ordre des distances s'inverse", () => {
    expect([...etiquettesLisibles([boite("a", 0, 10.1), boite("b", 30, 10)], null, new Set(["a"])).keys()]).toEqual(["a"])
  })

  it("garde une goutte à chaque planche à arroser, et le volume seulement s'il ne cache personne", () => {
    const seche = (id: string, x: number): BoiteEtiquette => ({ ...boite(id, x, 10 + x), prioritaire: true, reductible: true })
    const serrees = ["a", "b", "c", "d"].map((id, i) => seche(id, i * (COTE_GOUTTE + 4)))
    expect([...etiquettesLisibles(serrees, null).values()]).toEqual(["goutte", "goutte", "goutte", "goutte"])
    expect(Object.fromEntries(etiquettesLisibles([...serrees, seche("loin", 200)], null))).toMatchObject({ a: "goutte", loin: "entiere" })
    // Une planche au besoin inconnu ne prend pas la place d'une planche à arroser.
    const inconnue: BoiteEtiquette = { ...boite("inconnue", 10, 1), reductible: true }
    expect(etiquettesLisibles([inconnue, ...serrees], null).has("inconnue")).toBe(false)
  })

  it("garde le nom quand le volume ne tient pas à côté, sans cacher la goutte voisine", () => {
    const nommee = (id: string, x: number): BoiteEtiquette =>
      ({ ...boite(id, x, 10 + x), largeur: 110, largeurNom: 60, prioritaire: true, reductible: true })
    expect([...etiquettesLisibles([nommee("a", 0), nommee("b", 50), nommee("c", 100)], null).values()]).toEqual(["nom", "goutte", "nom"])
    expect([...etiquettesLisibles([nommee("a", 0), nommee("b", 120)], null).values()]).toEqual(["entiere", "entiere"])
  })

  it("garde entière l'étiquette de la planche choisie au milieu des gouttes", () => {
    const boites = [0, 22, 44, 66, 88].map((x, i): BoiteEtiquette => ({ ...boite(`p${i}`, x), prioritaire: true, reductible: true }))
    expect(Object.fromEntries(etiquettesLisibles(boites, "p2"))).toEqual({ p2: "entiere", p0: "goutte", p4: "goutte" })
  })

  it("montre la planche à arroser avant les autres, jamais à la place de la sélection", () => {
    const boites = [boite("bien", 0, 1), { ...boite("arroser", 30, 50), prioritaire: true }]
    expect([...etiquettesLisibles(boites, null, new Set(["bien"])).keys()]).toEqual(["arroser"])
    expect([...etiquettesLisibles(boites, "bien").keys()]).toEqual(["bien"])
  })
})

it("recule la caméra dans une vue basse seulement (FB-0RLSF0)", () => {
  expect(reculVueBasse(232, 116)).toBeCloseTo(1.54, 2)
  expect(reculVueBasse(670, 116)).toBe(1)
  expect(reculVueBasse(232, 0)).toBe(1)
})
