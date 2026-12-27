import { describe, expect, it } from "vitest"
import { champsRetires, champsSansObjet, sansChampsSansObjet, traitementRetire } from "./champs-observation"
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
  it("corriger la dose d'une ancienne carence ne lui retire rien", () => {
    const carence = { type: "carence", methodeTraitement: "chimique_conventionnel", produit: "Produit X" }
    expect(champsRetires(carence, { type: "carence", methodeTraitement: "chimique_conventionnel" })).toEqual([])
    expect(sansChampsSansObjet({ produit: "Produit X", doseAppliquee: "3" }, carence, carence)).toEqual({ produit: "Produit X", doseAppliquee: "3" })
    expect(traitementRetire(carence, carence)).toBeNull()
    // Sa seule méthode change : on ne juge que la méthode.
    expect(champsRetires(carence, { type: "carence", methodeTraitement: "biologique_purin" })).not.toContain("produit")
    expect(champsRetires(carence, { type: "carence", methodeTraitement: "mecanique_manuel" })).toContain("produit")
    // Vide et absent, c'est la même méthode.
    expect(champsRetires({ type: "maladie", methodeTraitement: null }, { type: "maladie", methodeTraitement: "" })).toEqual([])
  })
  it("nomme aussi la bouillie, le Certiphyto et la zone non traitée", () => {
    const avant = { type: "maladie", methodeTraitement: "chimique_conventionnel", volumeBouillieLHa: 300, volumeBouillieLTotal: 150, certiphytoNum: "FICTIF-1", zntDistanceM: 5, zntRespectee: true }
    expect(traitementRetire(avant, { type: "maladie", methodeTraitement: "biologique_purin" })).toBe("volume de bouillie, Certiphyto FICTIF-1, zone non traitée")
  })
})

describe("traitement daté de l'avenir : planifié avec sa saisie", () => {
  it("reprend produit, dose, surface en m² et délai", () => {
    expect(prefill(lienPlanificationTraitement(saisie))).toEqual({
      type: "traitement_phyto", planifie: "1", date: "2027-01-04", arbreId: "7", cible: "Carpocapse", description: "Pulvérisation",
      produit: "Granulose", dose: "0,1", unite: "L/ha", dar: "3", amm: "2210548", nature: "amm", surface: "5000",
    })
  })
  it("la zone non traitée suit, et ce qu'Interventions n'a pas reste en notes", () => {
    const champs = prefill(lienPlanificationTraitement({
      ...saisie, notes: "Temps sec", zntDistanceM: "5", zntRespectee: true, operateurNom: "Camille Fictif", certiphytoNum: "FICTIF-1", volumeBouillieLHa: "300", volumeBouillieLTotal: "150.5",
    }))
    expect(champs).toMatchObject({ znt: "5", zntRespectee: "1" })
    expect(champs.notes).toBe("Temps sec\nVolume de bouillie prévu : 300 L/ha, 150,5 L au total\nCertiphyto : FICTIF-1\nOpérateur : Camille Fictif")
  })
  it("une action mécanique part sans les champs produit restés dans le formulaire", () => {
    const champs = prefill(lienPlanificationTraitement({ ...saisie, methodeTraitement: "mecanique_manuel" }))
    expect(champs).toMatchObject({ type: "autre", description: "Pulvérisation" })
    expect(champs).not.toHaveProperty("produit")
  })
})
