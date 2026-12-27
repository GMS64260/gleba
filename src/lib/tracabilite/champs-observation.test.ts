import { describe, expect, it } from "vitest"
import { champsSansObjet, traitementRetire } from "./champs-observation"
import { lienPlanificationTraitement } from "@/lib/verger/planifier-traitement"

const saisie = {
  arbreId: "7", date: "2027-01-04", diagnostic: "Carpocapse", symptome: "", methodeTraitement: "biocontrole", traitement: "Pulvérisation", notes: "",
  produit: "Granulose", numAMM: "2210548", doseAppliquee: "0,1", uniteDose: "L/ha", dar: "3", surfaceTraiteeHa: "0,5",
}
const prefill = (lien: string) => Object.fromEntries(new URLSearchParams(new URL(lien, "http://x").searchParams.get("prefill")!))

describe("champs sans objet d'une observation", () => {
  it("rien n'est retiré à une maladie chimique, ni à une saisie ancienne sans méthode", () => {
    expect(champsSansObjet({ type: "maladie", methodeTraitement: "chimique_conventionnel" })).toEqual([])
    expect(champsSansObjet({ type: "maladie", methodeTraitement: null })).toEqual([])
  })
  it("un purin garde produit, dose et délai mais pas d'AMM", () => {
    const vides = champsSansObjet({ type: "ravageur", methodeTraitement: "biologique_purin" })
    expect(vides).toContain("numAMM")
    for (const garde of ["produit", "doseAppliquee", "dar"]) expect(vides).not.toContain(garde)
  })
  it("nomme ce qu'une correction retire", () => {
    const avant = { produit: "Produit X", numAMM: "2210548", doseAppliquee: 0.5, uniteDose: "L/ha", dar: 0, surfaceTraiteeHa: null }
    expect(traitementRetire(avant, { type: "carence" })).toBe("Produit X, AMM 2210548, dose de 0,5 L/ha, délai avant récolte de 0 j")
    expect(traitementRetire(avant, { type: "maladie", methodeTraitement: "chimique_cuivre" })).toBeNull()
  })
})

describe("traitement daté de l'avenir : planifié avec sa saisie", () => {
  it("reprend produit, dose, surface en m² et délai", () => {
    expect(prefill(lienPlanificationTraitement(saisie))).toEqual({
      type: "traitement_phyto", planifie: "1", date: "2027-01-04", arbreId: "7", cible: "Carpocapse", description: "Pulvérisation",
      produit: "Granulose", dose: "0,1", unite: "L/ha", dar: "3", amm: "2210548", nature: "amm", surface: "5000",
    })
  })
  it("une action mécanique part sans les champs produit restés dans le formulaire", () => {
    const champs = prefill(lienPlanificationTraitement({ ...saisie, methodeTraitement: "mecanique_manuel" }))
    expect(champs).toMatchObject({ type: "autre", description: "Pulvérisation" })
    expect(champs).not.toHaveProperty("produit")
  })
})
