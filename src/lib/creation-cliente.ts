/**
 * Clé de création, côté écran.
 *
 * Une pesée enregistrée dont la réponse se perd affiche « Pas de connexion ».
 * L'utilisateur recommence, et la même cagette compte deux fois (fiche du
 * 2026-12-27). Chaque création (`POST /api/…`) porte donc une clé, gardée tant
 * que le serveur n'a pas répondu : l'essai suivant la reprend, et la route
 * (`creationRejouable`, `src/lib/api/creation-rejouable.ts`) rend la première
 * réponse au lieu de créer. Une fois répondue, la clé est oubliée : deux
 * saisies voulues, même identiques, restent deux saisies.
 *
 * `SessionProvider` l'installe une fois pour tous les écrans.
 */
export const ENTETE_CLE_CREATION = 'x-cle-creation'
/** Posé par le serveur quand la clé attend encore son résultat : l'écran la garde. */
export const ENTETE_CREATION_EN_COURS = 'x-creation-en-cours'
/** Le premier envoi est enregistré, et celui-ci dit autre chose. */
export const DEJA_ENREGISTRE = 'DEJA_ENREGISTRE'

type Envoi = { cle: string; corps: unknown; enVol: boolean }

export function avecCleDeCreation(brut: typeof fetch): typeof fetch {
  /** Envois sans réponse, par adresse. */
  const sansReponse = new Map<string, Envoi[]>()
  return async (entree, init) => {
    if (typeof entree !== 'string' || !entree.startsWith('/api/') || entree.startsWith('/api/auth/') || init?.method?.toUpperCase() !== 'POST') return brut(entree, init)
    const chemin = entree.split('?')[0]
    const envois = sansReponse.get(chemin) ?? []
    sansReponse.set(chemin, envois)
    // Même contenu d'abord ; à défaut, le plus ancien resté sans réponse : corrigé
    // entre-temps, il ne doit pas non plus créer un second enregistrement.
    const libres = envois.filter((e) => !e.enVol)
    let envoi = libres.find((e) => e.corps === init.body) ?? libres[0]
    if (!envoi) envois.push((envoi = { cle: crypto.randomUUID(), corps: init.body, enVol: true }))
    Object.assign(envoi, { corps: init.body, enVol: true })
    const headers = new Headers(init.headers)
    headers.set(ENTETE_CLE_CREATION, envoi.cle)
    let repondu = false
    try {
      const reponse = await brut(entree, { ...init, headers })
      // 502, 504 : la passerelle a lâché, la création a pu aboutir derrière elle.
      repondu = reponse.status < 500 && !reponse.headers.has(ENTETE_CREATION_EN_COURS)
      return reponse
    } finally {
      envoi.enVol = false
      if (repondu) envois.splice(envois.indexOf(envoi), 1)
    }
  }
}
