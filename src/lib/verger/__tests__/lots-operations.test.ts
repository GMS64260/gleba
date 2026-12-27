import { describe, expect, it } from "vitest"

import { effectifLot, libelleParcelles, lotsParSaison, regrouperOperations, type OperationDeLot } from "../lots-operations"

const op = (id: number, plus: Partial<OperationDeLot> = {}): OperationDeLot => ({
  id, type: "taille", description: "Taille en vert — Pincement", datePrevue: "2026-06-10T00:00:00.000Z",
  fenetreDebut: "2026-06-01T00:00:00.000Z", dateLimite: "2026-07-31T00:00:00.000Z", arbre: { id, nom: `Pommier ${id}` }, ...plus,
})
const controle = (id: number, jour: string) =>
  op(id, { type: "greffe", description: "Contrôle de reprise", datePrevue: `${jour}T00:00:00.000Z`, fenetreDebut: null, dateLimite: null, arbre: { id: 1, nom: "Pommier 1" } })

describe("regrouperOperations", () => {
  it("un même geste dans la même fenêtre forme un lot, sur des arbres distincts", () => {
    const [lot, ...reste] = regrouperOperations([op(1), op(2, { datePrevue: "2026-06-20T00:00:00.000Z" }), op(3)])
    expect(reste).toEqual([])
    expect(lot).toMatchObject({ libelle: "Taille en vert", nbArbres: 3, fenetre: "juin-juillet 2026", saison: 2026 })
    expect(effectifLot(lot)).toBe("3 arbres")
  })

  it("deux contrôles à J+7 et J+28 sur un pommier restent deux travaux d'un arbre", () => {
    const lots = regrouperOperations([controle(2, "2026-05-28"), controle(1, "2026-05-07")])
    expect(lots.map((l) => l.operations.map((o) => o.id))).toEqual([[1], [2]])
    expect(lots.map(effectifLot)).toEqual(["1 arbre", "1 arbre"])
  })

  it("un arbre présent deux fois à la même date se dit", () => {
    const [lot] = regrouperOperations([controle(1, "2026-05-07"), controle(2, "2026-05-07")])
    expect(effectifLot(lot)).toBe("2 interventions sur 1 arbre")
  })

  it("la même fenêtre d'une autre année est un autre lot, d'une autre saison", () => {
    const an2025 = { datePrevue: "2025-06-10T00:00:00.000Z", fenetreDebut: "2025-06-01T00:00:00.000Z", dateLimite: "2025-07-31T00:00:00.000Z" }
    const saisons = lotsParSaison(regrouperOperations([op(1, an2025), op(2), op(3)]))
    expect(saisons.map(({ saison, ids }) => [saison, ids])).toEqual([[2026, [2, 3]], [2025, [1]]])
  })

  it("nomme les parcelles, deux au plus", () => {
    const sur = (id: number, nom: string) => op(id, { arbre: { id, nom: `P${id}`, parcelleGeo: { nom } } })
    expect(regrouperOperations([sur(1, "Sud"), sur(2, "Nord"), sur(3, "Sud")])[0].parcelles).toEqual(["Nord", "Sud"])
    expect(libelleParcelles(["A", "B", "C", "D"])).toBe("A, B et 2 autres")
  })
})
