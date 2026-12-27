import type { Culture3D, Planche3D } from "./types"

/** Résout le choix explicite d'une culture sans conserver un id d'une autre planche. */
export function cultureSelectionnee(planche: Planche3D, cultureId: number | null): Culture3D | undefined {
  return planche.cultures.find((culture) => culture.id === cultureId) ?? planche.cultures[0]
}

/** Une espèce du catalogue peut n'avoir qu'un identifiant, déjà lisible (« Phacélie »). */
export function nomCulture({ espece }: Pick<Culture3D, "espece">): string {
  return espece?.nom || espece?.id || "Culture"
}
