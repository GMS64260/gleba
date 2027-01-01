import { describe, expect, it } from "vitest"
import { libelleOperationArbre, lireTypeOperation, nomOperationArbre, TYPES_OPERATION_ARBRE } from "./operation-label"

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

// Revue du 2026-12-31 (DAR) : « traitement » suivi d'un espace sortait du
// registre phytosanitaire et levait le refus de vente avant la fin du délai.
describe("lireTypeOperation", () => {
  it("ramène une saisie mal écrite au code enregistré", () => {
    expect(lireTypeOperation("traitement ")).toEqual({ type: "traitement" })
    expect(lireTypeOperation(" Traitement")).toEqual({ type: "traitement" })
    expect(lireTypeOperation("RÉCOLTE")).toEqual({ type: "recolte" })
  })

  it("refuse un type hors liste, sur le champ du type", () => {
    expect(lireTypeOperation("traitement bio")).toMatchObject({ champ: "type", refus: expect.stringContaining("Type d’opération inconnu") })
    expect(lireTypeOperation("")).toMatchObject({ champ: "type", refus: "Le type d'opération est requis" })
    expect(lireTypeOperation(undefined)).toMatchObject({ champ: "type" })
    expect(lireTypeOperation(42)).toMatchObject({ champ: "type" })
  })

  it("laisse en place un ancien type hors liste renvoyé tel quel, et répare celui qui n'était que mal écrit", () => {
    expect(lireTypeOperation("éclaircissage maison", "éclaircissage maison")).toEqual({ type: "éclaircissage maison" })
    expect(lireTypeOperation("traitement ", "traitement ")).toEqual({ type: "traitement" })
    expect(lireTypeOperation("autre chose", "éclaircissage maison")).toMatchObject({ champ: "type" })
  })

  it("accepte chaque type de la liste", () => {
    for (const type of TYPES_OPERATION_ARBRE) expect(lireTypeOperation(type)).toEqual({ type })
  })
})
