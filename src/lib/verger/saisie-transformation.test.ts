import { describe, expect, it } from "vitest"
import { lignesTransformation } from "./saisie-transformation"

// Fiche du 2026-12-27 : 8 kg affichés, 5 kg partis, parce que la seconde ligne n'avait pas de lot.
describe("lignes de fruits à transformer", () => {
  it("bloque des kilos sans lot et ne les compte pas", () => {
    expect(lignesTransformation([{ fruitId: "4", quantite: "5" }, { fruitId: "", quantite: "3" }]))
      .toMatchObject({ kilos: 5, manque: { index: 1, champ: "fruitId" } })
  })
  it.each(["", "0", "-2", "abc", "Infinity"])("bloque un lot avec « %s » kilos", (quantite) => {
    expect(lignesTransformation([{ fruitId: "4", quantite }])).toMatchObject({ sources: [], kilos: 0, manque: { index: 0, champ: "quantite" } })
  })
  it("total et envoi partent des mêmes lignes, une ligne vierge ne gêne pas", () => {
    const r = lignesTransformation([{ fruitId: "4", quantite: "5" }, { fruitId: "", quantite: "" }, { fruitId: "9", quantite: "3,5" }])
    expect(r.manque).toBeNull()
    expect(r.sources).toEqual([{ fruitId: 4, quantite: 5 }, { fruitId: 9, quantite: 3.5 }])
    expect(r.kilos).toBe(8.5)
  })
})
