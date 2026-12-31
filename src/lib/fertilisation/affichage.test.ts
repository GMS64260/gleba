import { describe, expect, it } from "vitest"
import { apercuApport, formatGParM2, formatKg, texteElements, texteTeneurs } from "./affichage"

const propre = (texte: string) => texte.replace(/[\u00a0\u202f]/g, " ")
const compost = { n: 1.5, p: 0.8, k: 1.2, densite: null }

describe("poids et doses affichés", () => {
  it("garde les grammes d'un petit apport", () => {
    expect(propre(formatKg(0.3))).toBe("0,3 kg")
    expect(propre(formatKg(0.024))).toBe("0,024 kg")
    expect(propre(formatKg(12.456))).toBe("12,46 kg")
    expect(propre(formatKg(0))).toBe("0 kg")
  })

  it("écrit une dose au mètre carré", () => {
    expect(propre(formatGParM2(2.44))).toBe("2,4 g/m²")
    expect(propre(formatGParM2(62.3))).toBe("62 g/m²")
  })

  it("nomme l'élément qui n'a pas pu être compté", () => {
    expect(propre(texteElements({ n: null, p2o5: 0.4, k2o: 1.1 }))).toBe("N non compté · P₂O₅ 0,4 kg · K₂O 1,1 kg")
  })

  it("écrit les teneurs comme sur un sac", () => {
    expect(texteTeneurs({ n: 13, p: 0.5, k: 0 })).toBe("13-0,5-0")
    expect(texteTeneurs({ n: null, p: 2, k: 5.5 })).toBe("?-2-5,5")
  })
})

describe("phrase d'aperçu d'une fertilisation", () => {
  it("donne les kilos apportés dès que le fertilisant et la quantité sont connus", () => {
    const apercu = apercuApport({ fertilisant: compost, nomLibre: "Compost maison", quantite: 20, unite: "kg" })
    expect(apercu.etat).toBe("calcule")
    expect(propre(apercu.texte)).toBe("Cet apport : N 0,3 kg · P₂O₅ 0,16 kg · K₂O 0,24 kg.")
  })

  it("invite à choisir un fertilisant, puis prévient qu'un produit libre n'est pas compté", () => {
    expect(apercuApport({ fertilisant: null, nomLibre: " ", quantite: 20, unite: "kg" }).etat).toBe("vide")
    const libre = apercuApport({ fertilisant: null, nomLibre: "Compost du voisin", quantite: 20, unite: "kg" })
    expect(libre.etat).toBe("hors_catalogue")
    expect(libre.texte).toContain("hors catalogue")
  })

  it("dit ce qui manque : la quantité, une unité en kilos, la densité", () => {
    const sansQuantite = apercuApport({ fertilisant: compost, nomLibre: "", quantite: null, unite: "kg" })
    expect(sansQuantite.etat).toBe("a_completer")
    expect(sansQuantite.texte).toContain("1,5-0,8-1,2 %")
    expect(apercuApport({ fertilisant: compost, nomLibre: "", quantite: Number.NaN, unite: "kg" }).etat).toBe("a_completer")
    expect(apercuApport({ fertilisant: compost, nomLibre: "", quantite: 3, unite: "unites" }).texte).toContain("« unités » ne se convertit pas")
    expect(apercuApport({ fertilisant: compost, nomLibre: "", quantite: 3, unite: "m3" }).texte).toContain("densité")
  })

  it("convertit un volume quand la densité est connue", () => {
    const apercu = apercuApport({ fertilisant: { ...compost, densite: 0.6 }, nomLibre: "", quantite: 1, unite: "m3" })
    // 1 m³ × 0,6 kg/L = 600 kg ; 1,5 % d'azote = 9 kg.
    expect(propre(apercu.texte)).toBe("Cet apport : N 9 kg · P₂O₅ 4,8 kg · K₂O 7,2 kg.")
  })
})
