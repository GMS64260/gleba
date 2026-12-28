/** Où un traitement a eu lieu : le lieu inscrit le jour même, pas celui de la fiche d'aujourd'hui. */
import { describe, expect, it } from "vitest"
import { parcelleDeLaLocalisation, parcelleDuTraitement, traitementSurEspece, traitementSurParcelle } from "./filtres-registre"

const parcelles = [{ id: "nord", nom: "Verger nord" }, { id: "sud", nom: "Verger sud" }, { id: "sud-bis", nom: "verger  SUD" }]
const fige = (localisation: string, plus = {}) => ({ localisation, contexteFige: true, ...plus })

describe("parcelle d'un traitement", () => {
  it("lit le nom écrit dans la localisation figée", () => {
    expect(parcelleDeLaLocalisation("Planche A1 · Parcelle Verger nord · 1 rue fictive")).toBe("Verger nord")
    expect(parcelleDeLaLocalisation("Planche A1")).toBeNull()
    expect(parcelleDeLaLocalisation(null)).toBeNull()
  })

  it("lot déplacé depuis : le traitement reste à la parcelle du jour", () => {
    const ligne = fige("Parcelle Verger nord", { parcelleActuelleId: "sud" })
    expect(traitementSurParcelle(ligne, "nord", parcelles)).toBe(true)
    expect(traitementSurParcelle(ligne, "sud", parcelles)).toBe(false)
    expect(parcelleDuTraitement(ligne, parcelles)).toBe("nord")
  })

  it("la parcelle choisie sur le traitement prime sur tout le reste", () => {
    expect(parcelleDuTraitement(fige("Parcelle Verger nord", { parcelleId: "sud" }), parcelles)).toBe("sud")
  })

  it("contexte non figé ou parcelle renommée : la fiche d'aujourd'hui départage", () => {
    expect(parcelleDuTraitement({ localisation: "Parcelle Verger nord", contexteFige: false, parcelleActuelleId: "sud" }, parcelles)).toBe("sud")
    expect(parcelleDuTraitement(fige("Parcelle Ancien nom", { parcelleActuelleId: "nord" }), parcelles)).toBe("nord")
  })

  it("deux parcelles du même nom : la ligne sort dans les deux exports, mais ne se cumule nulle part au hasard", () => {
    const ligne = fige("Parcelle Verger sud")
    expect(["nord", "sud", "sud-bis"].map((id) => traitementSurParcelle(ligne, id, parcelles))).toEqual([false, true, true])
    expect(parcelleDuTraitement(ligne, parcelles)).toBeNull()
    // La fiche actuelle est l'une des deux : elle départage.
    expect(parcelleDuTraitement({ ...ligne, parcelleActuelleId: "sud-bis" }, parcelles)).toBe("sud-bis")
  })

  it("rien ne dit où : aucune parcelle, sans erreur", () => {
    expect(parcelleDuTraitement({}, parcelles)).toBeNull()
    expect(traitementSurParcelle({}, "nord", parcelles)).toBe(false)
  })
})

describe("espèce d'un traitement", () => {
  it("la culture figée prime quand la fiche a changé d'espèce ; « Pomme » n'est pas « Pommier »", () => {
    expect(traitementSurEspece({ espece: "Poirier", cultureFigee: "Pommier Golden — haie" }, "pommier")).toBe(true)
    expect(traitementSurEspece({ espece: "Poirier", cultureFigee: "Pommier Golden — haie" }, "Poirier")).toBe(false)
    expect(traitementSurEspece({ espece: "Pommier", cultureFigee: "Pommier Golden" }, "Pomme")).toBe(false)
    expect(traitementSurEspece({ espece: "Pêcher" }, "pecher")).toBe(true)
    expect(traitementSurEspece({ espece: null }, "")).toBe(true)
  })
})
