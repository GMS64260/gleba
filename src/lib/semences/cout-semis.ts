/**
 * Coût des semences d'une culture : la quantité de l'écran Semences au prix de
 * la variété, dans l'unité de ce prix (FB-X7RLIX). Rien n'est inventé : sans
 * dose, sans surface ou sans graines par gramme, le coût est inconnu et le dit.
 * Sans accès à la base : la fiche variété et l'écran des coûts l'importent.
 */
import { arrondiEuros } from '@/lib/comptabilite/arrondi'
import { calculerBesoin, defaultGrainesParGramme, doseDeSemis, type ModeSemis } from './calcul'

/** Unités du prix des graines (`Variete.unitePrixGraine`). Nulle : le prix se lit au kilo, sans certitude. */
export const UNITES_PRIX_GRAINE = ['kg', 'mille_graines'] as const
export type UnitePrixGraine = (typeof UNITES_PRIX_GRAINE)[number]
export const LIBELLE_UNITE_PRIX_GRAINE: Record<UnitePrixGraine, string> = { kg: 'Au kilo', mille_graines: 'Les 1 000 graines' }
/** Unité lue dans un fichier importé : inconnue ou absente, elle reste « non précisée ». */
export const lireUnitePrixGraine = (v: unknown): UnitePrixGraine | null => UNITES_PRIX_GRAINE.find((u) => u === v) ?? null

export interface PrixGraines {
  prixGraine?: number | null
  unitePrixGraine?: string | null
  nbGrainesG?: number | null
}

/** Ce qu'il faut compléter pour connaître le coût, dans les mots de l'écran. */
export const RAISONS_COUT_SEMENCES = {
  unite_prix: 'unité du prix non précisée',
  dose: 'dose de semis manquante',
  surface: 'surface ou nombre de plants manquant',
  graines_par_gramme: 'graines par gramme manquantes',
  a_l_unite: 'plants ou bulbes comptés à l’unité',
} as const
export type RaisonCoutSemences = keyof typeof RAISONS_COUT_SEMENCES

/** Coût estimé (compté) ou inconnu (compté 0 €), et pourquoi. */
export interface SemencesAPreciser { etat: 'estimation' | 'inconnu'; raison: RaisonCoutSemences }

/** Remarque affichée à côté du coût, ou de la valeur du stock (`inconnu` : « valeur inconnue »). */
export const texteSemencesAPreciser = (s: SemencesAPreciser, inconnu = 'coût inconnu') =>
  `${s.etat === 'inconnu' ? inconnu : 'estimation'} (${RAISONS_COUT_SEMENCES[s.raison]})`

/** Valeur de `grammes` de graines, et ce qui la rend incertaine. Nulle sans prix, ou quand un prix aux 1 000 graines ne se convertit pas. */
export function valeurGraines(grammes: number, v: PrixGraines): { valeur: number | null; aPreciser: SemencesAPreciser | null } {
  if (!v.prixGraine) return { valeur: null, aPreciser: null }
  if (v.unitePrixGraine === 'mille_graines') {
    return v.nbGrainesG
      ? { valeur: (grammes * v.nbGrainesG * v.prixGraine) / 1000, aPreciser: null }
      : { valeur: null, aPreciser: { etat: 'inconnu', raison: 'graines_par_gramme' } }
  }
  return { valeur: (grammes * v.prixGraine) / 1000, aPreciser: v.unitePrixGraine === 'kg' ? null : { etat: 'estimation', raison: 'unite_prix' } }
}

export interface ValeurStockGraines { valeur: number | null; methode: string | null }

/**
 * Valeur d'un stock de semences dont le poids et le nombre de graines se saisissent
 * à part. Les deux décrivent les mêmes graines : une seule des deux lignes porte la
 * valeur, l'autre dit laquelle. Un prix aux 1 000 graines se calcule sur le nombre
 * sans connaître le poids ; sans prix ou sans unité, rien n'est deviné.
 */
