import { describe, expect, it } from "vitest"

import { lireReglages, MAX_ETIQUETTES, mentionBio, numeroLotRecolte, quantiteDeLaCaisse, repartirEnCaisses, texteQuantite } from "./caisse"

describe("numéro de lot d'une récolte", () => {
  const saisie = { id: 1234, date: new Date("2026-12-27T00:00:00.000Z"), planche: "B10", espece: "Céleri-rave" }

  it("se lit : jour, planche, espèce, récolte", () => {
    expect(numeroLotRecolte(saisie)).toBe("20261227-B10-Celerira-1234")
  })

  it("reste le même pour la part créée par une vente partielle", () => {
    expect(numeroLotRecolte({ ...saisie, id: 1300, recolteOrigineId: 1234 })).toBe(numeroLotRecolte(saisie))
  })

  it("garde le jour saisi pour une récolte notée au fil de la journée", () => {
    expect(numeroLotRecolte({ ...saisie, date: new Date("2026-12-27T21:30:00.000Z") })).toMatch(/^20261227-/)
  })

  it("n'invente pas de planche pour un lot né d'un comptage", () => {
    expect(numeroLotRecolte({ ...saisie, planche: null })).toBe("20261227-NA-Celerira-1234")
  })
})

describe("mention biologique", () => {
  it.each([[null], ["Conventionnel"], ["C1"]])("rien pour %s", (statut) => {
    expect(mentionBio(statut, "FR-BIO-01")).toEqual({ mention: null, remarque: null })
  })

  it("nomme toujours l'organisme certificateur", () => {
    expect(mentionBio("AB", "FR-BIO-01").mention).toBe("Issu de l'agriculture biologique · FR-BIO-01")
    expect(mentionBio("C2", "FR-BIO-01").mention).toBe("Produit en conversion vers l'agriculture biologique · FR-BIO-01")
  })

  it("sans organisme : pas de mention, et la raison", () => {
    const bio = mentionBio("AB", "  ")
    expect(bio.mention).toBeNull()
    expect(bio.remarque).toContain("organisme certificateur")
  })
})

describe("répartition d'un lot en caisses", () => {
  it.each([
    [50, 5, 10, null],
    [48, 5, 10, 3],
    [0.3, 0.1, 3, null],
    [9.715, 5, 2, 4.715],
    [3, 5, 1, 3],
  ])("%s par caisses de %s", (lot, caisse, nombre, derniere) => {
    expect(repartirEnCaisses(lot, caisse)).toEqual({ nombre, derniere })
  })

  it.each([[0, 5], [10, 0], [10, -1], [10, 0.0001]])("rien à répartir : %s par %s", (lot, caisse) => {
    expect(repartirEnCaisses(lot, caisse)).toBeNull()
  })
})

describe("réglages relus", () => {
  const saisie = { produit: " Pommes  à jus ", nombre: "10", quantite: "5", prix: "2,50" }

  it("lit la virgule et la dernière caisse", () => {
    const lecture = lireReglages({ ...saisie, derniere: "3" }, "kg")
    expect(lecture).toEqual({ ok: true, reglages: { produit: "Pommes à jus", nombre: 10, quantite: 5, derniere: 3, prix: 2.5 } })
    if (!lecture.ok) return
    expect([0, 8, 9].map((rang) => quantiteDeLaCaisse(lecture.reglages, rang))).toEqual([5, 5, 3])
  })

  it("quantité et prix vides : à la main, et sans prix", () => {
    expect(lireReglages({ ...saisie, nombre: "2", quantite: "", derniere: "3", prix: " " }, "kg")).toEqual({ ok: true, reglages: { produit: "Pommes à jus", nombre: 2, quantite: null, derniere: null, prix: null } })
  })

  it.each([
    [{ produit: "  " }, "produit"], [{ produit: "a".repeat(61) }, "produit"],
    [{ nombre: "0" }, "nombre"], [{ nombre: "" }, "nombre"], [{ nombre: "2,5" }, "nombre"], [{ nombre: String(MAX_ETIQUETTES + 1) }, "nombre"],
    [{ quantite: "0" }, "quantite"], [{ quantite: "-2" }, "quantite"], [{ quantite: "5,,0" }, "quantite"],
    [{ prix: "0" }, "prix"], [{ prix: "abc" }, "prix"],
  ])("refuse %o", (ecart, champ) => {
    expect(lireReglages({ ...saisie, ...ecart }, "kg")).toMatchObject({ ok: false, champ })
  })

  it("compte les bottes à l'unité", () => {
    expect(lireReglages({ ...saisie, quantite: "2,5" }, "botte")).toMatchObject({ ok: false, champ: "quantite" })
    expect(texteQuantite(12, "botte")).toBe("12 bottes")
    expect(texteQuantite(null, "kg")).toBe("______ kg")
  })
})
