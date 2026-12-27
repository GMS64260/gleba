// Met en page les registres à imprimer : A4 paysage, tableaux à remplir à la main.
import fs from "node:fs"
import path from "node:path"
import PDFDocument from "pdfkit"
import { TON } from "./classeur.mjs"

const M = 28, LARGE = 841.89 - 2 * M
export const BAS = 595.28 - 30
export { LARGE, M }
const encre = "#" + TON.encre, ardoise = "#" + TON.ardoise, foret = "#" + TON.foret, trait = "#9a9484", bandeau = "#" + TON.saugeDoux

export class Cahier {
  /** `nom` et `adresse` paraissent au pied de chaque page. */
  constructor(fichier, { titre, sujet, nom, adresse }) {
    Object.assign(this, { fichier, nom, adresse, pieds: [] })
    this.doc = new PDFDocument({
      size: "A4", layout: "landscape", margins: { top: M, left: M, right: M, bottom: 0 }, autoFirstPage: false, bufferPages: true, lang: "fr-FR", displayTitle: true, tagged: true, pdfVersion: "1.7",
      info: { Title: titre, Author: "Gleba", Subject: sujet, CreationDate: new Date("2026-12-25T00:00:00Z") },
    })
    fs.mkdirSync(path.dirname(fichier), { recursive: true })
    this.doc.pipe(fs.createWriteStream(fichier))
    const polices = path.resolve(import.meta.dirname, "../../../public/fonts/pdf")
    this.doc.registerFont("texte", path.join(polices, "DejaVuSans.ttf")).registerFont("gras", path.join(polices, "DejaVuSans-Bold.ttf"))
  }

  /** Ouvre une page ; rend l'ordonnée où commence le contenu. */
  page(titre, repere, pied) {
    const { doc } = this
    doc.addPage()
    this.pieds.push(pied)
    doc.font("gras").fontSize(15).fillColor(foret).text(titre, M, M, { width: LARGE })
    doc.font("texte").fontSize(8.5).fillColor(ardoise).text(repere, M, doc.y + 2, { width: LARGE })
    return doc.y + 8
  }

  /** `lignes` : [["section" | "texte", texte]]. */
  notice(y, lignes) {
    const { doc } = this
    for (const [style, texte] of lignes) {
      const t = style === "section"
      doc.font(t ? "gras" : "texte").fontSize(t ? 11 : 9.6).fillColor(t ? foret : encre)
      doc.text(texte, M, y + (t ? 7 : 0), { width: LARGE * 0.86, lineGap: 1.5 })
      y = doc.y + (t ? 3 : 4)
    }
    return y
  }

  /** Une ligne d'en-tête puis des lignes vides ; rend l'ordonnée de fin. */
  grille(y, colonnes, nb, hauteur, contenu = () => null) {
    const { doc } = this
    const total = colonnes.reduce((s, c) => s + c.l, 0)
    const larges = colonnes.map((c) => (c.l / total) * LARGE)
    const tete = Math.max(...colonnes.map((c, i) => {
      const h = doc.font("gras").fontSize(7.6).heightOfString(c.t, { width: larges[i] - 7 })
      return h + (c.aide ? doc.font("texte").fontSize(6.6).heightOfString(c.aide, { width: larges[i] - 7 }) + 1 : 0)
    })) + 9
    doc.rect(M, y, LARGE, tete).fill(bandeau)
    let x = M
    colonnes.forEach((c, i) => {
      doc.font("gras").fontSize(7.6).fillColor(encre).text(c.t, x + 3.5, y + 4.5, { width: larges[i] - 7 })
      if (c.aide) doc.font("texte").fontSize(6.6).fillColor(ardoise).text(c.aide, x + 3.5, doc.y + 1, { width: larges[i] - 7 })
      x += larges[i]
    })
    const fin = y + tete + nb * hauteur
    doc.lineWidth(0.6).strokeColor(trait)
    for (let i = 0; i <= nb; i++) doc.moveTo(M, y + tete + i * hauteur).lineTo(M + LARGE, y + tete + i * hauteur)
    x = M
    for (const l of [0, ...larges]) { x += l; doc.moveTo(x, y).lineTo(x, fin) }
    doc.moveTo(M, y).lineTo(M + LARGE, y).stroke()
    for (let i = 0; i < nb; i++) {
      const t = contenu(i)
      if (t !== null) doc.font("texte").fontSize(8.5).fillColor(encre).text(t, M, y + tete + i * hauteur + hauteur / 2 - 5, { width: larges[0], align: "center" })
    }
    return fin
  }

  /** Libellé à gauche, case à remplir à droite. */
  champs(y, liste, largeurLibelle) {
    const { doc } = this
    for (const { nom, aide, hauteur, colonnes = 1 } of liste) {
      doc.rect(M, y, largeurLibelle, hauteur).fill("#" + TON.papier)
      doc.font("gras").fontSize(8.8).fillColor(encre).text(nom, M + 6, y + 6, { width: largeurLibelle - 12 })
      if (aide) doc.font("texte").fontSize(7.4).fillColor(ardoise).text(aide, M + 6, doc.y + 1.5, { width: largeurLibelle - 12 })
      doc.lineWidth(0.6).strokeColor(trait).rect(M, y, LARGE, hauteur).stroke()
      const pas = (LARGE - largeurLibelle) / colonnes
      for (let c = 0; c < colonnes; c++) doc.moveTo(M + largeurLibelle + c * pas, y).lineTo(M + largeurLibelle + c * pas, y + hauteur).stroke()
      y += hauteur
    }
    return y
  }

  /** Case courte, posée n'importe où sur la page. */
  case(x, y, largeur, hauteur, nom, largeurLibelle) {
    const { doc } = this
    doc.rect(x, y, largeurLibelle, hauteur).fill("#" + TON.papier)
    doc.font("gras").fontSize(8).fillColor(encre).text(nom, x + 5, y + 5.5, { width: largeurLibelle - 8 })
    doc.lineWidth(0.6).strokeColor(trait).rect(x, y, largeur, hauteur).stroke().moveTo(x + largeurLibelle, y).lineTo(x + largeurLibelle, y + hauteur).stroke()
  }

  /** Pose les pieds de page et ferme le fichier ; rend le nombre de pages. */
  async fermer() {
    const { doc } = this
    const { count } = doc.bufferedPageRange()
    for (let i = 0; i < count; i++) {
      doc.switchToPage(i)
      doc.font("texte").fontSize(7.4).fillColor(ardoise)
      doc.text(`${this.nom} : ${this.pieds[i]}`, M, 575, { width: LARGE / 2, lineBreak: false })
      doc.text(`Modèle gratuit de ${this.adresse}`, M + LARGE / 2, 575, { width: LARGE / 2, align: "right", lineBreak: false })
    }
    doc.end()
    await new Promise((r) => doc.on("end", r))
    return count
  }
}
