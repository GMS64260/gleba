import PDFDocument from "pdfkit"
import { describe, expect, it } from "vitest"
import { composerEtiquette, type ArbreEtiquette } from "./etiquette-arbre"

// Dimensions réelles d'une des six étiquettes de la planche A4.
const doc = new PDFDocument({ size: "A4", margin: 24 })
const zone = { largeur: (doc.page.width - 48) / 4 - 20, hauteur: (doc.page.height - 48) / 3 - 32 }
const arbre = (nom: string, champs: Partial<ArbreEtiquette> = {}): ArbreEtiquette => ({ id: 1, nom, espece: "Pommier", variete: "Reine des Reinettes", datePlantation: new Date(2024, 10, 1), ...champs })

describe("texte d'une étiquette d'arbre", () => {
  it.each([
    ["une ligne", "P1"],
    ["trois lignes", "Pommier Reine des Reinettes du verger haut rang 12"],
    ["quatre lignes et plus", "Pommier Reine des Reinettes du grand verger de la source, côté haie, rang 12 place 7 bis"],
  ])("nom sur %s : aucun bloc n'en recouvre un autre et tout tient", (_, nom) => {
    const blocs = composerEtiquette(doc, arbre(nom), zone)
    expect(blocs.map((b) => b.texte)).toEqual([nom, "Pommier", "Reine des Reinettes", "Planté 01/11/2024"])
    blocs.slice(1).forEach((b, i) => expect(b.y).toBeGreaterThanOrEqual(blocs[i].y + blocs[i].hauteur))
    const dernier = blocs[blocs.length - 1]
    expect(dernier.y + dernier.hauteur).toBeLessThanOrEqual(zone.hauteur)
    // Le nom entier est rendu, à une taille lisible.
    expect(doc.font("Helvetica-Bold").fontSize(blocs[0].taille).heightOfString(nom, { width: zone.largeur })).toBeLessThanOrEqual(blocs[0].hauteur + 0.01)
  })
  it("remplace un nom absent par le numéro et n'invente pas de ligne", () => {
    expect(composerEtiquette(doc, arbre("", { espece: null, variete: null, datePlantation: null }), zone).map((b) => b.texte)).toEqual(["Arbre #1"])
  })
})
