import { Prisma } from "@prisma/client"
import { describe, expect, it } from "vitest"
import { describeManifest } from "@/lib/account-transfer"
import { ordreDeCreation } from "./ordre-creation"

const modele = (nom: string, requis: string[] = [], facultatifs: string[] = []) => ({ nom, requis, facultatifs })

describe("ordre de création d'une sauvegarde", () => {
  it("chacun après ceux qu'il cite, sinon dans l'ordre du schéma", () => {
    expect(ordreDeCreation([modele("Cueillette", ["Arbre"]), modele("Client"), modele("Arbre"), modele("Note")])).toEqual(["Client", "Arbre", "Cueillette", "Note"])
  })

  it("un cercle se coupe sur un lien facultatif, jamais sur un lien obligatoire", () => {
    // Un arbre vient d'un lot, le lot d'un rang, le rang d'une campagne, la campagne d'une coupe de l'arbre.
    const ordre = ordreDeCreation([modele("Arbre", [], ["Lot", "Rang"]), modele("Lot", [], ["Rang"]), modele("Rang", ["Campagne"]), modele("Campagne", [], ["Coupe"]), modele("Coupe", ["Arbre"])])
    expect(ordre.indexOf("Campagne")).toBeLessThan(ordre.indexOf("Rang"))
    expect(ordre.indexOf("Arbre")).toBeLessThan(ordre.indexOf("Coupe"))
    expect(new Set(ordre).size).toBe(5)
  })

  it("ce qui cite un cercle l'attend, même par un lien facultatif", () => {
    // Le journal est avant l'arbre dans le schéma : créé tout de suite, il garderait l'ancien numéro.
    const ordre = ordreDeCreation([modele("Journal", [], ["Arbre"]), modele("Arbre", [], ["Lot"]), modele("Lot", [], ["Arbre"])])
    expect(ordre.indexOf("Journal")).toBeGreaterThan(ordre.indexOf("Arbre"))
  })

  it("un modèle qui se cite lui-même, ou cite un modèle absent, n'attend rien", () => {
    expect(ordreDeCreation([modele("Greffe", ["Absent"], ["Greffe"]), modele("Arbre")])).toEqual(["Greffe", "Arbre"])
  })

  it("dans le schéma réel, aucune ligne ne se crée avant celle qu'elle doit citer", () => {
    const rang = new Map(describeManifest().order.map((nom, i) => [nom, i]))
    const trop_tot = Prisma.dmmf.datamodel.models.flatMap((m) => m.fields.flatMap((f) => {
      const cle = f.kind === "object" ? f.relationFromFields?.find((nom) => nom !== "userId") : undefined
      if (!cle || f.type === m.name || !m.fields.find((c) => c.name === cle)?.isRequired) return []
      const [soi, cible] = [rang.get(m.name), rang.get(f.type)]
      return soi !== undefined && cible !== undefined && cible > soi ? [`${m.name}.${cle}`] : []
    }))
    expect(trop_tot).toEqual([])
    expect(rang.size).toBeGreaterThan(100)
  })
})
