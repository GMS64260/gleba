/**
 * Contrôle des dimensions et quantités d'un fichier d'import, avant toute
 * écriture. L'import ne passe pas par les schémas des formulaires : une
 * longueur de −3,2 m entrait telle quelle et donnait une surface de −4 m²
 * (équipe debug, D264). Seul le signe est contrôlé : les bornes hautes des
 * formulaires refuseraient d'anciens exports valides.
 */
import { stockVarieteSchema } from "@/lib/stocks/stock-variete"

type Ligne = Record<string, unknown>

const CHAMPS: Array<{ liste: string; quoi: string; nom: (l: Ligne) => unknown; champs: Record<string, string> }> = [
  { liste: "planches", quoi: "Planche", nom: (l) => l.nom ?? l.id, champs: { largeur: "largeur", longueur: "longueur", surface: "surface" } },
  { liste: "cultures", quoi: "Culture", nom: (l) => l.id ?? l.especeId, champs: { quantite: "quantité", nbRangs: "nombre de rangs", longueur: "longueur", espacement: "espacement" } },
  { liste: "objetsJardin", quoi: "Objet du plan", nom: (l) => l.nom ?? l.type, champs: { largeur: "largeur", longueur: "longueur" } },
]

// Colonne INTEGER : ici la borne haute compte, la base refuserait l'écriture.
function refusNbGrainesVarietes(lignes: unknown): string | null {
  if (!Array.isArray(lignes)) return null
  for (const ligne of lignes as Ligne[]) {
    const valeur = ligne?.stockNbGraines
    if (stockVarieteSchema.shape.stockNbGraines.safeParse(valeur).success) continue
    return `Variété « ${String(ligne.id)} » : nombre de graines invalide (${String(valeur)}). Il faut un nombre entier de 0 à 2 147 483 647. Rien n'a été importé.`
  }
  return null
}

/** Premier refus, en français, ou `null`. Les variétés ne sont contrôlées que si l'import les relit (administrateur). */
export function refusNombresImportes(data: unknown, avecVarietes = false): string | null {
  if (!data || typeof data !== "object") return null
  if (avecVarietes) {
    const refus = refusNbGrainesVarietes((data as Ligne).varietes)
    if (refus) return refus
  }
  for (const { liste, quoi, nom, champs } of CHAMPS) {
    const lignes = (data as Record<string, unknown>)[liste]
    if (!Array.isArray(lignes)) continue
    for (const ligne of lignes as Ligne[]) {
      if (!ligne || typeof ligne !== "object") continue
      for (const [champ, libelle] of Object.entries(champs)) {
        const valeur = ligne[champ]
        if (valeur == null) continue
        if (typeof valeur !== "number" || !Number.isFinite(valeur) || valeur < 0) {
          const designation = nom(ligne)
          return `${quoi}${designation != null ? ` « ${String(designation)} »` : ""} : ${libelle} invalide (${String(valeur)}). Une valeur ne peut pas être négative. Rien n'a été importé.`
        }
      }
    }
  }
  return null
}
