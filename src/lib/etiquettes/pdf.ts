import PDFDocument from "pdfkit"
import QRCode from "qrcode"

import { prixUnitaireAvecDevise } from "@/lib/etiquettes/prix"
import { quantiteDeLaCaisse, texteQuantite, type LotEtiquette, type ReglagesEtiquettes } from "@/lib/etiquettes/caisse"
import { terminerPdf } from "@/lib/facturx/pdfa"
import { sansEspaceFine } from "@/lib/format-utils"

const MM = 72 / 25.4
/**
 * Planche A4 de huit étiquettes de 99,1 × 67,7 mm (format L7165, le plus
 * courant du commerce) ; se découpe aussi sur papier ordinaire.
 */
const PLANCHE = { colonnes: 2, lignes: 4, largeur: 99.1 * MM, hauteur: 67.7 * MM, gauche: 4.65 * MM, haut: 13.1 * MM, entreColonnes: 2.5 * MM }
const PAR_PAGE = PLANCHE.colonnes * PLANCHE.lignes
const MARGE = 12
const COTE_QR = 62

const ENCRE = "#0f172a"
const GRIS = "#475569"

/** Écrit sur une seule ligne, en réduisant le corps puis en coupant. */
function ligne(doc: PDFKit.PDFDocument, texte: string, x: number, y: number, largeur: number, taille: number, mini: number) {
  const propre = sansEspaceFine(texte)
  let corps = taille
  while (corps > mini && doc.fontSize(corps).widthOfString(propre) > largeur) corps -= 0.5
  doc.fontSize(corps).text(propre, x, y + (taille - corps) / 2, { width: largeur, height: corps * 1.3, lineBreak: false, ellipsis: true })
}

function dessinerEtiquette(doc: PDFKit.PDFDocument, lot: LotEtiquette, reglages: ReglagesEtiquettes, rang: number, qr: Buffer, x0: number, y0: number) {
  const { produit, prix } = reglages
  const quantite = quantiteDeLaCaisse(reglages, rang)
  const x = x0 + MARGE
  const largeur = PLANCHE.largeur - 2 * MARGE
  const etroite = largeur - COTE_QR - 8
  let y = y0 + MARGE

  doc.fillColor(ENCRE).font("Helvetica-Bold")
  ligne(doc, produit, x, y, largeur, 24, 9)
  y += 27
  doc.font("Helvetica").fillColor(GRIS)
  const precision = [lot.variete, lot.categorie].filter(Boolean).join(" · ")
  if (precision) ligne(doc, precision, x, y, largeur, 12, 8)
  y += 19

  doc.fillColor(ENCRE).font("Helvetica-Bold")
  ligne(doc, texteQuantite(quantite, lot.unite), x, y, prix === null ? largeur : largeur / 2 - 10, 21, 10)
  if (prix !== null) ligne(doc, prixUnitaireAvecDevise(prix, lot.devise, lot.unite), x + largeur / 2, y, largeur / 2, 21, 10)
  y += 30

  doc.font("Helvetica").fillColor(ENCRE)
  ligne(doc, `Récolté le ${lot.recolteLe.split("-").reverse().join("/")}`, x, y, etroite, 10.5, 7)
  y += 14
  doc.font("Helvetica-Bold")
  ligne(doc, `Lot ${lot.numeroLot}`, x, y, etroite, 10.5, 6)
  y += 14
  doc.font("Helvetica").fillColor(ENCRE)
  ligne(doc, `Origine : ${lot.origine}`, x, y, etroite, 10.5, 7)
  y += 18
  doc.font("Helvetica-Bold")
  ligne(doc, lot.producteur, x, y, etroite, 10.5, 7)
  y += 13
  doc.font("Helvetica").fillColor(GRIS)
  ligne(doc, lot.adresse, x, y, etroite, 8.5, 6)
  if (lot.bio) {
    y += 12
    doc.fillColor("#15803d").font("Helvetica-Bold")
    ligne(doc, lot.bio, x, y, etroite, 8.5, 5.5)
  }

  doc.image(qr, x0 + PLANCHE.largeur - MARGE - COTE_QR, y0 + PLANCHE.hauteur - MARGE - COTE_QR, { width: COTE_QR, height: COTE_QR })
}

/** Planches d'étiquettes d'un lot, une par caisse. `lien` : adresse portée par le QR code. */
export async function genererPdfEtiquettes(lot: LotEtiquette, reglages: ReglagesEtiquettes, lien: string): Promise<Buffer> {
  const qr = await QRCode.toBuffer(lien, { type: "png", margin: 1, width: 240, color: { dark: ENCRE, light: "#ffffff" } })
  const doc = new PDFDocument({ size: "A4", margin: 0, info: { Title: `Étiquettes ${lot.numeroLot}`, Author: lot.producteur } })
  return terminerPdf(doc, () => {
    for (let rang = 0; rang < reglages.nombre; rang++) {
      const place = rang % PAR_PAGE
      if (rang > 0 && place === 0) doc.addPage()
      const x0 = PLANCHE.gauche + (place % PLANCHE.colonnes) * (PLANCHE.largeur + PLANCHE.entreColonnes)
      const y0 = PLANCHE.haut + Math.floor(place / PLANCHE.colonnes) * PLANCHE.hauteur
      doc.roundedRect(x0 + 2, y0 + 2, PLANCHE.largeur - 4, PLANCHE.hauteur - 4, 4).lineWidth(0.4).dash(2, { space: 2 }).strokeColor("#cbd5e1").stroke().undash()
      dessinerEtiquette(doc, lot, reglages, rang, qr, x0, y0)
    }
  })
}
