import { describe, expect, it } from "vitest"
import { estBatiment, estOuvrable, mesuresOuvrage, nommerOuvrage } from "./ouvrages-plan"

const ouvrage = (type: string, nom: string | null = null, largeur = 8, longueur = 12) => ({ type, nom, largeur, longueur })

describe("bâtiments du plan", () => {
  it.each([
    ["batiment", null], ["serre", null], ["tunnel", "Tunnel du bas"],
    // Dessiné en « autre », il se reconnaît à son nom, comme dans la vue 3D.
    ["autre", "Chèvrerie"], ["autre", "Abri à outils"],
  ])("des animaux peuvent loger dans un objet « %s » nommé %s", (type, nom) => {
    expect(estBatiment(ouvrage(type, nom))).toBe(true)
  })

  it.each([["autre", "Rucher"], ["autre", null], ["haie", null], ["compost", null], ["eau", "Mare"], ["chassis", null]])(
    "pas dans un objet « %s » nommé %s", (type, nom) => {
      expect(estBatiment(ouvrage(type, nom))).toBe(false)
    })

  it("un bâtiment trop petit pour s'ouvrir en 3D loge quand même des bêtes", () => {
    const clapier = ouvrage("batiment", "Clapier", 0.6, 2)
    expect(estBatiment(clapier)).toBe(true)
    expect(estOuvrable(clapier)).toBe(false)
  })

  it("se nomme par son nom, sinon par son type et ses mesures", () => {
    expect(nommerOuvrage(ouvrage("batiment", " Étable "))).toBe("Étable")
    expect(nommerOuvrage(ouvrage("serre", "  ", 6.5, 20))).toBe("Serre 6,5\u00a0×\u00a020\u00a0m")
    expect(mesuresOuvrage({ largeur: 3, longueur: 2.5 })).toBe("3\u00a0×\u00a02,5\u00a0m")
  })
})
