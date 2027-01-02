/**
 * L'élevage des bâtiments du plan : quel lot loge où, à combien de place par
 * bête, avec quels soins à faire et quels délais d'attente. Module pur, partagé
 * par le serveur et les écrans (page Bâtiments, fiche du lot, vue 3D).
 */
import type { Allure } from '@/lib/elevage/allures'
import { formatNombre } from '@/lib/format-utils'
import { mesuresOuvrage } from '@/lib/jardin/ouvrages-plan'

export interface SoinLot {
  id: string
  /** « Vaccination », « Injection 2/3 ». */
  libelle: string
  /** Bête visée ; nulle quand le soin est noté pour le lot entier. */
  cible: string | null
  /** Négatif : en retard. */
  joursRestants: number
}

/** Dates de remise en vente encore à venir (ISO), nulles quand rien n'attend. */
export interface AttenteLot {
  id: string
  cible: string | null
  traitement: string
  lait: string | null
  oeufs: string | null
  viande: string | null
}

export interface LotResume {
  id: number
  nom: string
  espece: string
  /** La même pour des chèvres et un bouc (`familleEspece`). */
  famille: string
  tetes: number
}

export interface LotLoge extends LotResume {
  soins: SoinLot[]
  /** Nul pour une filière sans denrée à vendre : un chien n'a pas de délai d'attente. */
  attentes: AttenteLot[] | null
}

/** Un lot dans son bâtiment : la vue 3D y dessine ses bêtes. */
export interface LotAuBatiment extends LotLoge {
  allures?: Allure[]
}

export interface BatimentElevage {
  /** `ObjetJardin.id` : le même que sur le plan 2D et dans la vue 3D. */
  id: number
  nom: string
  type: string
  largeur: number
  longueur: number
  /** Assez grand pour s'ouvrir en coupe dans la vue 3D. */
  ouvrable: boolean
  lots: LotAuBatiment[]
}

export interface ElevageDesBatiments {
  batiments: BatimentElevage[]
  /** Lots présents dont aucun bâtiment n'est choisi. */
  sansBatiment: LotResume[]
  /** Animaux présents qui ne sont dans aucun lot actif : ils n'apparaissent dans aucun bâtiment. */
  animauxHorsLot: number
  /** Où poser un bâtiment à ajouter. */
  parcelles: Array<{ id: string; nom: string }>
}

/** Un lot présent, vu depuis la carte des parcelles. */
export interface LotDeLaCarte extends LotLoge {
  parcelleGeoId: string | null
  batimentId: number | null
  /** Têtes qui sont là où est le lot, sans ses bêtes placées elles-mêmes sur une parcelle. */
  presentes: number
  /** Des ruches, pas des têtes. */
  rucher: boolean
}

export interface BatimentDeLaCarte extends Omit<BatimentElevage, 'lots'> {
  /** Parcelle où le plan pose ce bâtiment ; nulle s'il n'est rattaché à aucune. */
  parcelleGeoId: string | null
}

/** Ce que la carte ajoute aux parcelles pour l'éleveur : qui loge où, ce qu'il y a à soigner. */
export interface ElevageDeLaCarte {
  lots: LotDeLaCarte[]
  /** Bêtes placées elles-mêmes sur une parcelle, ou dans aucun lot présent, quand un soin ou un délai les concerne. */
  betes: Array<{ id: number; nom: string; sansParcelle: boolean } & Pick<LotLoge, 'soins' | 'attentes'>>
  batiments: BatimentDeLaCarte[]
  /** Animaux présents sans parcelle et sans lot actif : la carte ne les montre nulle part. */
  animauxSansParcelle: Array<{ id: number; nom: string; espece: string }>
}

/**
 * Place dans un bâtiment : son emprise sur le plan, divisée par les têtes.
 * Un constat, pas une norme. Entre plusieurs espèces, la moyenne ne dirait rien
 * de la place d'une poule ni de celle d'une chèvre : `parTete` est nul.
 */
export function occupation({ largeur, longueur, lots }: {
  largeur: number
  longueur: number
  lots: readonly Pick<LotResume, 'famille' | 'tetes'>[]
}) {
  const surface = largeur * longueur
  const presents = lots.filter((l) => l.tetes > 0)
  const tetes = presents.reduce((somme, l) => somme + l.tetes, 0)
  const especes = new Set(presents.map((l) => l.famille)).size
  return { surface, tetes, especes, parTete: especes === 1 && surface > 0 ? surface / tetes : null }
}

export const direTetes = (n: number) => `${formatNombre(n)} tête${n > 1 ? 's' : ''}`
export const direRuches = (n: number) => `${formatNombre(n)} ruche${n > 1 ? 's' : ''}`

/** « 71 têtes », « 12 ruches », « 71 têtes et 12 ruches » ; vide quand il n'y a rien. */
export const direCheptel = ({ tetes, ruches }: { tetes: number; ruches: number }) =>
  [tetes > 0 && direTetes(tetes), ruches > 0 && direRuches(ruches)].filter(Boolean).join(' et ')

/** Titre d'un choix dans une liste : deux poulaillers se distinguent par leurs mesures. */
export function intituleBatiment(b: Pick<BatimentElevage, 'nom' | 'largeur' | 'longueur'>): string {
  const mesures = mesuresOuvrage(b)
  return b.nom.includes(mesures) ? b.nom : `${b.nom}, ${mesures}`
}

/** « 8 m² par tête » ou, sous un mètre carré, « 4 têtes par m² ». D'un seul tenant : la mesure ne se coupe pas en fin de ligne. */
export function direPlace(parTete: number): string {
  if (parTete >= 1) return `${formatNombre(parTete, 1)}\u00a0m²\u00a0par\u00a0tête`
  const parMetre = 1 / parTete
  return `${formatNombre(parMetre, 1)}\u00a0tête${parMetre >= 2 ? 's' : ''}\u00a0par\u00a0m²`
}
