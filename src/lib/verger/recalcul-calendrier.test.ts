import { describe, expect, it } from "vitest"
import { rapprocherGestes, type GesteAncien } from "./recalcul-calendrier"

const fenetre = (mois: number, annee = 2027) => ({ fenetreDebut: new Date(annee, mois, 1), dateLimite: new Date(annee, mois + 1, 0) })
const ancien = (id: number, libelle: string, mois: number, champs: Partial<GesteAncien> = {}): GesteAncien => ({
  id, type: "taille", description: `${libelle} — texte`, date: new Date(2027, mois, 5), datePrevue: new Date(2027, mois, 5), cout: 15, ...fenetre(mois), ...champs,
})
const nouveau = (libelle: string, mois: number) => ({ type: "taille", description: `${libelle} — autre texte`, datePrevue: new Date(2027, mois, 9), ...fenetre(mois) })
const paires = (r: ReturnType<typeof rapprocherGestes>) => r.reconduits.map((p) => [p.ancien.id, p.nouveau.description.split(" — ")[0]])

describe("recalcul du calendrier : gestes reconduits", () => {
  it("distingue deux tailles du même arbre", () => {
    const r = rapprocherGestes([ancien(1, "Taille en vert", 5), ancien(2, "Taille après récolte", 5)], [nouveau("Taille après récolte", 5), nouveau("Taille en vert", 5)])
    expect(paires(r)).toEqual([[1, "Taille en vert"], [2, "Taille après récolte"]])
  })

  it("suit une récolte dont la fenêtre bouge avec la variété, et une ancienne ligne sans fenêtre", () => {
    expect(paires(rapprocherGestes([ancien(1, "Récolte", 8)], [nouveau("Récolte", 9)]))).toEqual([[1, "Récolte"]])
    expect(paires(rapprocherGestes([ancien(1, "Taille", 1, { fenetreDebut: null, dateLimite: null })], [nouveau("Taille", 1)]))).toEqual([[1, "Taille"]])
  })

  it("ne reporte rien dans le doute : la ligne est rendue comme retirée", () => {
    const r = rapprocherGestes([ancien(1, "Taille", 1, { fenetreDebut: null }), ancien(2, "Taille", 2, { fenetreDebut: null })], [nouveau("Taille", 1)])
    expect(r.reconduits).toEqual([])
    expect(r.retires.map((g) => g.id)).toEqual([1, 2])
    expect(r.aCreer).toHaveLength(1)
  })

  it("ne reporte pas une taille sur un traitement, ni sur une autre année", () => {
    const r = rapprocherGestes([ancien(1, "Taille", 1, { type: "traitement" }), ancien(2, "Taille", 1, fenetre(1, 2026))], [nouveau("Taille", 1)])
    expect(r.reconduits).toEqual([])
  })
})
