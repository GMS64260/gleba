/** Planche A4 d'étiquettes QR, six par page : arbres du verger et lots de pépinière. */
import PDFDocument from "pdfkit"
import QRCode from "qrcode"
import { composerEtiquette, type ArbreEtiquette } from "./etiquette-arbre"

const ROWS = 3
const COLS = 2

/** `chemin` : lien profond de l'application, imprimé sous le QR pour une saisie à la main. */
export async function dessinerPlanche(etiquettes: readonly (ArbreEtiquette & { chemin: string })[], origine: string): Promise<Buffer> {
  const qrBuffers = await Promise.all(etiquettes.map((e) =>
    QRCode.toBuffer(`${origine}${e.chemin}`, { type: "png", margin: 1, width: 200, color: { dark: "#0f172a", light: "#ffffff" } })))
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 24 })
    const chunks: Buffer[] = []
    doc.on("data", (c: Buffer) => chunks.push(c))
    doc.on("end", () => resolve(Buffer.concat(chunks)))
    doc.on("error", reject)

    const cellW = (doc.page.width - 48) / COLS
    const cellH = (doc.page.height - 48) / ROWS
    etiquettes.forEach((etiquette, idx) => {
      const surPage = idx % (ROWS * COLS)
      if (idx > 0 && surPage === 0) doc.addPage()
      const x0 = 24 + (surPage % COLS) * cellW
      const y0 = 24 + Math.floor(surPage / COLS) * cellH

      // Bordure (pointillés pour découpe).
      doc.rect(x0 + 4, y0 + 4, cellW - 8, cellH - 8).dash(2, { space: 2 }).strokeColor("#cbd5e1").lineWidth(0.5).stroke().undash()

      // Texte à gauche, chaque bloc sous le précédent.
      const largeur = cellW / 2 - 20
      for (const bloc of composerEtiquette(doc, etiquette, { largeur, hauteur: cellH - 32 })) {
        doc.font(bloc.police).fontSize(bloc.taille).fillColor(bloc.couleur)
        doc.text(bloc.texte, x0 + 14, y0 + 16 + bloc.y, { width: largeur, height: bloc.hauteur + 1, ellipsis: true })
      }

      // QR à droite, centré dans la moitié, lien en clair dessous.
      const qrSize = Math.min(cellW / 2 - 24, cellH - 40)
      const qrX = x0 + cellW / 2 + (cellW / 2 - qrSize) / 2
      const qrY = y0 + (cellH - qrSize) / 2
      doc.image(qrBuffers[idx], qrX, qrY, { width: qrSize, height: qrSize })
      doc.font("Helvetica").fontSize(6).fillColor("#94a3b8")
      doc.text(etiquette.chemin, qrX, qrY + qrSize + 2, { width: qrSize, align: "center" })
    })
    doc.end()
  })
}
