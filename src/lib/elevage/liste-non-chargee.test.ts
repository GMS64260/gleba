import { describe, expect, it } from "vitest"
import { listeVide } from "./liste-non-chargee"

describe("message d'une liste vide (FB-1SJ7DV)", () => {
  it("dit l'exercice lu, sinon la sélection, sinon rien de plus", () => {
    expect(listeVide("Aucun soin enregistré", { annee: 2026 })).toBe("Aucun soin enregistré en 2026")
    expect(listeVide("Aucun soin enregistré", { annee: 2026, selection: true })).toBe("Aucun soin enregistré pour cette sélection")
    expect(listeVide("Aucun soin enregistré", { annee: false, selection: false })).toBe("Aucun soin enregistré")
  })
})
