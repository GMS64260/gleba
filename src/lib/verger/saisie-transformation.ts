/** Lignes « lot + kilos » du formulaire de transformation : le total et l'envoi partent des mêmes lignes. */
export interface LigneFruits { fruitId: string; quantite: string }

export const nombreSaisi = (texte: string) => (texte.trim() ? Number(texte.replace(",", ".").trim()) : NaN)

export function lignesTransformation(lignes: LigneFruits[]): {
  sources: { fruitId: number; quantite: number }[]
  kilos: number
  /** Première ligne commencée mais incomplète : elle bloque l'envoi. */
  manque: { index: number; champ: "fruitId" | "quantite"; message: string } | null
} {
  const sources: { fruitId: number; quantite: number }[] = []
  let manque: ReturnType<typeof lignesTransformation>["manque"] = null
  lignes.forEach((ligne, index) => {
    const quantite = nombreSaisi(ligne.quantite)
    if (!ligne.fruitId && !ligne.quantite.trim()) return
    if (ligne.fruitId && quantite > 0 && Number.isFinite(quantite)) {
      sources.push({ fruitId: Number(ligne.fruitId), quantite })
      return
    }
    manque ??= ligne.fruitId
      ? { index, champ: "quantite", message: "Indiquez les kilos utilisés de ce lot, ou retirez la ligne." }
      : { index, champ: "fruitId", message: "Choisissez le lot de ces kilos, ou retirez la ligne." }
  })
  return { sources, kilos: sources.reduce((n, s) => n + s.quantite, 0), manque }
}
