/**
 * Calques d'affichage du plan du jardin. Séparés de `GardenView` : la vue 3D
 * lit le réglage « Arrosage » sans embarquer le dessin 2D.
 */
export interface GardenLayers {
  fond: boolean
  grille: boolean
  etiquettes: boolean
  projectionAdulte: boolean
  associations: boolean
  /**
   * Manque d'eau des planches : un seul réglage pour le plan 2D et la vue 3D.
   * Allumé d'office, il se tait tant qu'il n'a rien d'utile à montrer (`useArrosagePlan`).
   */
  arrosage: boolean
}

export const DEFAULT_LAYERS: GardenLayers = {
  fond: true,
  grille: true,
  etiquettes: true,
  projectionAdulte: true,
  associations: false,
  arrosage: true,
}
