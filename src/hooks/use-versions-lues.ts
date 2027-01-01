import * as React from "react"

/**
 * Versions des fiches affichées par une liste, tenues hors de l'état React, et file des gestes par fiche.
 *
 * Fiche du 2026-12-31 : le semis de radis coché au téléphone validait les navets qui les avaient remplacés au
 * bureau. Le geste dit donc la version de la ligne affichée (`versionLue`), que le serveur compare. Deux
 * précautions évitent qu'un écran se refuse ses propres gestes (contre-relecture du 2027-01-01) :
 * - la version vit dans une ref : un geste lancé avant le rendu suivant lit celle que le précédent a rendue ;
 * - les gestes d'une même fiche passent un par un (`enFile`) : double appui, ou semis puis plantation sans
 *   attendre, le second part avec la version que le premier a fait avancer.
 * Une version n'avance jamais à reculons : une lecture partie avant un geste ne remplace pas ce qu'il a rendu.
 */
const ATTENTE_MAX_MS = 8_000

/** Dit à la personne qui coche une étape d'une culture remplacée ou corrigée sur un autre poste. */
export const CULTURE_MODIFIEE_AILLEURS =
  "Cette culture a été corrigée ou remplacée sur un autre poste depuis l’affichage. Rien n’est changé : le calendrier se relit, vérifiez la ligne avant de recommencer."

export type VersionsLues = ReturnType<typeof useVersionsLues>

export function useVersionsLues() {
  const versions = React.useRef(new Map<number, number>())
  const files = React.useRef(new Map<number, Promise<void>>())
  return React.useMemo(() => {
    const adopter = (id: number, version: unknown) => {
      if (typeof version === "number") versions.current.set(id, Math.max(versions.current.get(id) ?? 0, version))
    }
    return {
      /** Retient les versions servies par une lecture de la liste. */
      retenir(fiches: ReadonlyArray<{ id: number; version?: number | null }> | null | undefined) {
        for (const f of fiches ?? []) adopter(f.id, f.version)
      },
      /** Version rendue par le serveur après un geste. */
      adopter,
      /** La version n'est plus sûre (réponse perdue) : le prochain geste ne dit rien, jusqu'à la relecture. */
      oublier(id: number) { versions.current.delete(id) },
      /** `{ versionLue }` à joindre au corps ; vide quand la version n'est pas connue. */
      joindre(id: number): { versionLue?: number } {
        const v = versions.current.get(id)
        return v === undefined ? {} : { versionLue: v }
      },
      /** Un geste à la fois par fiche ; `geste` ne doit pas rejeter. */
      enFile(id: number, geste: () => Promise<void>): Promise<void> {
        // Au plus quelques secondes d'attente : une requête restée sans réponse ne retient pas les gestes suivants.
        const suite = Promise.race([files.current.get(id) ?? Promise.resolve(), new Promise((fin) => setTimeout(fin, ATTENTE_MAX_MS))]).then(geste, geste)
        const gardee = suite.catch(() => undefined)
        files.current.set(id, gardee)
        void gardee.then(() => { if (files.current.get(id) === gardee) files.current.delete(id) })
        return suite
      },
    }
  }, [])
}
