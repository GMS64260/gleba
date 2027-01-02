/** Semaines des récoltes attendues, face aux commandes (#14). Le calcul du disponible : `disponible.ts`. Module PUR. */
import type { UniteQuantite } from '@/lib/recolte/projection'

/** Semaine désignée par son lundi, « AAAA-MM-JJ ». */
export type Lundi = string

export type Quantite = { especeId: string; unite: UniteQuantite; quantite: number }
/** `debut` : jour prévu d'une récolte pas encore commencée. Avant ce jour, elle ne sert aucune livraison. */
export type Apport = Quantite & { lundi: Lundi; debut?: string | null }

const JOUR_MS = 86_400_000

export function lundiDe(jour: string): Lundi {
  const date = new Date(`${jour}T00:00:00Z`)
  return new Date(date.getTime() - ((date.getUTCDay() + 6) % 7) * JOUR_MS).toISOString().slice(0, 10)
}

/** Lundi de la semaine ISO `semaine` de l'année ISO `annee` (la semaine 1 contient le 4 janvier). */
export function lundiDeSemaineIso(annee: number, semaine: number): Lundi {
  const premier = Date.parse(`${lundiDe(`${annee}-01-04`)}T00:00:00Z`)
  return new Date(premier + (semaine - 1) * 7 * JOUR_MS).toISOString().slice(0, 10)
}

/** Année ISO d'une semaine : celle de son jeudi. */
export const anneeIso = (lundi: Lundi): number =>
  new Date(Date.parse(`${lundi}T00:00:00Z`) + 3 * JOUR_MS).getUTCFullYear()

/**
 * Une récolte étalée (tomates de juillet à septembre) se répartit à parts égales
 * entre ses semaines : rangée d'un bloc dans la première, elle promettait en
 * juillet ce qui ne se cueille qu'en septembre. `fin` : dernier jour de récolte.
 */
export function etalerRecolte(recolte: Apport, fin: string | null): Apport[] {
  const debut = Date.parse(`${recolte.lundi}T00:00:00Z`)
  const semaines = fin ? Math.round((Date.parse(`${lundiDe(fin)}T00:00:00Z`) - debut) / (7 * JOUR_MS)) + 1 : 1
  // Une fin saisie avant le début, ou des années plus tard, ne répartit rien.
  if (semaines <= 1 || semaines > 104) return [recolte]
  return Array.from({ length: semaines }, (_, i) => ({
    ...recolte,
    quantite: recolte.quantite / semaines,
    lundi: new Date(debut + i * 7 * JOUR_MS).toISOString().slice(0, 10),
  }))
}
