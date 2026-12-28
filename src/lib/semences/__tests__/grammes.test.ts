import { describe, expect, it } from "vitest"
import { calculerBesoin } from "../calcul"
import { arrondirGrammes, formatGrammes } from "../grammes"

describe("grammes à peser", () => {
  it("une commande s'arrondit au-dessus, au milligramme sous 1 g (QA cmy7ph91g)", () => {
    expect([47 / 350, 0.02, 0.0004, 0.1, 0.999].map((v) => arrondirGrammes(v, "dessus"))).toEqual([0.135, 0.02, 0.001, 0.1, 0.999])
    expect([1.001, 9.12, 12.34, 250].map((v) => arrondirGrammes(v, "dessus"))).toEqual([1.01, 9.12, 12.4, 250])
  })
  it("un stock s'arrondit au plus près, sans retomber à zéro ; un reste de calcul ne compte pas", () => {
    expect([0.4344, 12.34, 0.0004, 0, -1].map((v) => arrondirGrammes(v, "proche"))).toEqual([0.434, 12.3, 0.001, 0, 0])
    expect(arrondirGrammes(0.1 + 0.2, "dessus")).toBe(0.3)
  })
  it("s'écrit à la française", () => {
    expect(formatGrammes(0.1343)).toBe("0,135 g")
    expect(formatGrammes(0)).toBe("0 g")
  })
})

describe("acheter le poids conseillé suffit", () => {
  const besoin = (plants: number, stock: number, parGramme: number, marge = 15) =>
    calculerBesoin({ mode: "plant_repique", surfaceM2: 0, nbPlants: plants, doseGParM2: null, grainesParGramme: parGramme, margeSecuritePct: marge, stockGrammes: stock, stockUnites: 0 })

  it("132 plants, 0,30 g en stock : 0,135 g pour 47 graines, puis plus rien à commander", () => {
    const avant = besoin(132, 0.3, 350)
    expect(avant).toMatchObject({ besoinGraines: 152, manqueGraines: 47, statut: "LOW" })
    expect(arrondirGrammes(avant.manqueGrammes, "dessus")).toBe(0.135)
    expect(besoin(132, 0.3 + 0.135, 350)).toMatchObject({ manqueGraines: 0, statut: "OK" })
  })

  it("quels que soient les plants, le stock et la finesse de la graine", () => {
    const restes: string[] = []
    for (const parGramme of [12, 45, 325, 350, 2500]) for (const plants of [1, 7, 47, 132, 999, 5000]) for (const part of [0, 0.13, 0.5, 0.97]) {
      const stock = Math.round((plants / parGramme) * part * 1000) / 1000
      const avant = besoin(plants, stock, parGramme)
      const apres = besoin(plants, stock + arrondirGrammes(avant.manqueGrammes, "dessus"), parGramme)
      if (apres.statut !== "OK" || apres.manqueGraines) restes.push(`${plants} plants, ${parGramme} graines/g, ${stock} g : reste ${apres.manqueGraines}`)
    }
    expect(restes).toEqual([])
  })
})
