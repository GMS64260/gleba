/**
 * Cible d'un travail ou d'une récolte du verger : un arbre suivi un par un, ou
 * un lot d'arbres suivi en une ligne (fiche du 2026-12-27). Un rang de vingt
 * pommiers ne recevait ni taille ni récolte sans inventer un arbre.
 *
 * Exactement l'un des deux (`*_cible_check` en base). Une saisie sur un lot
 * reste UNE ligne : deux heures de taille et 85 kg de pommes valent deux heures
 * et 85 kg, jamais vingt fois. `effectifConcerne` dit combien d'arbres ce
 * jour-là, sans rien multiplier.
 *
 * Module pur, partagé par le serveur et les écrans.
 */
import { ErreurVerger } from './erreur'
import { repereCourt } from './repere'

export interface ArbreCible {
  id: number
  nom: string
  type?: string | null
  espece?: string | null
  variete?: string | null
  rang?: string | null
  place?: number | null
  parcelleGeo?: { nom: string } | null
}

export interface LotCible {
  id: number
  nom: string
  espece: string | null
  variete?: string | null
  effectif: number
  /** Lu là où un lot clos ne doit plus appeler de suivi. */
  closLe?: Date | string | null
  parcelleGeo?: { nom: string } | null
}

export interface LigneCiblee {
  arbre?: ArbreCible | null
  lotArbres?: LotCible | null
  effectifConcerne?: number | null
}

/** Colonnes du lot à lire avec toute récolte ou opération affichée. */
export const SELECT_LOT_CIBLE = {
  id: true, nom: true, espece: true, variete: true, effectif: true, parcelleGeo: { select: { nom: true } },
} as const

export interface CibleVerger {
  genre: 'arbre' | 'lot'
  id: number
  /** « arbre-12 » ou « lot-3 » : un arbre et un lot peuvent porter le même numéro. */
  cle: string
  nom: string
  /** Nom suivi, pour un lot, du nombre d'arbres concernés : « Rang B (20 arbres) ». */
  libelle: string
  espece: string | null
  variete: string | null
  type: string
  /** Arbres concernés : 1 pour un arbre. */
  effectif: number
  parcelle: string | null
  /** Repère de terrain d'un arbre : « B-08 ». */
  repere: string | null
  href: string
}

export const nombreArbres = (n: number) => `${n} ${n > 1 ? 'arbres' : 'arbre'}`
export const hrefLotArbres = (id: number) => `/verger?tab=arbres#lot-${id}`

/** Un lot n'a pas de type : il porte des fruitiers dans tous les écrans du verger. */
export function cibleDe(ligne: LigneCiblee): CibleVerger {
  const { arbre, lotArbres: lot } = ligne
  if (lot) {
    const effectif = ligne.effectifConcerne ?? lot.effectif
    return {
      genre: 'lot', id: lot.id, cle: `lot-${lot.id}`, nom: lot.nom, libelle: `${lot.nom} (${nombreArbres(effectif)})`,
      espece: lot.espece, variete: lot.variete ?? null, type: 'fruitier', effectif, parcelle: lot.parcelleGeo?.nom ?? null, repere: null, href: hrefLotArbres(lot.id),
    }
  }
  if (!arbre) return { genre: 'arbre', id: 0, cle: 'arbre-0', nom: 'Arbre introuvable', libelle: 'Arbre introuvable', espece: null, variete: null, type: 'fruitier', effectif: 1, parcelle: null, repere: null, href: '/verger?tab=arbres' }
  return {
    genre: 'arbre', id: arbre.id, cle: `arbre-${arbre.id}`, nom: arbre.nom, libelle: arbre.nom,
    espece: arbre.espece ?? null, variete: arbre.variete ?? null, type: arbre.type ?? 'fruitier', effectif: 1, parcelle: arbre.parcelleGeo?.nom ?? null, repere: repereCourt(arbre), href: `/verger/${arbre.id}`,
  }
}

/** Référence d'une cible, telle que la base la porte. */
export type RefCible = { arbreId: number; lotArbresId: null } | { arbreId: null; lotArbresId: number }

