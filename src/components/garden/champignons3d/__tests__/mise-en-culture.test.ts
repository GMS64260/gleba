import { describe, expect, it } from "vitest"

import { jourLocalISO } from "@/lib/jour-civil"
import { createCultureSchema, createEspeceSchema } from "@/lib/validations"
import { lireCatalogue } from "../catalogue"
import { cultureDe, especeACreer, especeDe, refusDe, type Saisie } from "../mise-en-culture"
import { CATALOGUE } from "./catalogue-essai"

const collection = lireCatalogue(CATALOGUE)
const forme = (cle: string) => collection.formes.get(cle)!
const saisie = (change: Partial<Saisie> = {}): Saisie => ({ nombre: 24, ensemencement: "2026-12-20", fait: true, recolte: "", mycelium: "", ...change })

describe("espèce de la ferme", () => {
  it("reprend celle déjà créée sous un nom courant, même rangée en légumes", () => {
    const especes = [{ id: "Poireau" }, { id: "cm1", nom: "Pleurotes", type: "legume", userId: "moi" }, { id: "cm2", nom: "Crinière de lion", userId: "moi" }]
    expect(especeDe(collection, forme("pleurote-gris"), especes, "moi")?.id).toBe("cm1")
    expect(especeDe(collection, forme("hydne-herisson"), especes, "moi")?.id).toBe("cm2")
    expect(especeDe(collection, forme("pleurote-rose"), especes, "moi")).toBeUndefined()
  })
  it("préfère la sienne à celle du catalogue, et celle du catalogue à celle d'un autre membre", () => {
    const type = "champignon"
    const especes = [{ id: "a", nom: "Pleurote", type, userId: "autre" }, { id: "Pleurote gris", type, userId: null }, { id: "m", nom: "Pleurote", type: "legume", userId: "moi" }, { id: "n", nom: "Pleurote gris", type, userId: "moi" }]
    expect(especeDe(collection, forme("pleurote-gris"), especes, "moi")?.id).toBe("n")
    expect(especeDe(collection, forme("pleurote-gris"), especes.slice(0, 3), "moi")?.id).toBe("m")
    expect(especeDe(collection, forme("pleurote-gris"), especes.slice(0, 2), "moi")?.id).toBe("Pleurote gris")
  })
  it("laisse de côté le « Pleurote » rangé en légumes que la ferme ne peut pas reclasser", () => {
    const especes = [{ id: "a", nom: "Pleurote", type: "legume", userId: "autre" }, { id: "Pleurote gris", type: "legume", userId: null }]
    expect(especeDe(collection, forme("pleurote-gris"), especes, "moi")).toBeUndefined()
  })
})

describe("espèce créée", () => {
  it("porte tout ce que le serveur exige", () => {
    for (const f of collection.formes.values()) expect(createEspeceSchema.safeParse(especeACreer(f)).error).toBeUndefined()
  })
})

describe("culture créée", () => {
  it("compte les ballots, date l'ensemencement et n'occupe aucune planche", () => {
    const corps = cultureDe("cm1", "Sac de culture", saisie({ recolte: "2027-01-10", mycelium: " lot 42 " }))
    expect(corps).toMatchObject({ especeId: "cm1", plancheId: null, annee: 2026, dateSemis: "2026-12-20", semisFait: true, datePlantation: null, dateRecolte: "2027-01-10", quantite: 24, aIrriguer: false, notes: "Support : sac de culture. Mycélium : lot 42." })
    expect(createCultureSchema.safeParse(corps).success).toBe(true)
  })
  it("laisse vides la récolte et le mycélium qui ne sont pas donnés", () => {
    expect(cultureDe("cm1", "Bûche", saisie())).toMatchObject({ dateRecolte: null, notes: "Support : bûche." })
  })
})

describe("saisie refusée avant l'envoi", () => {
  it("dit ce qui manque", () => {
    const demain = jourLocalISO(new Date(Date.now() + 86_400_000 * 2))
    expect(refusDe(saisie(), "sac")).toBeNull()
    expect(refusDe(saisie({ nombre: Number.NaN }), "sac")).toContain("nombre de sacs ou ballots")
    expect(refusDe(saisie({ nombre: 2.5 }), "buche")).toContain("nombre de bûches")
    expect(refusDe(saisie({ ensemencement: "" }), "sac")).toContain("date d’ensemencement")
    expect(refusDe(saisie({ ensemencement: demain }), "sac")).toContain("dans le futur")
    expect(refusDe(saisie({ ensemencement: demain, fait: false }), "sac")).toBeNull()
    expect(refusDe(saisie({ recolte: "2026-12-19" }), "sac")).toContain("précéder")
  })
})
