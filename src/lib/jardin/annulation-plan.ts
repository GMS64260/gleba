/**
 * Annuler un geste sur le plan 2D (#4).
 *
 * Un geste se retient par la DIFFÉRENCE qu'il a faite : pour chaque élément
 * touché, les seules valeurs de place d'avant. Annuler les repose sur le plan
 * tel qu'il est, sans ramener un nom, une culture ou une couleur changés depuis.
 * Un élément supprimé entre-temps est ignoré. Module pur.
 */

type Id = string | number
type Valeurs = Record<string, unknown>
const COUCHES = ["planches", "objets", "arbres"] as const
type Couche = (typeof COUCHES)[number]

/** Ce qu'un geste sur le plan peut changer, et rien d'autre. */
const CHAMPS: Record<Couche, readonly string[]> = {
  planches: ["posX", "posY", "rotation2D", "largeur", "longueur"],
  objets: ["posX", "posY", "rotation2D", "largeur", "longueur"],
  // Le relevé GPS d'un arbre suit sa place : les deux reviennent ensemble.
  arbres: ["posX", "posY", "gpsLat", "gpsLng"],
}

export interface VuePlan<P extends { id: Id }, O extends { id: Id }, A extends { id: Id }> {
  planches: P[]
  objets: O[]
  arbres: A[]
}
type Vue = Record<Couche, { id: Id }[]>
export type Geste = Record<Couche, Map<Id, Valeurs>>

const vide = (): Geste => ({ planches: new Map(), objets: new Map(), arbres: new Map() })
const compter = (geste: Geste) => COUCHES.reduce((n, couche) => n + geste[couche].size, 0)

/** Valeurs d'avant des éléments déplacés entre deux vues ; `null` si rien n'a bougé. */
export function gesteEntre(avant: Vue, apres: Vue): Geste | null {
  const geste = vide()
  for (const couche of COUCHES) {
    const anciens = new Map(avant[couche].map((e) => [e.id, e as Valeurs]))
    for (const element of apres[couche]) {
      const ancien = anciens.get(element.id)
      if (!ancien || ancien === element) continue
      const changes = CHAMPS[couche].filter((champ) => (ancien[champ] ?? null) !== ((element as Valeurs)[champ] ?? null))
      if (changes.length) geste[couche].set(element.id, Object.fromEntries(changes.map((champ) => [champ, ancien[champ]])))
    }
  }
  return compter(geste) ? geste : null
}

/**
 * Repose les valeurs d'un geste. `inverse` le refait ; `null` quand aucun de ses
 * éléments n'est plus sur le plan.
 */
export function appliquerGeste<V extends Vue>(vue: V, geste: Geste): { vue: V; inverse: Geste } | null {
  const inverse = vide()
  const suivante = { ...vue }
  for (const couche of COUCHES) {
    if (!geste[couche].size) continue
    suivante[couche] = vue[couche].map((element) => {
      const valeurs = geste[couche].get(element.id)
      if (!valeurs) return element
      inverse[couche].set(element.id, Object.fromEntries(Object.keys(valeurs).map((champ) => [champ, (element as Valeurs)[champ]])))
      return { ...element, ...valeurs }
    }) as V[typeof couche]
  }
  return compter(inverse) ? { vue: suivante, inverse } : null
}
