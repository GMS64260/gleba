/**
 * Types de la vue 3D. Volontairement dépourvus d'import three pour rester
 * importables partout (page cliente) sans tirer le moteur 3D dans le graphe.
 * Ils reprennent la forme des données déjà servies par /api/jardin,
 * /api/objets-jardin et /api/arbres.
 */

export interface Culture3D {
  varieteId?: string | null
  id: number
  nbRangs: number | null
  espacement: number | null
  /** Fraction de croissance [0..1] à la date affichée (plan vivant). */
  croissance: number
  /** Bande occupée sur la planche, indexée à partir de zéro. */
  bande?: number
  dateSemis?: string | null
  datePlantation?: string | null
  dateRecolte?: string | null
  finRecolte?: string | null
  /** Étapes cochées, lues avec les cultures terminées (`urlPlan3D`). */
  semisFait?: boolean
  plantationFaite?: boolean
  recolteFaite?: boolean
  /** Close, ou finie l'année d'avant : montrée dans le passé seulement, de sa mise en place à sa `sortie`. */
  terminee?: boolean
  /** Dernier jour en place d'une culture close, AAAA-MM-JJ ; `null` si rien ne le dit. */
  sortie?: string | null
  /** `sortie` calculée, ou qu'aucune récolte ne confirme. */
  sortieEstimee?: boolean
  /** Dernier jour où une culture close a pu être en place ; `null` si elle y est peut-être encore. */
  jusque?: string | null
  /** Close « Vivace (continue) » : la plante est restée, mais le plan du jour ne la montre plus. */
  vivaceContinue?: boolean
  itp: {
    espacementRangs: number | null
    espacement: number | null
    dureeCulture?: number | null
    dureeRecolte?: number | null
  } | null
  espece: {
    id?: string
    /** Lu avec les cultures terminées : « engrais_vert » se fauche, il ne se récolte pas. */
    type?: string
    vivace?: boolean | null
    nom: string | null
    couleur: string | null
    etalement: number | null
    famille: { id?: string | null; couleur: string | null } | null
  }
}

export interface Planche3D {
  id: string
  nom: string
  largeur: number | null
  longueur: number | null
  posX: number | null
  posY: number | null
  rotation2D: number | null
  type?: string | null
  parcelleGeoId?: string | null
  parcelleGeo?: { id: string; nom: string } | null
  /** Largeur répartie sur les bandes des cultures associées, même avant la levée. */
  nbBandes?: number
  /** Pic des cultures simultanées de la campagne, pour stabiliser le budget de rendu. */
  maxBandes?: number
  cultures: Culture3D[]
}

export interface Objet3D {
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

export interface Arbre3D {
  variete?: string | null
  espece?: string | null
  especeId?: string | null
  productif?: boolean
  periodeRecolteVariete?: { nom?: string | null; semaineRecolte: number | null; dureeRecolte: number | null } | null
  id: number
  nom: string
  type: string
  posX: number
  posY: number
  gpsLat?: number | null
  gpsLng?: number | null
  parcelleGeoId?: string | null
  /** Envergure (diamètre, m) à la date affichée. */
  envergure: number
  couleur: string | null
}

export interface Garden3DData {
  jourAnnee?: number
  semaine?: number
  planches: Planche3D[]
  objets: Objet3D[]
  arbres: Arbre3D[]
}

/** Image et calibration métrique partagées avec le plan 2D. */
export interface Garden3DFond {
  image: string
  imageWidth: number
  imageHeight: number
  opacity: number
  scale: number
  offsetX: number
  offsetY: number
  rotation: number
}
