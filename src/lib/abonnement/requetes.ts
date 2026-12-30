import { aCapacite, type AccesService, type Capacite } from "./politique"
export const ENTETE_CHEMIN = "x-gleba-chemin"
export const ENTETE_METHODE = "x-gleba-methode"
const MARAICHAGE = /^(maraichage|cultures|planches|planification|recoltes|irrigations|itps|rotations|associations|consommations|phyto|registre-phyto|interventions|calendrier|calendrier-climat|user\/stocks)(\/|$)/
const VERGER = /^(arbres|verger)(\/|$)/
const COMPTE = /^(abonnement|account|auth|oauth|user\/(preferences|delete-data|applications)|exploitation|cookie-consent|avis|signalements|evolutions|feedback|referentiel|communaute|admin|notifications\/push)(\/|$)/
const COMMUN = /^(especes|varietes|familles|destinations|accueil|aujourdhui|dashboard|capteurs|carte|jardin|objets-jardin|objets|parcelles|search|stocks|taches|sol|lunaire|tracabilite|upload|onboarding|import|import-test-data|export|notifications|public|desabonnement)(\/|$)/
/** Facturation de la formule gratuite ; le reste de `comptabilite` relève de la gestion (Complet). */
const FACTURATION = /^comptabilite\/(clients|clotures|documents|envois|factures|fournisseurs|impayees|reglements|ventes-manuelles)(\/|$)/
/** Pages applicatives soumises au garde de page ; chacune doit avoir une capacité connue. */
export const PAGES_PROTEGEES = /^\/(maraichage|verger|elevage|comptabilite|meteo|jardin|interventions|taches|dashboard|aujourdhui)(\/|$)/
/** Classification serveur, sans utiliser les préférences de menus. */
export function capaciteDuChemin(chemin: string): Capacite | "inconnu" {
  const p = chemin.replace(/^\/api\//, "").replace(/^\//, "")
  if (/^(chat|mcp)(\/|$)/.test(p)) return "ia"
  if (/^(meteo|calendrier-climat|agroclimat)(\/|$)/.test(p)) return "meteo"
  if (/^boutique(\/|$)/.test(p)) return "boutique"
  if (FACTURATION.test(p)) return "facturation"
  if (/^comptabilite(\/|$)/.test(p)) return "gestion"
  if (/^(elevage|soins)(\/|$)/.test(p)) return "elevage"
  if (VERGER.test(p)) return "verger"
  if (MARAICHAGE.test(p)) return "maraichage"
  if (COMMUN.test(p) || COMPTE.test(p)) return "commun"
  return "inconnu"
}
export function operationPermise(acces: AccesService, chemin: string, methode: string): boolean {
  const p = chemin.replace(/^\/api\//, "").replace(/^\//, "")
  if (p === "account/import" && !acces.ecriture) return false
  if (COMPTE.test(p)) return true
  const lecture = methode === "GET" || methode === "HEAD"
  // La récupération reste disponible après l'essai ou un abonnement : documents et exports.
  if (lecture && (/\/(pdf|ubl|facturx|export)(\/|$)/.test(p) || /^(export|comptabilite\/export)(\/|$)/.test(p))) return true
  // Une année close verrouille aussi la facturation : la relire et la rouvrir restent possibles sans l’offre Complet, la clore non.
  if (p === "comptabilite/clotures" && !lecture) return aCapacite(acces, "gestion")
  const capacite = capaciteDuChemin(chemin)
  if (capacite === "inconnu") return false
  return aCapacite(acces, capacite)
}
