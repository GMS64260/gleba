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
 *
 * Deux listes sur un même écran (la semaine et le mois) se relisent chacune à leur tour. La version lue par l'une
 * ne dit rien de la ligne restée affichée dans l'autre : changer de mois retenait celle des navets, et le semis de
 * radis encore listé dans la semaine les validait (contre-relecture du 2027-01-01). Elles passent donc la version
 * de LEUR ligne (`joindre(id, version)`), que seuls les gestes de cet écran font avancer.
 */
const ATTENTE_MAX_MS = 8_000

/** Dit à la personne qui coche une étape d'une culture remplacée ou corrigée sur un autre poste. */
export const CULTURE_MODIFIEE_AILLEURS =
  "Cette culture a été corrigée ou remplacée sur un autre poste depuis l’affichage. Rien n’est changé : la liste se relit, vérifiez la ligne avant de recommencer. Si votre geste précédent était resté sans réponse, il est peut-être déjà enregistré."

/**
 * La réponse s'est perdue : le geste est peut-être écrit. L'écran garde sa liste et la version affichée : sans
 * réseau, la relire la viderait au milieu du champ, et se taire sur la version validerait la mauvaise culture. Le
 * second essai passe si rien n'était écrit ; sinon il est refusé, et le refus relit la liste.
 */
export const REPONSE_PERDUE =
  "La réponse n’est pas arrivée : le changement est peut-être déjà enregistré. Recommencez : s’il l’est, rien ne changera et la ligne à jour s’affichera."

export type VersionsLues = ReturnType<typeof useVersionsLues>

export function useVersionsLues() {
  const versions = React.useRef(new Map<number, number>())
  const files = React.useRef(new Map<number, Promise<void>>())
  /** Par fiche, version envoyée par un geste d'ici et celle qu'il a rendue. */
  const avancees = React.useRef(new Map<number, Map<number, number>>())
  const incertaines = React.useRef(new Set<number>())
  return React.useMemo(() => {
    /** Version rendue par le serveur après un geste ; `envoyee` : celle que ce geste disait. */
    const adopter = (id: number, version: unknown, envoyee?: number) => {
      if (typeof version !== "number") return
      versions.current.set(id, Math.max(versions.current.get(id) ?? 0, version))
      if (envoyee !== undefined && version > envoyee) avancees.current.set(id, (avancees.current.get(id) ?? new Map()).set(envoyee, version))
    }
    return {
      /** Retient les versions servies par une lecture de la liste. */
      retenir(fiches: ReadonlyArray<{ id: number; version?: number | null }> | null | undefined) {
        for (const f of fiches ?? []) { adopter(f.id, f.version); incertaines.current.delete(f.id) }
      },
      adopter,
      /** Un geste d'ici vient de faire avancer la version sans la rendre (pesée, « Tout fait ») : le prochain ne dit rien, jusqu'à la relecture déjà lancée. */
      oublier(id: number) { versions.current.delete(id); incertaines.current.add(id) },
      /** `{ versionLue }` à joindre au corps ; vide quand elle n'est pas connue. `affichee` : version de la ligne montrée. */
      joindre(id: number, affichee?: number | null): { versionLue?: number } {
        let v = affichee ?? undefined
        if (v === undefined) v = versions.current.get(id)
        else if (incertaines.current.has(id)) v = undefined
        else for (let suite = avancees.current.get(id)?.get(v); suite !== undefined; suite = avancees.current.get(id)?.get(v)) v = suite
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
