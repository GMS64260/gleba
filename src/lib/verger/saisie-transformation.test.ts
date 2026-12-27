import { describe, expect, it } from "vitest"
import { lignesTransformation, refusFruitsPerimes } from "./saisie-transformation"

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

// Fiche du 2026-12-27 : la vente refusait un lot périmé, la transformation le remettait en vente sous un autre nom.
describe("péremption des fruits à la date de transformation", () => {
  const lot = { nom: "LOT-1", date: "2026-10-01T00:00:00.000Z", datePeremption: "2026-10-20T00:00:00.000Z" }
  it("accepte jusqu'au jour limite inclus, même saisi plus tard, et refuse dès le lendemain", () => {
    expect(refusFruitsPerimes(lot, "2026-10-19")).toBeNull()
    expect(refusFruitsPerimes(lot, "2026-10-20")).toBeNull()
    expect(refusFruitsPerimes(lot, "2026-10-21")).toMatch(/LOT-1.*20\/10\/2026.*21\/10\/2026/)
  })
  it("ne dit rien sans date de péremption, sans lot ou pendant la saisie de la date", () => {
    expect(refusFruitsPerimes({ ...lot, datePeremption: null }, "2026-12-01")).toBeNull()
    expect(refusFruitsPerimes(undefined, "2026-12-01")).toBeNull()
    expect(refusFruitsPerimes(lot, "")).toBeNull()
  })
})
