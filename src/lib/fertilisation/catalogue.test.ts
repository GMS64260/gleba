import { describe, expect, it, vi } from "vitest"
import { fertilisantAccessible, libelleFertilisant, lienFertilisant, listerFertilisants, MESSAGE_FERTILISANT_INTROUVABLE } from "./catalogue"

const base = (fiches: { id: string; type?: string | null; n?: number | null; p?: number | null; k?: number | null; densite?: number | null }[]) => {
  const findUnique = vi.fn(async ({ where }: { where: { id: string } }) => fiches.find((f) => f.id === where.id) ?? null)
  const findMany = vi.fn(async () => fiches.map((f) => ({ type: null, n: null, p: null, k: null, densite: null, ...f })))
  return { db: { fertilisant: { findUnique, findMany } } as never, findUnique }
}

describe("fertilisant désigné par une saisie", () => {
  it("rend la fiche du catalogue et son nom à recopier", async () => {
    const { db } = base([{ id: "Compost maison" }])
    expect(await fertilisantAccessible(db, "Compost maison")).toEqual({ id: "Compost maison", libelle: "Compost maison" })
    expect(await fertilisantAccessible(db, "Inconnu")).toBeNull()
  })

  it("refuse un fertilisant absent du catalogue", async () => {
    const { db } = base([])
    expect(await lienFertilisant(db, "fertilisation", "Inconnu")).toEqual({ refus: MESSAGE_FERTILISANT_INTROUVABLE })
  })

  it("ne relie qu'une fertilisation, sans même consulter le catalogue pour un autre type", async () => {
    const { db, findUnique } = base([{ id: "Compost maison" }])
    expect(await lienFertilisant(db, "paillage", "Compost maison")).toEqual({ fertilisant: null })
    expect(await lienFertilisant(db, "fertilisation", null)).toEqual({ fertilisant: null })
    expect(await lienFertilisant(db, "fertilisation", "")).toEqual({ fertilisant: null })
    expect(findUnique).not.toHaveBeenCalled()
    expect(await lienFertilisant(db, "Fertilisation", "Compost maison")).toEqual({ fertilisant: { id: "Compost maison", libelle: "Compost maison" } })
  })

  it("reconnaît le type comme les requêtes : casse ignorée, espaces non", async () => {
    // La saisie retire les espaces autour du type ; une ligne qui en garderait
    // n'est comptée par aucun total, elle ne doit donc pas être reliée.
    const { db, findUnique } = base([{ id: "Compost maison" }])
    expect(await lienFertilisant(db, " fertilisation ", "Compost maison")).toEqual({ fertilisant: null })
    expect(findUnique).not.toHaveBeenCalled()
  })

  it("rend le nom d'une fiche déjà reliée, ou rien si elle n'existe plus", async () => {
    const { db } = base([{ id: "Compost maison" }])
    expect(await libelleFertilisant(db, "Compost maison")).toBe("Compost maison")
    expect(await libelleFertilisant(db, "Disparu")).toBeNull()
  })
})

describe("catalogue proposé au formulaire", () => {
  it("range les fiches dans l'ordre alphabétique français, accents compris", async () => {
    const { db } = base([{ id: "Purin d'ortie" }, { id: "Écorces" }, { id: "compost maison" }, { id: "BRF", n: 0.5 }])
    const fiches = await listerFertilisants(db)
    expect(fiches.map((f) => f.nom)).toEqual(["BRF", "compost maison", "Écorces", "Purin d'ortie"])
    expect(fiches[0]).toMatchObject({ id: "BRF", nom: "BRF", n: 0.5, p: null, densite: null })
  })
})
