import { describe, expect, it, vi } from "vitest"
import {
  libelleFertilisant, lienFertilisant, listerFertilisants, MESSAGE_FERTILISANT_INTROUVABLE, MESSAGE_FERTILISANT_RETIRE,
} from "./catalogue"

type Fiche = { id: string; nom?: string; userId?: string | null; actif?: boolean; type?: string | null; n?: number | null; p?: number | null; k?: number | null; densite?: number | null }
type Filtre = { id?: string; OR?: { userId: string | null }[] }

/** Faux client : applique le filtre d'accès comme la base, et garde les requêtes reçues. */
const base = (fiches: Fiche[]) => {
  const completes = fiches.map((f) => ({ nom: f.id, userId: null, actif: true, type: null, n: null, p: null, k: null, densite: null, nDisponiblePct: null, description: null, ...f }))
  const visible = (f: (typeof completes)[number], where: Filtre) => !where.OR || where.OR.some((o) => o.userId === f.userId)
  const findFirst = vi.fn(async ({ where }: { where: Filtre }) => completes.find((f) => f.id === where.id && visible(f, where)) ?? null)
  const findUnique = vi.fn(async ({ where }: { where: { id: string } }) => completes.find((f) => f.id === where.id) ?? null)
  const findMany = vi.fn<(requete: { where: unknown }) => Promise<typeof completes>>(async () => completes)
  return { db: { fertilisant: { findFirst, findUnique, findMany } } as never, findFirst, findMany }
}

describe("fertilisant désigné par une saisie", () => {
  it("relie une fiche du catalogue ou de la ferme, et rend son nom à recopier", async () => {
    const { db } = base([{ id: "Compost maison" }, { id: "c1", nom: "Mon compost", userId: "ferme" }])
    expect(await lienFertilisant(db, "ferme", "fertilisation", "Compost maison")).toEqual({ fertilisant: { id: "Compost maison", libelle: "Compost maison" } })
    expect(await lienFertilisant(db, "ferme", "Fertilisation", "c1")).toEqual({ fertilisant: { id: "c1", libelle: "Mon compost" } })
  })

  it("refuse la fiche d'une autre ferme comme une fiche inconnue", async () => {
    const { db } = base([{ id: "c2", nom: "Compost du voisin", userId: "voisin" }])
    expect(await lienFertilisant(db, "ferme", "fertilisation", "c2")).toEqual({ refus: MESSAGE_FERTILISANT_INTROUVABLE })
    expect(await lienFertilisant(db, "ferme", "fertilisation", "Inconnu")).toEqual({ refus: MESSAGE_FERTILISANT_INTROUVABLE })
  })

  it("refuse une fiche retirée des listes, avec un message qui le dit", async () => {
    const { db } = base([{ id: "Cendre de bois", actif: false }])
    expect(await lienFertilisant(db, "ferme", "fertilisation", "Cendre de bois")).toEqual({ refus: MESSAGE_FERTILISANT_RETIRE })
  })

  it("ne relie qu'une fertilisation, sans même consulter le catalogue pour un autre type", async () => {
    const { db, findFirst } = base([{ id: "Compost maison" }])
    expect(await lienFertilisant(db, "ferme", "paillage", "Compost maison")).toEqual({ fertilisant: null })
    expect(await lienFertilisant(db, "ferme", "fertilisation", null)).toEqual({ fertilisant: null })
    expect(await lienFertilisant(db, "ferme", "fertilisation", "")).toEqual({ fertilisant: null })
    // La saisie retire les espaces autour du type ; une ligne qui en garderait
    // n'est comptée par aucun total, elle ne doit donc pas être reliée.
    expect(await lienFertilisant(db, "ferme", " fertilisation ", "Compost maison")).toEqual({ fertilisant: null })
    expect(findFirst).not.toHaveBeenCalled()
  })

  it("rend le nom d'une fiche déjà reliée, ou rien si elle n'existe plus", async () => {
    const { db } = base([{ id: "c1", nom: "Mon compost", userId: "ferme" }])
    expect(await libelleFertilisant(db, "c1")).toBe("Mon compost")
    expect(await libelleFertilisant(db, "Disparu")).toBeNull()
  })
})

describe("fiches proposées à la ferme", () => {
  it("range les siennes d'abord, puis le catalogue, dans l'ordre alphabétique français", async () => {
    const { db } = base([
      { id: "Purin d'ortie" }, { id: "Écorces" }, { id: "BRF", n: 0.5 },
      { id: "c9", nom: "sac de la coop", userId: "ferme" }, { id: "c1", nom: "Mon compost", userId: "ferme" },
    ])
    const fiches = await listerFertilisants(db, "ferme")
    expect(fiches.map((f) => [f.nom, f.personnel])).toEqual([
      ["Mon compost", true], ["sac de la coop", true], ["BRF", false], ["Écorces", false], ["Purin d'ortie", false],
    ])
    expect(fiches[2]).toMatchObject({ id: "BRF", nom: "BRF", n: 0.5, p: null, densite: null, actif: true })
    // Ni le propriétaire ni la clé de comparaison ne sortent.
    expect(fiches[0]).not.toHaveProperty("userId")
    expect(fiches[0]).not.toHaveProperty("nomNormalise")
  })

  it("ne demande que les fiches visibles et encore proposées", async () => {
    const { db, findMany } = base([])
    await listerFertilisants(db, "ferme")
    expect(findMany.mock.calls[0][0].where).toEqual({ AND: [{ OR: [{ userId: null }, { userId: "ferme" }] }, { actif: true }] })
  })

  it("avec les fiches retirées : la ferme retrouve les siennes, l'administration celles du catalogue aussi", async () => {
    const { db, findMany } = base([])
    await listerFertilisants(db, "ferme", { inactifs: true })
    expect(findMany.mock.calls[0][0].where).toEqual({ OR: [{ userId: null, actif: true }, { userId: "ferme" }] })
    await listerFertilisants(db, "equipe", { inactifs: true, admin: true })
    expect(findMany.mock.calls[1][0].where).toEqual({ OR: [{ userId: null }, { userId: "equipe" }] })
  })
})
