/**
 * Contrôle des dimensions et quantités d'un fichier d'import, avant toute
 * écriture. L'import ne passe pas par les schémas des formulaires : une
 * longueur de −3,2 m entrait telle quelle et donnait une surface de −4 m²
 * (équipe debug, D264). Seul le signe est contrôlé : les bornes hautes des
 * formulaires refuseraient d'anciens exports valides.
 */
import { stockVarieteSchema } from "@/lib/stocks/stock-variete"

type Ligne = Record<string, unknown>

const CHAMPS: Array<{ liste: string; quoi: string; nom: (l: Ligne) => unknown; champs: Record<string, string>; administrateur?: true }> = [
  { liste: "planches", quoi: "Planche", nom: (l) => l.nom ?? l.id, champs: { largeur: "largeur", longueur: "longueur", surface: "surface", argile: "part d’argile", limon: "part de limon", sable: "part de sable", phSol: "pH du sol", carboneOrg: "carbone organique" } },
  { liste: "cultures", quoi: "Culture", nom: (l) => l.id ?? l.especeId, champs: { quantite: "quantité", nbRangs: "nombre de rangs", longueur: "longueur", espacement: "espacement" } },
  { liste: "recoltes", quoi: "Récolte", nom: (l) => l.id ?? l.especeId, champs: { quantite: "quantité", prixKg: "prix unitaire", prixTotal: "prix total" } },
  { liste: "fertilisations", quoi: "Fertilisation", nom: (l) => l.id ?? l.fertilisantId, champs: { quantite: "quantité" } },
  { liste: "objetsJardin", quoi: "Objet du plan", nom: (l) => l.nom ?? l.type, champs: { largeur: "largeur", longueur: "longueur" } },
  // Jamais la position : `posX`, `posY` et les coordonnées GPS sont légitimement négatives.
  { liste: "arbres", quoi: "Arbre", nom: (l) => l.nom ?? l.id, champs: {
    prixAchat: "prix d’achat", hauteur: "hauteur", age: "âge", circonferenceCm: "circonférence", envergure: "envergure", envergureAdulte: "envergure adulte",
    rendementMoyen: "rendement", distancePlantation: "distance entre arbres", distanceRang: "distance entre rangs", surfaceCanopee: "surface de canopée", heuresFroidRequis: "heures de froid",
  } },
  // Repères de fumure : un repère négatif donnerait un besoin négatif à toutes les fermes. Liste relue
  // pour un administrateur seulement ; pour une ferme, l'import l'ignore.
  { liste: "especes", quoi: "Espèce", nom: (l) => l.nom ?? l.id, administrateur: true, champs: {
    besoinNKgHa: "repère d’azote", besoinP2o5KgHa: "repère de phosphore", besoinK2oKgHa: "repère de potasse", besoinRendementRef: "rendement de référence",
  } },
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

/** Premier refus, en français, ou `null`. Les variétés et les espèces ne sont contrôlées que si l'import les relit (administrateur). */
export function refusNombresImportes(data: unknown, avecVarietes = false): string | null {
  if (!data || typeof data !== "object") return null
  if (avecVarietes) {
    const refus = refusNbGrainesVarietes((data as Ligne).varietes)
    if (refus) return refus
  }
  for (const { liste, quoi, nom, champs, administrateur } of CHAMPS) {
    if (administrateur && !avecVarietes) continue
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
