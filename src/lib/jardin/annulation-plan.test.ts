import { describe, expect, it } from "vitest"
import { appliquerGeste, gesteEntre } from "./annulation-plan"

const plan = () => ({
  planches: [{ id: "A", nom: "A", posX: 1, posY: 1, rotation2D: 0 }, { id: "B", nom: "B", posX: 5, posY: 5, rotation2D: 0 }],
  objets: [{ id: 1, nom: "Serre", posX: 0, posY: 0 }],
  arbres: [{ id: 1, nom: "Pommier", posX: 2, posY: 2, gpsLat: 45, gpsLng: 3 }],
})
const bouger = (vue: ReturnType<typeof plan>, id: string, champs: object) => ({ ...vue, planches: vue.planches.map((p) => (p.id === id ? { ...p, ...champs } : p)) })

describe("annuler un geste sur le plan", () => {
  it("ne retient rien quand aucune place n'a changé", () => {
    const avant = plan()
    expect(gesteEntre(avant, bouger(avant, "A", { nom: "Autre nom" }))).toBeNull()
    expect(gesteEntre(avant, bouger(avant, "A", { posX: 1 }))).toBeNull()
  })

  it("annule puis rétablit, sans toucher aux autres éléments", () => {
    const avant = plan(), apres = bouger(avant, "A", { posX: 9, rotation2D: 90 })
    const annule = appliquerGeste(apres, gesteEntre(avant, apres)!)!
    expect(annule.vue).toEqual(avant)
    expect(annule.vue.planches[1]).toBe(apres.planches[1])
    expect(annule.vue.arbres).toBe(apres.arbres)
    expect(appliquerGeste(annule.vue, annule.inverse)!.vue).toEqual(apres)
  })

  it("garde le nom changé depuis et le déplacement d'une autre planche", () => {
    const avant = plan(), apres = bouger(avant, "A", { posX: 9 })
    const plusTard = bouger(bouger(apres, "A", { nom: "Tomates" }), "B", { posY: 8 })
    expect(appliquerGeste(plusTard, gesteEntre(avant, apres)!)!.vue.planches).toEqual([
      { id: "A", nom: "Tomates", posX: 1, posY: 1, rotation2D: 0 },
      { id: "B", nom: "B", posX: 5, posY: 8, rotation2D: 0 },
    ])
  })

  it("rend sa position GPS à un arbre déplacé, et distingue un objet et un arbre de même numéro", () => {
    const avant = plan(), apres = { ...avant, arbres: [{ ...avant.arbres[0], posX: 7, gpsLat: 46 }] }
    const geste = gesteEntre(avant, apres)!
    expect(geste.objets.size).toBe(0)
    expect(appliquerGeste(apres, geste)!.vue.arbres[0]).toMatchObject({ posX: 2, gpsLat: 45, gpsLng: 3 })
  })

  it("ignore un élément supprimé depuis", () => {
    const avant = plan(), apres = bouger(avant, "A", { posX: 9 })
    const geste = gesteEntre(avant, apres)!
    expect(appliquerGeste({ ...apres, planches: apres.planches.slice(1) }, geste)).toBeNull()
  })
})
