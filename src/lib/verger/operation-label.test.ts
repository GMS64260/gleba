import { describe, expect, it } from "vitest"
import { libelleOperationArbre, nomOperationArbre } from "./operation-label"

describe("libelleOperationArbre", () => {
  it("humanise les codes persistants sans perdre les accents", () => {
    expect(libelleOperationArbre("recolte")).toBe("Récolte")
    expect(libelleOperationArbre("fertilisation")).toBe("Fertilisation")
  })

  it("préserve un libellé inconnu", () => {
    expect(libelleOperationArbre("Éclaircissage")).toBe("Éclaircissage")
  })
})

describe("nomOperationArbre (FB-SDKOQN, FB-3B1WNR)", () => {
  const op = { type: "taille", arbre: { id: 9, nom: "Pommier fictif" }, date: "2026-02-12T00:00:00.000Z", datePrevue: "2026-02-20T00:00:00.000Z" }

  it("dit le geste, l'arbre et la date affichée de l'opération", () => {
    expect(nomOperationArbre({ ...op, fait: true })).toBe("Taille, Pommier fictif, 12/02/2026")
    expect(nomOperationArbre({ ...op, fait: false })).toBe("Taille, Pommier fictif, 20/02/2026")
    expect(nomOperationArbre({ ...op, fait: false, date: null, datePrevue: null })).toBe("Taille, Pommier fictif")
  })
})
