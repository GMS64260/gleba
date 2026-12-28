import { avecCleDeCreation } from "@/lib/creation-cliente"
import { confirmDialog } from "@/lib/global-dialog"

/**
 * Coupure de réseau dite en français, dans tous les écrans.
 *
 * `fetch` lève « Failed to fetch » (Chrome), « Load failed » (Safari) ou
 * « NetworkError when attempting… » (Firefox), et près de deux cents écrans
 * affichent le message de l'erreur reçue. `SessionProvider` l'installe une fois
 * côté navigateur. L'erreur garde son type et l'originale en `cause` ; une
 * lecture annulée passe telle quelle.
 */
export const PAS_DE_CONNEXION = "Pas de connexion au serveur. Réessayez."
export const DELAI_DEPASSE = "Le serveur n'a pas répondu à temps. Réessayez."

export function fetchEnFrancais(brut: typeof fetch): typeof fetch {
  return async (...args) => {
    try {
      return await brut(...args)
    } catch (e) {
      if (e instanceof TypeError) throw new TypeError(PAS_DE_CONNEXION, { cause: e })
      if (e instanceof DOMException && e.name === "TimeoutError") throw new DOMException(DELAI_DEPASSE, "TimeoutError")
      throw e
    }
  }
}

/** Même contenu qu'un envoi resté sans réponse : le même, ou un de plus ? Fermer la fenêtre répond « le même ». */
export const demanderSiEncoreUne = (premier: Date): Promise<boolean> =>
  confirmDialog(
    `Un envoi identique, du ${premier.toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}, est déjà enregistré : sa réponse ne vous était pas parvenue. Voulez-vous en ajouter un second ?`,
    { title: "Déjà enregistré", confirmLabel: "En ajouter un second", cancelLabel: "Non, c’est le même" },
  )

let installe = false

export function installerReseauFr() {
  if (installe || typeof window === "undefined" || typeof window.fetch !== "function") return
  installe = true
  window.fetch = fetchEnFrancais(avecCleDeCreation(window.fetch.bind(window), demanderSiEncoreUne))
}
