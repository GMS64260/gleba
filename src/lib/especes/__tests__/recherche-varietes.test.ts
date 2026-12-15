import { describe, expect, it } from "vitest"

import { filtrerEspecesParRecherche, varieteCorrespondante } from "../recherche-varietes"

const tomate = {
  id: "Tomate",
  nom: null,
  nomLatin: "Solanum lycopersicum",
  famille: { id: "Solanaceae" },
  varietesVisibles: [
    { id: "Tomate-Marmande", nom: null },
    { id: "Tomate-Coeur-de-boeuf", nom: "Cœur de bœuf" },
    { id: "cm-abc123", nom: "Noire de Crimée" },
  ],
}
const carotte = {
  id: "Carotte",
  nom: null,
  nomLatin: null,
  famille: { id: "Apiaceae" },
  varietesVisibles: [{ id: "Carotte-Nantaise", nom: "Nantaise" }],
}
const sansVarietes = { id: "Ail", nom: "Ail", nomLatin: null, famille: null }
const toutes = [tomate, carotte, sansVarietes]

const ids = (liste: { id: string }[]) => liste.map((e) => e.id)

describe("recherche d'une espèce par le nom de ses variétés", () => {
  it.each(["marmande", "Marmande", "MARMANDE"])("« %s » retrouve Tomate via l'id de la variété officielle (nom NULL)", (q) => {
    const res = filtrerEspecesParRecherche(toutes, q)
    expect(ids(res)).toEqual(["Tomate"])
    expect(res[0].varieteTrouvee).toEqual({ id: "Tomate-Marmande", nom: null })
  })

  it.each(["coeur de boeuf", "Cœur de bœuf", "COEUR DE BOEUF", "cœur de boeuf"])("« %s » retrouve la variété malgré les ligatures et la casse", (q) => {
    const res = filtrerEspecesParRecherche(toutes, q)
    expect(ids(res)).toEqual(["Tomate"])
    expect(res[0].varieteTrouvee?.id).toBe("Tomate-Coeur-de-boeuf")
  })

  it("retrouve une variété perso par son nom, accents ignorés", () => {
    expect(filtrerEspecesParRecherche(toutes, "crimee")[0].varieteTrouvee?.id).toBe("cm-abc123")
  })

  it("« tomate » retrouve toujours l'espèce, sans variété mise en avant", () => {
    const res = filtrerEspecesParRecherche(toutes, "tomate")
    expect(ids(res)).toEqual(["Tomate"])
    expect(res[0].varieteTrouvee).toBeNull()
  })

  it("garde la recherche par nom latin et par famille", () => {
    expect(ids(filtrerEspecesParRecherche(toutes, "lycopersicum"))).toEqual(["Tomate"])
    expect(ids(filtrerEspecesParRecherche(toutes, "apiaceae"))).toEqual(["Carotte"])
  })

  it("une saisie vide renvoie tout, sans variété mise en avant", () => {
    const res = filtrerEspecesParRecherche(toutes, "  ")
    expect(ids(res)).toEqual(["Tomate", "Carotte", "Ail"])
    expect(res.every((e) => e.varieteTrouvee === null)).toBe(true)
  })

  it("une espèce sans liste de variétés ne plante pas", () => {
    expect(filtrerEspecesParRecherche(toutes, "zzz")).toEqual([])
    expect(varieteCorrespondante(sansVarietes, "marmande")).toBeNull()
  })

  it("« tomate marmande » (id complet) est trouvé par la variété", () => {
    expect(varieteCorrespondante(tomate, "tomate marmande")?.id).toBe("Tomate-Marmande")
  })
})
