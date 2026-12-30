import { describe, expect, it } from "vitest"
import { calendrierFiche, descriptionFiche, titreCalendrier, titreFiche } from "./calendrier-fiche"

const titres = (espece: string, varietes = 0, semisDate = false) => {
  const calendrier = calendrierFiche(espece, espece)!
  return [titreFiche(espece, calendrier, varietes, semisDate), titreCalendrier(calendrier)]
}

/**
 * Relecture de la vitrine, 2026-12-25 : l'onglet de la laitue promettait un
 * semis que rien ne date sur sa fiche, celui de la rhubarbe une taille, et le
 * figuier conseillait ses deux tailles à toutes les variétés.
 */
describe("calendrier d'une fiche publique", () => {
  it("n'annonce que les gestes qu'il date", () => {
    expect(titres("Laitue", 3)).toEqual(["Laitue : plantation, récolte et variétés", "Quand planter et récolter"])
    expect(titres("Panais")).toEqual(["Panais : semis et récolte", "Quand semer et récolter"])
    expect(titres("Courge")).toEqual(["Courge : semis, plantation et récolte", "Quand semer, planter et récolter"])
    expect(titres("Pommier", 3)).toEqual(["Pommier : taille, récolte et variétés", "Quand tailler et récolter"])
    expect(titres("Rhubarbe", 3)).toEqual(["Rhubarbe : récolte et variétés", "Quand récolter"])
  })

  it("garde le semis dans l'onglet quand un itinéraire de la fiche le date", () => {
    expect(titres("Tomate", 3, true)[0]).toBe("Tomate : semis, plantation, récolte et variétés")
    expect(titres("Courge", 0, true)[0]).toBe("Courge : semis, plantation et récolte")
  })

  it("reste un titre honnête sans calendrier", () => {
    expect(titreFiche("Thym", null, 0)).toBe("Thym : fiche de culture")
    expect(titreFiche("Thym", null, 2)).toBe("Thym : culture, besoins et variétés")
  })

  it("laisse les variétés de côté quand le titre serait coupé dans les résultats de recherche", () => {
    expect(titreFiche("Oseille de Guinée (roselle)", null, 2)).toBe("Oseille de Guinée (roselle) : culture et besoins")
    for (const nom of ["Chou brocoli", "Chou de Bruxelles", "Chicorée frisée", "Haricot vert"]) {
      const titre = titreFiche(nom, { type: "culture", gestes: ["semis", "plantation", "récolte"] } as unknown as Parameters<typeof titreFiche>[1], 3)
      expect(titre).toBe(`${nom} : semis, plantation et récolte`)
    }
  })

  it("présente par son nom latin et sa famille une plante sans calendrier", () => {
    const suite = ["2 variétés.", "Besoins, associations et rotation.", "En accès libre, sans compte."]
    expect(descriptionFiche("Thym", null, suite, { latin: "Thymus vulgaris", famille: "Lamiacées" })).toBe(
      "Thym (Thymus vulgaris), famille des Lamiacées : fiche de culture. 2 variétés. Besoins, associations et rotation. En accès libre, sans compte.",
    )
    expect(descriptionFiche("Thym", null, [], { latin: "", famille: null })).toBe("Thym : fiche de culture.")
    expect(descriptionFiche("Corossol", null, [], { famille: "Annonacées (corossols)" })).toBe("Corossol, famille des Annonacées : fiche de culture.")
    expect(descriptionFiche("Vesce", null, [], { famille: "Couverts végétaux" })).toBe("Vesce : fiche de culture.")
  })

  it("met en mots les libellés à barre oblique, sans double espace", () => {
    expect(calendrierFiche("Vigne", "Vigne")!.resume).toContain("vendange et récolte du raisin en septembre et octobre")
    expect(calendrierFiche("Pommier", "Pommier")!.resume).toContain("taille de formation et fructification de janvier à mars")
  })

  it("dit à quelles variétés de figuier chaque taille s'adresse, même dans une description coupée", () => {
    const figuier = calendrierFiche("Figuier", "Figuier")!
    expect(figuier.lignes.slice(0, 2).map((l) => l.titre)).toEqual([
      "Taille d'hiver (variétés à une récolte)",
      "Taille légère après la récolte d'été (variétés à deux récoltes)",
    ])
    const description = descriptionFiche("Figuier", figuier, ["12 variétés."])
    expect(description).toContain("variétés à une récolte")
    expect(description).toContain("variétés à deux récoltes")
    expect(description.length).toBeLessThanOrEqual(158)
  })
})
