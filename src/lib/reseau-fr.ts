import { avecCleDeCreation } from "@/lib/creation-cliente"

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

let installe = false

export function installerReseauFr() {
  if (installe || typeof window === "undefined" || typeof window.fetch !== "function") return
  installe = true
  window.fetch = fetchEnFrancais(avecCleDeCreation(window.fetch.bind(window)))
}
