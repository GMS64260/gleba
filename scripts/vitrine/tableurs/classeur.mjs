// Écrit un classeur .xlsx sans dépendance : du XML et un zip (fflate).
// Couvre ce dont les modèles à télécharger ont besoin : styles, formules avec
// leur valeur déjà calculée, listes de choix, mise en forme conditionnelle,
// volets figés et mise en page d'impression.
import fs from "node:fs"
import path from "node:path"
import { strToU8, zipSync } from "fflate"

const x = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/** 1 → A, 27 → AA. */
export function lettre(n) {
  let s = ""
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

/** « 2027-04-12 » → numéro de jour d'Excel. */
export function jourExcel(iso) {
  const [a, m, j] = iso.split("-").map(Number)
  return (Date.UTC(a, m - 1, j) - Date.UTC(1899, 11, 30)) / 86_400_000
}

export class Classeur {
  constructor({ titre, sujet }) {
    this.titre = titre
    this.sujet = sujet
    this.feuilles = []
    this.styles = [JSON.stringify({})]
    this.differentiels = []
    this.textes = new Map()
  }

  feuille(nom, options = {}) {
    if (nom.length > 31 || /[\\/?*[\]:]/.test(nom)) throw new Error("nom d'onglet refusé par Excel : " + nom)
    const f = new Feuille(this, nom, options)
    this.feuilles.push(f)
    return f
  }

  style(def = {}) {
    const cle = JSON.stringify(def)
    let i = this.styles.indexOf(cle)
    if (i < 0) i = this.styles.push(cle) - 1
    return i
  }

  differentiel(def) {
    return this.differentiels.push(def) - 1
  }

  texte(t) {
    if (!this.textes.has(t)) this.textes.set(t, this.textes.size)
    return this.textes.get(t)
  }

  xmlStyles() {
    const polices = ['<font><sz val="11"/><color rgb="FF1F2A24"/><name val="Calibri"/><family val="2"/></font>']
    const fonds = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']
    const bords = ["<border><left/><right/><top/><bottom/><diagonal/></border>"]
    const formats = []
    const ajouter = (liste, xml) => {
      const i = liste.indexOf(xml)
      return i >= 0 ? i : liste.push(xml) - 1
    }
    const xfs = this.styles.map((cle) => {
      const s = JSON.parse(cle)
      const police = ajouter(polices, `<font>${s.gras ? "<b/>" : ""}${s.italique ? "<i/>" : ""}${s.souligne ? "<u/>" : ""}<sz val="${s.taille ?? 11}"/><color rgb="FF${s.couleur ?? "1F2A24"}"/><name val="${s.police ?? "Calibri"}"/><family val="2"/></font>`)
      const fond = s.fond ? ajouter(fonds, `<fill><patternFill patternType="solid"><fgColor rgb="FF${s.fond}"/><bgColor indexed="64"/></patternFill></fill>`) : 0
      const trait = (cote) => `<${cote} style="${s.bord === "fort" ? "medium" : "thin"}"><color rgb="FF${s.couleurBord ?? "BDB6A6"}"/></${cote}>`
      const bord = !s.bord ? 0 : ajouter(bords, s.bord === "bas"
        ? `<border><left/><right/><top/>${trait("bottom")}<diagonal/></border>`
        : `<border>${trait("left")}${trait("right")}${trait("top")}${trait("bottom")}<diagonal/></border>`)
      let format = 0
      if (s.format) format = 164 + ajouter(formats, s.format)
      const alignement = `<alignment horizontal="${s.align ?? "general"}" vertical="${s.vertical ?? "center"}"${s.renvoi ? ' wrapText="1"' : ""}${s.retrait ? ` indent="${s.retrait}"` : ""}/>`
      return `<xf numFmtId="${format}" fontId="${police}" fillId="${fond}" borderId="${bord}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${alignement}</xf>`
    })
    const dxfs = this.differentiels.map((d) =>
      `<dxf>${d.couleur || d.gras ? `<font>${d.gras ? "<b/>" : ""}${d.couleur ? `<color rgb="FF${d.couleur}"/>` : ""}</font>` : ""}${d.fond ? `<fill><patternFill patternType="solid"><fgColor rgb="FF${d.fond}"/><bgColor rgb="FF${d.fond}"/></patternFill></fill>` : ""}</dxf>`)
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${formats.length ? `<numFmts count="${formats.length}">${formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${x(f)}"/>`).join("")}</numFmts>` : ""}<fonts count="${polices.length}">${polices.join("")}</fonts><fills count="${fonds.length}">${fonds.join("")}</fills><borders count="${bords.length}">${bords.join("")}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="${dxfs.length}">${dxfs.join("")}</dxfs><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/></styleSheet>`
  }

  ecrire(fichier) {
    const xmlFeuilles = this.feuilles.map((f, i) => f.xml(i === 0))
    const noms = this.feuilles.flatMap((f, i) => f.titres ? [`<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${x(`'${f.nom.replace(/'/g, "''")}'!${f.titres}`)}</definedName>`] : [])
    const total = this.compte
    const fichiers = {
      "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${this.feuilles.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`,
      "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`,
      "docProps/core.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(this.titre)}</dc:title><dc:subject>${x(this.sujet)}</dc:subject><dc:creator>Gleba</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">2026-12-25T00:00:00Z</dcterms:created></cp:coreProperties>`,
      "docProps/app.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Gleba</Application></Properties>`,
      "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${this.feuilles.map((f, i) => `<sheet name="${x(f.nom)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>${noms.length ? `<definedNames>${noms.join("")}</definedNames>` : ""}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
      "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${this.feuilles.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${this.feuilles.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId${this.feuilles.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
      "xl/styles.xml": this.xmlStyles(),
      "xl/sharedStrings.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" uniqueCount="${this.textes.size}">${[...this.textes.keys()].map((t) => `<si><t xml:space="preserve">${x(t)}</t></si>`).join("")}</sst>`,
    }
    xmlFeuilles.forEach((xml, i) => { fichiers[`xl/worksheets/sheet${i + 1}.xml`] = xml })
    fs.mkdirSync(path.dirname(fichier), { recursive: true })
    // Date fixe : deux générations donnent le même fichier.
    const octets = zipSync(Object.fromEntries(Object.entries(fichiers).map(([n, c]) => [n, [strToU8(c), { level: 9, mtime: new Date(2026, 11, 25) }]])))
    fs.writeFileSync(fichier, octets)
    return { octets: octets.length, cellules: total }
  }
}

class Feuille {
  /** `colonnes` : largeurs ; 0 cache la colonne. */
  constructor(classeur, nom, { colonnes = [], figer, titres, onglet, paysage = true, papier = 9, zoom = 100, ajuster = true, pied } = {}) {
    Object.assign(this, { classeur, nom, colonnes, figer, titres, onglet, paysage, papier, zoom, ajuster, pied })
    this.lignes = new Map()
    this.hauteurs = new Map()
    this.fusions = []
    this.validations = []
    this.conditions = []
    this.sauts = []
  }

  /** `valeur` : texte, nombre, null, ou { f: formule, v: valeur calculée }. */
  poser(col, ligne, valeur, style = {}) {
    if (!this.lignes.has(ligne)) this.lignes.set(ligne, new Map())
    this.lignes.get(ligne).set(col, { valeur, style: this.classeur.style(style) })
    return this
  }

  rangee(ligne, valeurs, style = {}, depart = 1) {
    valeurs.forEach((v, i) => this.poser(depart + i, ligne, v, Array.isArray(style) ? style[i] : style))
    return this
  }

  fusionner(a, b) {
    this.fusions.push(`${a}:${b}`)
    return this
  }

  hauteur(ligne, points) {
    this.hauteurs.set(ligne, points)
    return this
  }

  liste(plage, choix, { titre = "Choix", message = "Choisissez dans la liste.", bloquer = false } = {}) {
    const formule = Array.isArray(choix) ? `"${choix.join(",")}"` : choix
    this.validations.push(`<dataValidation type="list" allowBlank="1" showInputMessage="0" showErrorMessage="${bloquer ? 1 : 0}" errorTitle="${x(titre)}" error="${x(message)}" sqref="${plage}"><formula1>${x(formule)}</formula1></dataValidation>`)
    return this
  }

  condition(plage, formule, differentiel) {
    this.conditions.push({ plage, formule, dxf: this.classeur.differentiel(differentiel) })
    return this
  }

  xml(active) {
    const cellule = (col, ligne, { valeur, style }) => {
      const r = `${lettre(col)}${ligne}`
      const s = style ? ` s="${style}"` : ""
      if (valeur === null || valeur === undefined || valeur === "") return `<c r="${r}"${s}/>`
      if (typeof valeur === "object") {
        const v = valeur.v
        if (typeof v === "string") return `<c r="${r}"${s} t="str"><f>${x(valeur.f)}</f><v>${x(v)}</v></c>`
        return `<c r="${r}"${s}><f>${x(valeur.f)}</f>${v === undefined || v === null ? "" : `<v>${v}</v>`}</c>`
      }
      if (typeof valeur === "number") return `<c r="${r}"${s}><v>${valeur}</v></c>`
      return `<c r="${r}"${s} t="s"><v>${this.classeur.texte(valeur)}</v></c>`
    }
    const numeros = [...new Set([...this.lignes.keys(), ...this.hauteurs.keys()])].sort((a, b) => a - b)
    const donnees = numeros.map((n) => {
      const h = this.hauteurs.get(n)
      const cellules = [...(this.lignes.get(n) ?? new Map())].sort((a, b) => a[0] - b[0]).map(([c, v]) => cellule(c, n, v)).join("")
      return `<row r="${n}"${h ? ` ht="${h}" customHeight="1"` : ""}>${cellules}</row>`
    }).join("")
    let volet = ""
    if (this.figer) {
      const [cols, ligs] = this.figer
      const coin = `${lettre(cols + 1)}${ligs + 1}`
      volet = `<pane${cols ? ` xSplit="${cols}"` : ""}${ligs ? ` ySplit="${ligs}"` : ""} topLeftCell="${coin}" activePane="${cols && ligs ? "bottomRight" : cols ? "topRight" : "bottomLeft"}" state="frozen"/>`
    }
    const pied = this.pied === undefined ? `&L${this.nom.replace(/&/g, "&&")}&RPage &P sur &N` : this.pied
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr>${this.onglet ? `<tabColor rgb="FF${this.onglet}"/>` : ""}${this.ajuster ? '<pageSetUpPr fitToPage="1"/>' : ""}</sheetPr><sheetViews><sheetView showGridLines="0"${active ? ' tabSelected="1"' : ""} zoomScale="${this.zoom}" zoomScaleNormal="${this.zoom}" workbookViewId="0">${volet}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${this.colonnes.length ? `<cols>${this.colonnes.map((l, i) => `<col min="${i + 1}" max="${i + 1}" width="${l || 6}" customWidth="1"${l ? "" : ' hidden="1"'}/>`).join("")}</cols>` : ""}<sheetData>${donnees}</sheetData>${this.fusions.length ? `<mergeCells count="${this.fusions.length}">${this.fusions.map((f) => `<mergeCell ref="${f}"/>`).join("")}</mergeCells>` : ""}${this.conditions.map((c, i) => `<conditionalFormatting sqref="${c.plage}"><cfRule type="expression" dxfId="${c.dxf}" priority="${i + 1}" stopIfTrue="1"><formula>${x(c.formule)}</formula></cfRule></conditionalFormatting>`).join("")}${this.validations.length ? `<dataValidations count="${this.validations.length}">${this.validations.join("")}</dataValidations>` : ""}<printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="${this.papier}" orientation="${this.paysage ? "landscape" : "portrait"}"${this.ajuster ? ' fitToWidth="1" fitToHeight="0"' : ""}/>${pied ? `<headerFooter><oddFooter>${x(pied)}</oddFooter></headerFooter>` : ""}${this.sauts.length ? `<rowBreaks count="${this.sauts.length}" manualBreakCount="${this.sauts.length}">${this.sauts.map((n) => `<brk id="${n}" max="16383" man="1"/>`).join("")}</rowBreaks>` : ""}</worksheet>`
  }
}

/** Palette commune des modèles : la charte « carnet de ferme ». */
export const TON = { encre: "1F2A24", ardoise: "5B675F", foret: "27452F", sauge: "3F6B4F", saugeDoux: "E3ECE2", paille: "F7EFD6", papier: "F3F1EB", lin: "DCD7CA", blanc: "FFFFFF", alerte: "9A3B2E" }

export const STYLE = {
  titre: { gras: true, taille: 20, couleur: TON.foret, police: "Georgia" },
  soustitre: { taille: 11, couleur: TON.ardoise, renvoi: true, vertical: "top" },
  entete: { gras: true, couleur: TON.blanc, fond: TON.sauge, bord: "tout", couleurBord: TON.foret, renvoi: true, align: "center" },
  saisie: { fond: TON.paille, bord: "tout" },
  saisieTexte: { fond: TON.paille, bord: "tout", renvoi: true, vertical: "top" },
  calcul: { fond: TON.papier, bord: "tout" },
  libelle: { gras: true, bord: "tout", fond: TON.papier, renvoi: true },
  section: { gras: true, taille: 14, couleur: TON.foret, police: "Georgia" },
  texte: { renvoi: true, vertical: "top" },
}
