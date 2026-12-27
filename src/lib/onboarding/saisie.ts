/**
 * Contrôles de saisie du parcours de première connexion, avant l'envoi.
 *
 * Une saisie incomplète (commune tapée mais pas choisie, animaux cochés sans
 * effectif, dimensions sans nom de planche) était écartée sans rien dire, et
 * le parcours passait à l'étape suivante. Logique pure, testée sans écran.
 */

import { TYPES_SOL_ONBOARDING, libelleCheptel } from "@/lib/onboarding-config"

export const MESSAGE_HORS_LIGNE = "Vérifiez votre connexion puis réessayez."

/** Message à afficher sous le champ, ou `null` si l'étape peut être enregistrée. */
export function refusCommune(recherche: string, communeChoisie: object | null): string | null {
  if (communeChoisie || !recherche.trim()) return null
  return "Choisissez votre commune dans la liste proposée, ou videz le champ."
}

export interface SaisieProduction {
  modulesActifs: { maraichage: boolean; verger: boolean; elevage: boolean }
  plancheNom: string
  plancheLongueur: string
  plancheLargeur: string
  plancheSol: (typeof TYPES_SOL_ONBOARDING)[number]
  arbreEspece: string
  arbreNom: string
  cheptel: Record<string, string>
}

export interface CorpsProduction {
  etape: "production"
  planche: { nom: string; longueur: number | null; largeur: number | null; typeSol: SaisieProduction["plancheSol"] } | null
  arbre: { espece: string; nom: string | null } | null
  cheptel: { especeAnimaleId: string; effectif: number }[] | null
}

/** Mêmes bornes que la fiche planche (`plancheSchema`). */
const LONGUEUR_MAX_M = 100
const LARGEUR_MAX_M = 10

/** Nombre saisi, `null` si le champ est vide, `NaN` s'il n'est pas utilisable. */
function dimension(texte: string, max: number): number | null {
  if (!texte.trim()) return null
  const n = Number(texte.trim().replace(",", "."))
  return n > 0 && n <= max ? n : NaN
}

export function preparerProduction(s: SaisieProduction): { corps: CorpsProduction } | { erreur: string } {
  let planche: CorpsProduction["planche"] = null
  if (s.modulesActifs.maraichage) {
    const nom = s.plancheNom.trim()
    const longueur = dimension(s.plancheLongueur, LONGUEUR_MAX_M)
    const largeur = dimension(s.plancheLargeur, LARGEUR_MAX_M)
    if (!nom && (longueur !== null || largeur !== null)) return { erreur: "Donnez un nom à votre planche, ou videz ses dimensions." }
    if (Number.isNaN(longueur)) return { erreur: `La longueur de la planche doit être comprise entre 0 et ${LONGUEUR_MAX_M} m.` }
    if (Number.isNaN(largeur)) return { erreur: `La largeur de la planche doit être comprise entre 0 et ${LARGEUR_MAX_M} m.` }
    if (nom) planche = { nom, longueur, largeur, typeSol: s.plancheSol }
  }

  let arbre: CorpsProduction["arbre"] = null
  if (s.modulesActifs.verger) {
    const espece = s.arbreEspece.trim()
    const nom = s.arbreNom.trim()
    if (!espece && nom) return { erreur: "Indiquez l'espèce de votre arbre (Pommier, Olivier…), ou videz son nom." }
    if (espece) arbre = { espece, nom: nom || null }
  }

  let cheptel: CorpsProduction["cheptel"] = null
  if (s.modulesActifs.elevage) {
    cheptel = []
    for (const [especeAnimaleId, texte] of Object.entries(s.cheptel)) {
      const effectif = Number(texte.trim() || NaN)
      if (!Number.isInteger(effectif) || effectif < 1) {
        return { erreur: `Indiquez combien vous en avez : ${libelleCheptel(especeAnimaleId)}. Sinon, décochez.` }
      }
      cheptel.push({ especeAnimaleId, effectif })
    }
  }

  return { corps: { etape: "production", planche, arbre, cheptel } }
}

/**
 * Ce que le serveur a laissé tel quel parce que c'était déjà créé (retour en
 * arrière dans le parcours) : une correction saisie ici n'est pas reprise.
 */
export function dejaEnregistres(
  corps: CorpsProduction,
  reponse: { planche?: unknown; arbre?: unknown; lots?: unknown[] | null },
): string[] {
  const liste: string[] = []
  if (corps.planche && !reponse.planche) liste.push("planche")
  if (corps.arbre && !reponse.arbre) liste.push("arbre")
  if ((corps.cheptel?.length ?? 0) > (reponse.lots?.length ?? 0)) liste.push("cheptel")
  return liste
}
