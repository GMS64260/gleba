import * as React from "react"

/**
 * Listes de choix d'un formulaire (parcelles, rotations, espèces…), avec leurs
 * trois états : lue, vide, non lue.
 *
 * Un `fetch(…).then(r => r.json()).catch(() => {})` prenait une réponse 500 pour
 * une liste vide : la fiche d'une planche annonçait « Parcelle : Aucune » alors
 * qu'elle en avait une (fiche du 2026-12-27).
 */
export type ListeDeChoix = { url: string; recevoir: (json: unknown) => void }

/** Lignes d'une réponse `[…]` ou `{ data: […] }` ; toute autre forme est un échec de lecture. */
export function lignesDe<T>(json: unknown): T[] {
  const lignes = Array.isArray(json) ? json : (json as { data?: unknown } | null)?.data
  if (!Array.isArray(lignes)) throw new Error("Réponse inattendue")
  return lignes as T[]
}

/** Panne à signaler. Un refus (403, module fermé à ce membre) est définitif : le réessayer n'y changerait rien. */
export const lectureRatee = (reponse: Response) => !reponse.ok && reponse.status !== 403

/** Lit chaque liste ; rend le nom de celles qui n'ont pas pu l'être. */
export async function lireListesDeChoix(listes: Record<string, ListeDeChoix>, encoreUtile: () => boolean = () => true): Promise<string[]> {
  const echecs = await Promise.all(Object.entries(listes).map(async ([nom, { url, recevoir }]) => {
    try {
      const reponse = await fetch(url)
      if (!reponse.ok) return lectureRatee(reponse) ? nom : null
      const json: unknown = await reponse.json()
      if (encoreUtile()) recevoir(json)
      return null
    } catch {
      return nom
    }
  }))
  return echecs.filter((nom): nom is string => nom !== null)
}

/**
 * `lire` doit être stable (`useCallback`) : une nouvelle fonction relance la
 * lecture. Une liste qui dépend d'un choix passe `encoreUtile` à
 * `lireListesDeChoix` : la réponse du choix précédent ne se range plus.
 */
export function useListesDeChoix(lire: (encoreUtile: () => boolean) => Promise<string[]>) {
  const [nonLues, setNonLues] = React.useState<string[]>([])
  const [essai, setEssai] = React.useState(0)
  const [enCours, setEnCours] = React.useState(true)
  React.useEffect(() => {
    let actif = true
    setEnCours(true)
    void lire(() => actif).then((echecs) => {
      if (!actif) return
      setNonLues(echecs)
      setEnCours(false)
    })
    return () => { actif = false }
  }, [lire, essai])
  return { nonLues, enCours, reessayer: React.useCallback(() => setEssai((n) => n + 1), []) }
}
