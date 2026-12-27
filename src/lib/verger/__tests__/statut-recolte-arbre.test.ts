import { describe, it, expect } from "vitest"
import { estSortieDeCloture, etatLotRecolteArbre, labelStatutRecolteArbre } from "../statut-recolte-arbre"

describe("labelStatutRecolteArbre (ticket cmv292iae)", () => {
  it("rend « En stock » et non le code en_stock", () => {
    expect(labelStatutRecolteArbre("en_stock")).toBe("En stock")
  })

  it("couvre les quatre statuts du schéma", () => {
    expect(labelStatutRecolteArbre("vendu")).toBe("Vendu")
    expect(labelStatutRecolteArbre("consomme")).toBe("Usage interne")
    expect(labelStatutRecolteArbre("perte")).toBe("Perte")
  })

  it("un statut absent vaut le défaut du schéma", () => {
    expect(labelStatutRecolteArbre(null)).toBe("En stock")
    expect(labelStatutRecolteArbre("")).toBe("En stock")
  })

  it("un code inconnu n'affiche jamais de tiret bas", () => {
    expect(labelStatutRecolteArbre("en_transformation")).toBe("en transformation")
  })
})

it.each([["caisse_don", "Don en clôture de marché"], ["caisse_perte", "Perte en clôture de marché"], ["caisse_personnel", "Usage personnel en clôture de marché"], ["caisse_transformation", "Transformation en clôture de marché"]])(
  "%s se lit en français (fiche du 2026-12-27)", (nature, libelle) => {
    expect(labelStatutRecolteArbre(nature)).toBe(libelle)
    expect(estSortieDeCloture(nature)).toBe(true)
    expect(estSortieDeCloture(nature.replace("caisse_", ""))).toBe(false)
  })

describe("etatLotRecolteArbre (FB-3VOHGC)", () => {
  const maintenant = new Date("2026-12-24T10:00:00Z")
  const etat = (lot: object) => etatLotRecolteArbre({ date: "2026-10-01T00:00:00Z", quantite: 12, statut: "en_stock", ...lot }, maintenant)

  it("un lot entièrement sorti porte sa sortie, plus « En stock »", () => {
    expect(etat({ quantite: 1.25, stockDisponibleCommercial: 0, mouvementsCommerciaux: [{ nature: "perte", quantite: 1.25 }] })).toMatchObject({ libelle: "Perte", reste: 0 })
    expect(etat({ quantite: 0.75, stockDisponibleCommercial: 0, mouvementsCommerciaux: [{ nature: "consomme", quantite: 0.75 }] })).toMatchObject({ libelle: "Usage interne", reste: 0 })
    expect(etat({ stockDisponibleCommercial: 0, mouvementsCommerciaux: [{ nature: "perte", quantite: 2 }], ventesCommerciales: [{ quantiteNette: 10 }] })).toEqual({ libelle: "Épuisé", reste: 0, sorties: ["Perte : 2 kg", "Vendu / livré : 10 kg"] })
  })

  it("un lot entamé garde son reste et dit ce qui est sorti", () => {
    expect(etat({ stockDisponibleCommercial: 8, mouvementsCommerciaux: [{ nature: "transforme", quantite: 4 }] })).toEqual({ libelle: "En stock", reste: 8, sorties: ["Transformé : 4 kg"] })
    expect(etat({})).toEqual({ libelle: "En stock", reste: 12, sorties: [] })
  })

  it("un lot vendu ne reste pas en stock, un lot futur est signalé (FB-EFZIYD)", () => {
    expect(etat({ statut: "vendu" })).toMatchObject({ libelle: "Vendu", reste: 0 })
    expect(etat({ date: "2027-10-11T00:00:00Z" })).toMatchObject({ libelle: "Date à venir" })
  })
})
