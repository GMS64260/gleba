import { describe, expect, it } from "vitest"
import { justificatifEquarrissageInputSchema, optionsMortalitesBon } from "./justificatifs-equarrissage"

const base = {
  typeDocument: "BON_ENLEVEMENT",
  dateEnlevement: "2026-07-24",
  animalIds: [12],
  nombreAnimauxNonIdentifies: 0,
  typeAnimauxNonIdentifies: null,
  reference: "BE-2026-0042",
  prestataire: "Équarrissage régional",
  fichierUrl: null,
  nomFichier: null,
  notes: null,
}

describe("justificatifEquarrissageInputSchema", () => {
  it("accepte un bon papier rattaché à plusieurs mortalités", () => {
    const result = justificatifEquarrissageInputSchema.safeParse({
      ...base,
      animalIds: [12, 18],
    })
    expect(result.success).toBe(true)
  })

  it("accepte un enlèvement collectif non identifié avec son type", () => {
    const result = justificatifEquarrissageInputSchema.safeParse({
      ...base,
      animalIds: [],
      nombreAnimauxNonIdentifies: 15,
      typeAnimauxNonIdentifies: "Lot de volailles L-2026-03",
    })
    expect(result.success).toBe(true)
  })

  it("refuse un bon sans mortalité ni effectif", () => {
    const result = justificatifEquarrissageInputSchema.safeParse({
      ...base,
      animalIds: [],
    })
    expect(result.success).toBe(false)
  })

  it("refuse un effectif non identifié sans type ou lot", () => {
    const result = justificatifEquarrissageInputSchema.safeParse({
      ...base,
      animalIds: [],
      nombreAnimauxNonIdentifies: 3,
    })
    expect(result.success).toBe(false)
  })

  it("refuse les doublons d’animaux et les URL externes", () => {
    expect(justificatifEquarrissageInputSchema.safeParse({
      ...base,
      animalIds: [12, 12],
    }).success).toBe(false)
    expect(justificatifEquarrissageInputSchema.safeParse({
      ...base,
      fichierUrl: "https://example.test/bon.pdf",
      nomFichier: "bon.pdf",
    }).success).toBe(false)
  })
})

describe("optionsMortalitesBon", () => {
  const chevre = { id: 9, nom: "Chèvre essai", identifiant: "FR-9", causeSortie: "Mort", dateSortie: "2025-12-28T00:00:00.000Z", especeAnimale: { nom: "Caprin" } }
  const brebis = { id: 4, nom: null, identifiant: "FR-4", causeSortie: "Mort", dateSortie: "2026-01-12T00:00:00.000Z", especeAnimale: { nom: "Ovin" } }

  // D392 — bon de janvier 2026 portant un animal mort en décembre 2025.
  it("propose l'animal rattaché au bon même s'il est mort hors de l'exercice", () => {
    expect(optionsMortalitesBon([], [chevre])).toEqual([
      expect.objectContaining({ id: 9, especeNom: "Caprin", horsExercice: true }),
    ])
  })

  it("ne double pas un animal de l'exercice déjà rattaché", () => {
    const options = optionsMortalitesBon([brebis], [brebis, chevre])
    expect(options.map((o) => [o.id, o.horsExercice])).toEqual([[9, true], [4, false]])
  })

  it("rend les seules mortalités de l'exercice pour un nouveau bon", () => {
    expect(optionsMortalitesBon([brebis]).map((o) => o.id)).toEqual([4])
  })
})
