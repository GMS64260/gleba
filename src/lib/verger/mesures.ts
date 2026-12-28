/**
 * Mesures du verger relues par le serveur avec les bornes affichées à l'écran.
 *
 * Les bornes ne vivaient que dans les champs : une hauteur de -1,5 m, une
 * première production en 2150 ou -2 g de mastic s'enregistraient (fiches du
 * 2026-12-27). Virgule et point se lisent ; zéro reste zéro, vide reste vide.
 */
import { lireNombreSaisi, motifRefusNombre } from '@/lib/saisie/nombre'
import { ErreurVerger } from './erreur'

export type RegleMesure = { libelle: string; min?: number; max?: number; entier?: boolean }

export const MESURES_ARBRE = {
  prixAchat: { libelle: 'Prix d’achat', min: 0 },
  envergure: { libelle: 'Envergure', min: 0 },
  envergureAdulte: { libelle: 'Envergure adulte', min: 0 },
  hauteur: { libelle: 'Hauteur', min: 0 },
  circonferenceCm: { libelle: 'Circonférence du tronc', min: 0 },
  age: { libelle: 'Âge à la plantation', min: 0, entier: true },
  anneeProduction: { libelle: 'Première année de production', min: 1900, max: 2100, entier: true },
  rendementMoyen: { libelle: 'Rendement moyen', min: 0 },
  distancePlantation: { libelle: 'Distance de plantation', min: 0 },
  distanceRang: { libelle: 'Distance entre rangs', min: 0 },
  heuresFroidRequis: { libelle: 'Heures de froid', min: 0, entier: true },
  surfaceCanopee: { libelle: 'Surface de canopée', min: 0 },
} satisfies Record<string, RegleMesure>

const METEO = {
  temperatureC: { libelle: 'Température', min: -60, max: 60 },
  ventKmh: { libelle: 'Vent', min: 0 },
  hygrometriePct: { libelle: 'Hygrométrie', min: 0, max: 100, entier: true },
  pluie24hMm: { libelle: 'Pluie des 24 heures', min: 0 },
} satisfies Record<string, RegleMesure>

export const MESURES_OPERATION = {
  quantite: { libelle: 'Quantité de produit', min: 0 },
  dureeMinutes: { libelle: 'Durée', min: 0, entier: true },
  nbPersonnes: { libelle: 'Nombre de personnes', min: 1, entier: true },
  tempsHeures: { libelle: 'Temps de travail', min: 0 },
  ...METEO,
} satisfies Record<string, RegleMesure>

export const MESURES_OBSERVATION = {
  doseAppliquee: { libelle: 'Dose appliquée', min: 0 },
  dar: { libelle: 'Délai avant récolte', min: 0, entier: true },
  pctOrganesTouches: { libelle: 'Part d’organes touchés', min: 0, max: 100, entier: true },
  surfaceTraiteeHa: { libelle: 'Surface traitée', min: 0 },
  volumeBouillieLHa: { libelle: 'Volume de bouillie par hectare', min: 0 },
  volumeBouillieLTotal: { libelle: 'Volume de bouillie total', min: 0 },
  zntDistanceM: { libelle: 'Distance de la zone non traitée', min: 0, entier: true },
  ...METEO,
} satisfies Record<string, RegleMesure>

/**
 * Nombres d'un corps de requête : `undefined` = champ absent (inchangé),
 * `null` = champ vidé. Une valeur hors bornes est refusée en nommant le champ,
 * sauf si elle est déjà enregistrée ainsi (`enPlace`) : une ancienne fiche
 * reste corrigeable sur le reste.
 */
export function lireMesures<C extends string>(
  corps: Record<string, unknown>,
  regles: Record<C, RegleMesure>,
  enPlace?: object | null,
): Record<C, number | null | undefined> {
  const lues = {} as Record<C, number | null | undefined>
  const avant = (enPlace ?? {}) as Partial<Record<C, unknown>>
  for (const champ of Object.keys(regles) as C[]) {
    const brut = corps[champ]
    if (brut === undefined) { lues[champ] = undefined; continue }
    if (brut === null || (typeof brut === 'string' && !brut.trim())) { lues[champ] = null; continue }
    const lu = typeof brut === 'number' || typeof brut === 'string' ? lireNombreSaisi(brut) : NaN
    const { libelle, ...bornes } = regles[champ]
    if (lu !== null && !Number.isNaN(lu) && avant[champ] === lu) { lues[champ] = lu; continue }
    const motif = lu === null || Number.isNaN(lu) ? 'Indiquez un nombre.' : motifRefusNombre(String(lu), bornes)
    if (motif) throw new ErreurVerger(`${libelle} : ${motif.charAt(0).toLowerCase()}${motif.slice(1)}`, 400, champ)
    lues[champ] = lu
  }
  return lues
}
