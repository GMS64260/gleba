import { describe, expect, it } from "vitest"
import { porteUneSaisie, rapprocherGestes, sansTravauxFaits, type GesteAncien } from "./recalcul-calendrier"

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

  it("retrouve un travail reporté après sa fenêtre, qui n'a plus de fin", () => {
    expect(paires(rapprocherGestes([ancien(1, "Taille", 1, { dateLimite: null, datePrevue: new Date(2027, 5, 1) })], [nouveau("Taille", 1)]))).toEqual([[1, "Taille"]])
  })
})

describe("travaux déjà faits dans le lot d'origine", () => {
  const fait = (libelle: string, jour: Date, type = "taille") => ({ type, description: libelle, date: jour })

  it("le geste de la même saison ne revient pas, celui d'une autre saison si", () => {
    const gestes = [nouveau("Taille d'hiver", 0), nouveau("Taille en vert", 5)]
    expect(sansTravauxFaits(gestes, [fait("Taille du rang", new Date(2027, 0, 31, 17))]).map((g) => g.description)).toEqual([gestes[1].description])
    expect(sansTravauxFaits(gestes, [fait("Taille du rang", new Date(2027, 2, 1))])).toHaveLength(2)
  })

  it("un travail règle un seul geste : celui de son nom, sinon le dernier commencé", () => {
    const enVert = { ...nouveau("Taille en vert", 5), dateLimite: new Date(2027, 7, 31) }, apres = { ...nouveau("Taille après récolte", 6), dateLimite: new Date(2027, 7, 31) }
    const restent = (...faits: ReturnType<typeof fait>[]) => sansTravauxFaits([enVert, apres], faits).map((g) => g.description)
    expect(restent(fait("Taille en vert", new Date(2027, 6, 5)))).toEqual([apres.description])
    // Un second passage du même nom ne règle pas le geste d'à côté.
    expect(restent(fait("Taille en vert", new Date(2027, 6, 5)), fait("Taille en vert", new Date(2027, 7, 5)))).toEqual([apres.description])
    expect(restent(fait("Taille du rang", new Date(2027, 6, 5)))).toEqual([enVert.description])
    expect(restent(fait("Taille du rang", new Date(2027, 6, 5)), fait("Taille en vert", new Date(2027, 6, 8)))).toEqual([])
  })

  it("deux traitements d'une même fenêtre ne se remplacent pas, sauf au même nom", () => {
    const gestes = [{ ...nouveau("Bouillie bordelaise", 1), type: "traitement" }, { ...nouveau("Huile blanche", 1), type: "traitement" }]
    expect(sansTravauxFaits(gestes, [fait("Huile blanche — deuxième passage", new Date(2027, 1, 12), "traitement")])).toEqual([gestes[0]])
  })
})

describe("saisie portée par une ligne", () => {
  const vide = { cout: null, produit: null, quantite: null, dar: null, natureProduit: null, dureeMinutes: null, tempsHeures: null, operateurId: null, materiel: [] }
  it("rien, un champ vidé ou un zéro ne comptent pas ; un matériel ou une durée, si", () => {
    expect(porteUneSaisie(vide)).toBe(false)
    expect(porteUneSaisie({ ...vide, cout: 0, produit: "" })).toBe(false)
    expect(porteUneSaisie({ ...vide, materiel: ["Échelle"] })).toBe(true)
    expect(porteUneSaisie({ ...vide, dureeMinutes: 30 })).toBe(true)
  })
})
