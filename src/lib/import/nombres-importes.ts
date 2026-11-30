/**
 * Contrôle des dimensions et quantités d'un fichier d'import, avant toute
 * écriture. L'import ne passe pas par les schémas des formulaires : une
 * longueur de −3,2 m entrait telle quelle et donnait une surface de −4 m²
 * (équipe debug, D264). Seul le signe est contrôlé : les bornes hautes des
 * formulaires refuseraient d'anciens exports valides.
 */
type Ligne = Record<string, unknown>

const CHAMPS: Array<{ liste: string; quoi: string; nom: (l: Ligne) => unknown; champs: Record<string, string> }> = [
  { liste: "planches", quoi: "Planche", nom: (l) => l.nom ?? l.id, champs: { largeur: "largeur", longueur: "longueur", surface: "surface" } },
  { liste: "cultures", quoi: "Culture", nom: (l) => l.id ?? l.especeId, champs: { quantite: "quantité", nbRangs: "nombre de rangs", longueur: "longueur", espacement: "espacement" } },
  { liste: "objetsJardin", quoi: "Objet du plan", nom: (l) => l.nom ?? l.type, champs: { largeur: "largeur", longueur: "longueur" } },
]

/** Premier refus, en français, ou `null` si le fichier ne porte aucune valeur négative ou non numérique. */
export function refusNombresImportes(data: unknown): string | null {
  if (!data || typeof data !== "object") return null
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
