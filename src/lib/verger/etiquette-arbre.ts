/**
 * Texte d'une étiquette QR d'arbre. Chaque ligne se pose sous la précédente,
 * mesurée : à positions fixes, un nom long recouvrait la variété, et le rang
 * qui permet de retrouver l'arbre ne se lisait plus (fiche du 2026-12-27).
 */
type Doc = PDFKit.PDFDocument
export interface ArbreEtiquette {
  id: number
  nom: string | null
  espece: string | null
  variete: string | null
  datePlantation: Date | null
  /** Repère de terrain (« B-08, Verger du haut »), lisible sans téléphone. */
  repere?: string | null
  /** Lignes propres à un lot de pépinière. */
  lignes?: readonly string[]
}
export interface BlocEtiquette { texte: string; police: string; taille: number; couleur: string; y: number; hauteur: number }

const ESPACE = 3
/** Le nom porte souvent le rang : il rapetisse avant de perdre un mot. */
const TAILLES_NOM = [13, 12, 11, 10, 9, 8]

interface LigneEtiquette { texte: string; police: string; taille: number; couleur: string }

export function composerEtiquette(doc: Doc, arbre: ArbreEtiquette, zone: { largeur: number; hauteur: number }): BlocEtiquette[] {
  const mesurer = (texte: string, police: string, taille: number, max = Infinity) =>
    Math.min(max, doc.font(police).fontSize(taille).heightOfString(texte, { width: zone.largeur }))
  const lignes = [
    arbre.repere && { texte: arbre.repere, police: "Helvetica-Bold", taille: 10, couleur: "#0f172a" },
    arbre.espece && { texte: arbre.espece, police: "Helvetica", taille: 9, couleur: "#334155" },
    arbre.variete && { texte: arbre.variete, police: "Helvetica-Oblique", taille: 9, couleur: "#334155" },
    arbre.datePlantation && { texte: `Planté ${new Date(arbre.datePlantation).toLocaleDateString("fr-FR")}`, police: "Helvetica", taille: 8, couleur: "#64748b" },
    ...(arbre.lignes ?? []).map((texte) => ({ texte, police: "Helvetica", taille: 8, couleur: "#64748b" })),
  ].filter((l): l is LigneEtiquette => Boolean(l))
    // Trois lignes au plus par information : une espèce interminable ne chasse pas le nom.
    .map((l) => ({ ...l, hauteur: mesurer(l.texte, l.police, l.taille, 3 * l.taille * 1.2) }))
  const reste = zone.hauteur - lignes.reduce((n, l) => n + l.hauteur + ESPACE, 0)
  const nom = arbre.nom || `Arbre #${arbre.id}`
  const taille = TAILLES_NOM.find((t) => mesurer(nom, "Helvetica-Bold", t) <= reste) ?? TAILLES_NOM[TAILLES_NOM.length - 1]
  const blocs = [{ texte: nom, police: "Helvetica-Bold", taille, couleur: "#0f172a", hauteur: mesurer(nom, "Helvetica-Bold", taille, reste) }, ...lignes]
  let y = 0
  return blocs.map((bloc) => {
    const place = { ...bloc, y }
    y += bloc.hauteur + ESPACE
    return place
  })
}
