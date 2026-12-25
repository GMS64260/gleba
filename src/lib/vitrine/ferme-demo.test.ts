import { describe, expect, it } from "vitest"
import { JOURS, travauxDeLaSemaine } from "./ferme-demo"

/**
 * Relecture de la vitrine, 2026-12-25 : du 26 au 31 décembre, l'accueil
 * annonçait à récolter l'ail et la fève, attendus l'été suivant.
 */
describe("travaux de la ferme de démonstration", () => {
  it("n'annonce pas fin décembre les récoltes de l'année suivante", () => {
    for (let jour = JOURS - 7; jour < JOURS; jour++) {
      const { recoltes } = travauxDeLaSemaine(jour)
      expect(recoltes, `jour ${jour}`).not.toContain("Ail")
      expect(recoltes, `jour ${jour}`).not.toContain("Fève")
    }
  })
})
