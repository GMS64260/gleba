import { describe, expect, it } from "vitest"
import type { ElevageDeLaCarte, LotDeLaCarte } from "@/lib/elevage/batiments"
import { direEffectif, direNonPlaces, direPlacement, lienCarteElevage, lotsAPlacer, parcellesACadrer, parcellesHabiteesDAbord, sommets } from "./vue-elevage"

const carre = (x: number) => [[[x, 45], [x + 1, 45], [x + 1, 46], [x, 45]]]
const parcelle = (id: string, plus: object = {}) => ({ id, geometry: JSON.stringify({ type: "Polygon", coordinates: carre(1) }), usage: null as string | null, couches: [] as string[], betail: null as { totalTetes: number; ruches?: number } | null, ...plus })
const ids = (ps: { id: string }[]) => ps.map((p) => p.id)

describe("cadrage de la carte de l'éleveur", () => {
  it("vise les bêtes, ruchers compris ; à défaut les pâtures ; à défaut toute la ferme", () => {
    const potager = parcelle("potager", { usage: "jardin" }), pre = parcelle("pre", { usage: "culture, prairie" }), parc = parcelle("parc", { couches: ["PATURAGE"] })
    const troupeau = parcelle("troupeau", { betail: { totalTetes: 71 } }), rucher = parcelle("rucher", { betail: { totalTetes: 0, ruches: 12 } })
    const vide = parcelle("vide", { betail: { totalTetes: 0, ruches: 0 } })
    expect(ids(parcellesACadrer([potager, pre, troupeau, vide, rucher]))).toEqual(["troupeau", "rucher"])
    expect(ids(parcellesACadrer([potager, pre, parc, vide]))).toEqual(["pre", "parc"])
    expect(ids(parcellesACadrer([potager, vide]))).toEqual(["potager", "vide"])
    expect(ids(parcellesHabiteesDAbord([potager, troupeau, pre, rucher]))).toEqual(["troupeau", "rucher", "potager", "pre"])
  })

  it("prend tous les morceaux d'une parcelle, en latitude puis longitude, et ignore un tracé illisible", () => {
    expect(sommets(JSON.stringify({ type: "MultiPolygon", coordinates: [carre(1), carre(5)] }))).toEqual([[45, 1], [45, 2], [46, 2], [45, 1], [45, 5], [45, 6], [46, 6], [45, 5]])
    expect(sommets("{}")).toEqual([])
    expect(sommets("illisible")).toEqual([])
  })
})

describe("résumé", () => {
  const lot = (plus: Partial<LotDeLaCarte>): LotDeLaCarte => ({ id: 1, nom: "Lot", espece: "Chèvre", famille: "chevre", tetes: 5, presentes: 5, soins: [], attentes: [], parcelleGeoId: null, batimentId: null, rucher: false, ...plus })
  const elevage = (lots: LotDeLaCarte[], animaux = 0): ElevageDeLaCarte => ({ lots, betes: [], batiments: [], animauxSansParcelle: Array.from({ length: animaux }, (_, i) => ({ id: i + 1, nom: `Bête ${i + 1}`, espece: "Chèvre" })) })

  it("compte les têtes et les ruches à part", () => {
    expect(direPlacement([parcelle("a", { betail: { totalTetes: 71 } }), parcelle("b", { betail: { totalTetes: 6, ruches: 12 } }), parcelle("c")])).toBe("77 têtes et 12 ruches sur 2 parcelles")
    expect(direPlacement([parcelle("a", { betail: { totalTetes: 1 } })])).toBe("1 tête sur 1 parcelle")
    expect(direPlacement([parcelle("a")])).toBeNull()
    expect([direEffectif(1, false), direEffectif(1, true), direEffectif(0, true)]).toEqual(["1 tête", "1 ruche", "0 ruche"])
  })

  it("dit ce que la carte ne montre pas, sans compter un lot vide ni un lot placé", () => {
    expect(direNonPlaces(elevage([lot({}), lot({ presentes: 0 }), lot({ parcelleGeoId: "a" })], 16))).toBe("1 lot et 16 animaux isolés")
    expect(direNonPlaces(elevage([lot({}), lot({})]))).toBe("2 lots")
    expect(direNonPlaces(elevage([], 1))).toBe("1 animal")
    expect(direNonPlaces(elevage([lot({ parcelleGeoId: "a" })]))).toBe("")
  })

  it("propose d'abord les lots sans parcelle ; ceux d'ailleurs, seulement depuis la fiche d'une parcelle", () => {
    const tous = elevage([lot({ id: 1, parcelleGeoId: "b" }), lot({ id: 2 }), lot({ id: 3, parcelleGeoId: "a" }), lot({ id: 4, presentes: 0 }), lot({ id: 5, parcelleGeoId: "b", presentes: 0 })])
    expect(lotsAPlacer(tous, "a").map((l) => l.id)).toEqual([2, 1])
    expect(lotsAPlacer(tous, null).map((l) => l.id)).toEqual([2])
  })

  it("ouvre l'onglet, au besoin sur une parcelle", () => {
    expect([lienCarteElevage(), lienCarteElevage("p1")]).toEqual(["/elevage?tab=carte", "/elevage?tab=carte&parcelle=p1"])
  })
})