export function valeurStockGraines(stock: { grammes?: number | null; nombre?: number | null }, v: PrixGraines): { poids: ValeurStockGraines; nombre: ValeurStockGraines } {
  const grammes = stock.grammes ?? 0, nombre = stock.nombre ?? 0
  const poids = grammes > 0 ? valeurGraines(grammes, v) : { valeur: null, aPreciser: null }
  const auCompte = nombre > 0 && v.prixGraine && v.unitePrixGraine === 'mille_graines' ? (nombre * v.prixGraine) / 1000 : null
  if (poids.valeur === null && auCompte !== null) {
    return { poids: { valeur: null, methode: grammes > 0 ? 'comptée avec le nombre de graines' : null }, nombre: { valeur: auCompte, methode: null } }
  }
  return {
    poids: { valeur: poids.valeur, methode: poids.aPreciser && texteSemencesAPreciser(poids.aPreciser, 'valeur inconnue') },
    nombre: { valeur: null, methode: nombre > 0 && poids.valeur !== null ? 'comptée avec le poids' : null },
  }
}

export interface CoutSemis { cout: number; aPreciser: SemencesAPreciser | null }

/**
 * Coût de semis d'une culture. `mesure` : la surface et les plants que l'écran
 * Semences retient pour elle (`mesurerCulture`).
 */
export function coutSemis({ espece, itp, variete, mesure }: {
  espece: { nom?: string | null; modeSemis?: string | null; doseSemis?: number | null; uniteDose?: string | null; tauxGermination?: number | null; margeSecuritePct?: number | null }
  itp?: { doseSemis?: number | null; nbGrainesPlant?: number | null } | null
  variete: PrixGraines
  mesure: { surfaceM2: number; nbPlants: number }
}): CoutSemis {
  const inconnu = (raison: RaisonCoutSemences): CoutSemis => ({ cout: 0, aPreciser: { etat: 'inconnu', raison } })
  // Sans prix, il n'y a rien à estimer.
  if (!variete.prixGraine) return { cout: 0, aPreciser: null }

  const mode = (espece.modeSemis ?? 'graine_directe') as ModeSemis
  const { dose, uniteDose } = doseDeSemis(espece, itp)
  // Graines vendues par 1 000 pour des plants : comptées une à une, dose précisée
  // ou non, sans détour par les grammes (revue du 2026-12-27 : 41 graines à
  // 100 € le mille font 4,10 €, pas les 4,02 € de leur poids).
  const aLaPiece = mode === 'plant_repique' && variete.unitePrixGraine === 'mille_graines'
  const parPlant = uniteDose === 'graines_plant' ? dose : 1
  const grainesParGramme = aLaPiece ? null : variete.nbGrainesG ?? defaultGrainesParGramme(espece.nom)
  const besoin = calculerBesoin({
    mode, uniteDose: aLaPiece ? 'graines_plant' : uniteDose, doseGParM2: aLaPiece ? parPlant : dose, surfaceM2: mesure.surfaceM2, nbPlants: mesure.nbPlants,
    tauxGerminationPct: espece.tauxGermination, margeSecuritePct: espece.margeSecuritePct, grainesParGramme,
  })

  if (besoin.besoinCaieux > 0) {
    if (aLaPiece) return { cout: arrondiEuros((besoin.besoinCaieux * variete.prixGraine) / 1000), aPreciser: null }
    return inconnu(mode === 'plant_repique' && uniteDose === 'graines_plant' ? 'graines_par_gramme' : 'a_l_unite')
  }
  // Rien à compter : dire ce qui manque.
  if (besoin.besoinGrammes <= 0) {
    if (mode === 'graine_directe') return inconnu(dose ? 'surface' : 'dose')
    if (mesure.nbPlants <= 0) return inconnu(mode === 'bulbe_caieu' && mesure.surfaceM2 > 0 ? 'dose' : 'surface')
    if (!grainesParGramme && !aLaPiece) return inconnu('graines_par_gramme')
  }
  const { valeur, aPreciser } = valeurGraines(besoin.besoinGrammes, variete)
  return { cout: arrondiEuros(valeur ?? 0), aPreciser }
}
