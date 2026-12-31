import { describe, expect, it } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import { NomIntrant, type ValeurNomIntrant } from "./NomIntrant"

const rendre = (fertilisation: boolean, valeur: ValeurNomIntrant, erreur: { champ: string; message: string } | null = null) =>
  renderToStaticMarkup(createElement(
    NomIntrant,
    { fertilisation, valeur, quantite: "20", unite: "kg", erreur, onChange: () => {} },
    // Les cellules suivantes de la grille (quantité, coût) arrivent en enfants.
    createElement("div", { "data-test": "suite" }, "quantité et coût"),
  ))

describe("nom de l'intrant dans le formulaire d'intervention", () => {
  it("reste un champ libre pour une intervention qui n'est pas une fertilisation", () => {
    const html = rendre(false, { fertilisantId: "", intrantNom: "Paille" })
    expect(html).toContain('name="intrantNom"')
    expect(html).toContain('value="Paille"')
    expect(html).not.toContain('name="fertilisantId"')
    expect(html).toContain("quantité et coût")
  })

  it("propose le catalogue pour une fertilisation, et le nom libre tant qu'aucune fiche n'est choisie", () => {
    const html = rendre(true, { fertilisantId: "", intrantNom: "" })
    expect(html).toContain("Fertilisant du catalogue")
    expect(html).toContain('name="fertilisantId"')
    expect(html).toContain("Ou autre produit")
    expect(html).toContain('name="intrantNom"')
    // La quantité et le coût restent entre le nom et la phrase d'aperçu.
    expect(html.indexOf('name="fertilisantId"')).toBeLessThan(html.indexOf("quantité et coût"))
  })

  it("garde affiché le fertilisant enregistré pendant la lecture du catalogue, sans champ libre en double", () => {
    const html = rendre(true, { fertilisantId: "Compost maison", intrantNom: "Compost du tas n° 2" })
    expect(html).toMatch(/<option value="Compost maison"[^>]*>Compost du tas n° 2<\/option>/)
    expect(html).not.toContain("Ou autre produit")
    expect(html).not.toContain('name="intrantNom"')
  })

  it("rattache le message d'erreur du serveur au sélecteur", () => {
    const html = rendre(true, { fertilisantId: "Disparu", intrantNom: "Disparu" }, { champ: "fertilisantId", message: "Fertilisant introuvable au catalogue." })
    expect(html).toContain('aria-invalid="true"')
    expect(html).toContain('aria-describedby="erreur-intervention-fertilisantId"')
    expect(html).toContain("Fertilisant introuvable au catalogue.")
  })
})
