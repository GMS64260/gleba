/** Ce que le plan 2D a besoin de savoir de chaque élément pour le dessiner. */

export interface PlancheWithCulture {
  id: string
  nom: string
  largeur: number | null
  longueur: number | null
  posX: number | null
  posY: number | null
  rotation2D: number | null
  ilot: string | null
  type?: string | null // Serre, Tunnel, Châssis, Plein champ… (couvert translucide)
  cultures: {
    id: number
    nbRangs: number | null
    espacement: number | null
    // Fraction de croissance à la date affichée (plan vivant) : 1 = adulte.
    croissance?: number | null
    itp: {
      espacementRangs: number | null
      espacement: number | null
    } | null
    espece: {
      id: string
      nom: string | null
      couleur: string | null
      etalement: number | null
      famille: { id?: string; couleur: string | null } | null
    }
  }[]
}

export interface ObjetJardin {
  id: number
  nom: string | null
  type: string
  largeur: number
  longueur: number
  posX: number
  posY: number
  rotation2D: number
  couleur: string | null
}

export interface Arbre {
  id: number
  nom: string
  type: string
  espece: string | null
  variete: string | null
  posX: number
  posY: number
  envergure: number
  // Projection adulte : cercle pointillé. Priorité au champ de l'arbre,
  // repli sur l'étalement de l'espèce du catalogue.
  envergureAdulte?: number | null
  especeEtalement?: number | null
  couleur: string | null
}
