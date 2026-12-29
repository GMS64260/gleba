/**
 * Suivi des jours d'activité (table activity_days)
 * Une ligne par utilisateur et par jour (UTC) où il a utilisé l'application.
 * Alimenté par les helpers d'auth (requireAuth / requireAuthApi) — voir
 * aussi le backfill historique dans la migration 20260714090000_activity_days.
 */

import { headers } from "next/headers"
import { ENTETE_CHEMIN, ENTETE_METHODE } from "./abonnement/requetes"
import prisma from "./prisma"

/**
 * Lectures qu'une page ouverte relance seule, sur une minuterie. Elles ne
 * prouvent la présence de personne : un onglet oublié suffisait à compter un
 * jour actif par jour où l'ordinateur était allumé, et gonflait `/admin/usage`
 * depuis le 2026-11-09. Ouvrir une page appelle d'autres routes, qui
 * comptent. Toute nouvelle minuterie côté écran s'ajoute ici.
 */
const LECTURES_AUTOMATIQUES = new Set([
  "/api/abonnement", // `useAccesService`, toutes les 30 s sur chaque page
  "/api/caisse/contexte", // écran de caisse, toutes les 60 s
])

/** Chemin et méthode viennent des en-têtes du middleware, jamais du client. */
async function estLectureAutomatique(): Promise<boolean> {
  try {
    const enTetes = await headers()
    return enTetes.get(ENTETE_METHODE) === "GET" && LECTURES_AUTOMATIQUES.has(enTetes.get(ENTETE_CHEMIN) ?? "")
  } catch {
    // Hors requête : rien ne dit que l'appel est automatique, on compte.
    return false
  }
}

// Dédoublonnage en mémoire : au plus une écriture par utilisateur et par jour.
// Borné par le nombre d'utilisateurs actifs du jour, purgé au changement de jour.
const touched = new Map<string, string>()
let touchedDay = ""

/** Enregistre (fire-and-forget) que l'utilisateur est actif aujourd'hui. */
export function touchActivity(userId: string): void {
  if (!userId) return
  void enregistrer(userId)
}

async function enregistrer(userId: string): Promise<void> {
  if (await estLectureAutomatique()) return
  const today = new Date().toISOString().slice(0, 10)

  if (touchedDay !== today) {
    touched.clear()
    touchedDay = today
  }
  if (touched.get(userId) === today) return
  touched.set(userId, today)

  try {
    await prisma.$executeRaw`INSERT INTO activity_days (user_id, day) VALUES (${userId}, ${today}::date) ON CONFLICT DO NOTHING`
  } catch (err) {
    // On réessaiera au prochain appel (ex : user supprimé entre-temps → FK)
    touched.delete(userId)
    console.error("touchActivity error:", err)
  }
}
