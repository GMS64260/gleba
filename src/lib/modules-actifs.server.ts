import { DEFAULT_MODULES_ACTIFS, sanitizeModulesActifs, type ModuleId } from "@/lib/modules"
import prisma from "@/lib/prisma"

/**
 * Modules que la personne garde à l'écran (Paramètres, « Modules actifs »). Un
 * choix d'affichage, jamais une autorisation : illisible, tout s'affiche.
 */
export async function lireModulesActifs(acteurId: string): Promise<ModuleId[]> {
  try {
    const pref = await prisma.userPreference.findUnique({
      where: { userId_key: { userId: acteurId, key: "modulesActifs" } },
      select: { value: true },
    })
    if (!pref) return DEFAULT_MODULES_ACTIFS
    let valeur: unknown
    try {
      valeur = JSON.parse(pref.value)
    } catch {
      valeur = pref.value
    }
    return sanitizeModulesActifs(valeur)
  } catch (e) {
    console.error("Préférence modulesActifs illisible :", e)
    return DEFAULT_MODULES_ACTIFS
  }
}
