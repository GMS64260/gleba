import { describe, expect, it } from "vitest"
import { lienPlan2D, lienVue3D, lireArrosagePlan, rechercheDuPlan } from "./url-plan"

const date = new Date(2027, 6, 14)

describe("liens entre le plan 2D et la vue 3D", () => {
  it("portent la parcelle, la date et le réglage d'arrosage dans les deux sens", () => {
    expect(lienVue3D("p1", date, true)).toBe("/jardin/3d?annee=2027&parcelle=p1&date=2027-07-14&arrosage=1")
    expect(lienPlan2D("p1", date, true)).toBe("/jardin?annee=2027&parcelle=p1&date=2027-07-14&arrosage=1")
    expect(lireArrosagePlan(new URLSearchParams(lienVue3D(null, date, true).split("?")[1]))).toBe(true)
  })

  it("ne disent rien d'un réglage éteint ou allumé d'office : le choix mémorisé vaut", () => {
    expect(lienVue3D(null, date)).toBe("/jardin/3d?annee=2027&parcelle=all&date=2027-07-14")
    expect(lireArrosagePlan(new URLSearchParams("arrosage=0"))).toBe(false)
    expect(lireArrosagePlan(new URLSearchParams(""))).toBe(false)
  })
})

describe("adresse du plan affiché", () => {
  it("écrit la saison et la date, sans toucher aux autres paramètres", () => {
    expect(rechercheDuPlan("?annee=2026&parcelle=p1", { jour: "2027-07-14", aujourdhui: false, arrosage: false }))
      .toBe("?annee=2027&parcelle=p1&date=2027-07-14")
  })

  it("retire la date au retour à aujourd'hui et le réglage quand il s'éteint", () => {
    expect(rechercheDuPlan("?annee=2027&parcelle=p1&date=2027-07-14&arrosage=1", { jour: "2026-12-25", aujourdhui: true, arrosage: false }))
      .toBe("?annee=2026&parcelle=p1")
  })

  it("ne demande aucune réécriture quand l'adresse dit déjà la même chose", () => {
    expect(rechercheDuPlan("?annee=2026&parcelle=p1&arrosage=1", { jour: "2026-12-25", aujourdhui: true, arrosage: true })).toBeNull()
  })
})