/** Référence d'une ligne enregistrée : la contrainte de base garantit une cible et une seule. */
export const refCible = (l: { arbreId: number | null; lotArbresId: number | null }): RefCible =>
  l.lotArbresId != null ? { arbreId: null, lotArbresId: l.lotArbresId } : { arbreId: l.arbreId!, lotArbresId: null }

/** Clé d'une ligne de base, sans relire l'arbre ni le lot. */
export function cleCible(l: { arbreId: number | null; lotArbresId: number | null }): string {
  return l.lotArbresId != null ? `lot-${l.lotArbresId}` : `arbre-${l.arbreId}`
}

/**
 * Valeur d'une option de liste : l'identifiant nu pour un arbre (liens et
 * relectures existants), « lot-3 » pour un lot.
 */
export const valeurCible = (l: { arbreId: number | null; lotArbresId: number | null }) =>
  l.lotArbresId != null ? `lot-${l.lotArbresId}` : l.arbreId != null ? String(l.arbreId) : ''

export function lireValeurCible(valeur: string): RefCible | null {
  const lot = /^lot-(\d+)$/.exec(valeur)
  if (lot) return { arbreId: null, lotArbresId: Number(lot[1]) }
  return /^\d+$/.test(valeur) && Number(valeur) > 0 ? { arbreId: Number(valeur), lotArbresId: null } : null
}

const renseigne = (v: unknown) => v !== undefined && v !== null && v !== ''

/** Cible demandée par une requête ; `null` si elle n'en nomme aucune. Deux cibles à la fois sont refusées. */
export function lireRefCible(corps: Record<string, unknown>): RefCible | null {
  const arbre = renseigne(corps.arbreId), lot = renseigne(corps.lotArbresId)
  if (arbre && lot) throw new ErreurVerger('Choisissez un arbre ou un lot d’arbres, pas les deux.', 400, 'lotArbresId')
  if (!arbre && !lot) return null
  const champ = lot ? 'lotArbresId' : 'arbreId'
  const id = Number(corps[champ])
  if (!Number.isInteger(id) || id <= 0) throw new ErreurVerger(lot ? 'Lot d’arbres invalide.' : 'Arbre invalide.', 400, champ)
  return lot ? { arbreId: null, lotArbresId: id } : { arbreId: id, lotArbresId: null }
}

/**
 * Arbres du lot concernés : tout le lot par défaut. `dejaNote` : l'effectif
 * enregistré ce jour-là reste valable même si le lot a perdu des arbres depuis.
 */
export function lireEffectifConcerne(valeur: unknown, effectifLot: number, dejaNote?: number | null): number {
  const refus = motifRefusEffectif(valeur, effectifLot, dejaNote)
  if (refus) throw new ErreurVerger(refus, 400, 'effectifConcerne')
  return renseigne(valeur) ? Number(valeur) : dejaNote ?? effectifLot
}

/**
 * Effectif d'un travail qui devient réalisé : celui du lot ce jour-là. Prévu en
 * janvier sur vingt arbres et fait en mars sur les dix-sept restants, il porte
 * dix-sept au registre.
 */
export const effectifRealise = (prevu: number | null | undefined, effectifLot: number) => Math.min(prevu ?? effectifLot, effectifLot)

/** Champ « Arbres concernés » d'un formulaire : vidé, il ne veut pas dire « tout le lot ». `null` : pas touché. */
export function motifRefusEffectifSaisi(saisi: string | null, effectifLot: number, dejaNote?: number | null): string | null {
  if (saisi === null) return null
  return saisi.trim() === '' ? `Indiquez combien d’arbres du lot sont concernés, de 1 à ${effectifLot}.` : motifRefusEffectif(saisi, effectifLot, dejaNote)
}

/** Même contrôle à l'écran, avant l'envoi. */
export function motifRefusEffectif(valeur: unknown, effectifLot: number, dejaNote?: number | null): string | null {
  if (!renseigne(valeur)) return null
  const n = Number(valeur)
  if (dejaNote != null && n === dejaNote) return null
  return Number.isInteger(n) && n >= 1 && n <= effectifLot ? null : `Le nombre d’arbres concernés va de 1 à ${effectifLot}, l’effectif de ce lot.`
}
