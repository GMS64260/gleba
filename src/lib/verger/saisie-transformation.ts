import { libelleJourCivil } from "@/lib/jour-civil"
import { indisponibiliteLotVerger } from "./disponibilite-lot"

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

const jourCourt = (date: Date | string) => libelleJourCivil(date, { day: "2-digit", month: "2-digit", year: "numeric" }) ?? ""

/** Refus commun à l'écran et au serveur : un lot périmé ne redevient pas vendable en changeant de forme. */
export function messageFruitsPerimes(nom: string, datePeremption: Date | string, jourTransformation: Date | string): string {
  return `Le lot ${nom} était à consommer avant le ${jourCourt(datePeremption)} : le ${jourCourt(jourTransformation)}, ses fruits ne peuvent plus entrer dans un produit à vendre. `
    + "Si vous l’avez transformé plus tôt, corrigez la date de transformation ; sinon, enregistrez la perte de ce lot."
}

/** Message de péremption d'un lot choisi, à la date de transformation « AAAA-MM-JJ », ou null. */
export function refusFruitsPerimes(lot: { nom: string; date: string; datePeremption?: string | null } | undefined, jour: string): string | null {
  if (!lot?.datePeremption || !/^\d{4}-\d{2}-\d{2}$/.test(jour)) return null
  const date = new Date(`${jour}T12:00:00`)
  return indisponibiliteLotVerger(lot, date) === "perime" ? messageFruitsPerimes(lot.nom, lot.datePeremption, jour) : null
}
