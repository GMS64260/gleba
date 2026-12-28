/**
 * Greffes d'un arbre : une fiche par tentative, sur une branche ou un point de
 * greffe. Une nouvelle tentative garde l'ancienne ; la variété de l'arbre n'est
 * jamais remplacée par celle du greffon. Module pur.
 */
import { jourCivilStocke } from '@/lib/jour-civil'

export const METHODES_GREFFE = ['En fente', 'En couronne', 'Anglaise', 'Anglaise compliquée', 'En écusson', 'Chip-budding', 'De côté', 'En pont', 'Sur table', 'Autre'] as const

export const RESULTATS_GREFFE = [
  { value: 'a_controler', label: 'Reprise à contrôler' },
  { value: 'reussie', label: 'Réussie' },
  { value: 'partielle', label: 'Partielle' },
  { value: 'echouee', label: 'Échouée' },
] as const
export type ResultatGreffe = (typeof RESULTATS_GREFFE)[number]['value']
export const libelleResultatGreffe = (r: string) => RESULTATS_GREFFE.find((x) => x.value === r)?.label ?? r
export const estResultatGreffe = (r: unknown): r is ResultatGreffe => RESULTATS_GREFFE.some((x) => x.value === r)

/** Six semaines : le délai où une greffe de printemps montre si elle a pris. */
export const DELAI_CONTROLE_JOURS = 42
export function controleConseille(dateIso: string): string {
  const d = new Date(`${dateIso}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() + DELAI_CONTROLE_JOURS)
  return d.toISOString().slice(0, 10)
}

interface GreffeLue { id: number; date: Date | string; emplacement: string | null; varieteGreffon: string; resultat: string; precedenteId: number | null }

/**
 * Chronologie par point de greffe : les tentatives qui se suivent restent
 * ensemble, la dernière d'abord ; les branches, de la plus récemment greffée à
 * la plus ancienne.
 */
export function chronologieGreffes<G extends GreffeLue>(greffes: readonly G[]): G[][] {
  const parId = new Map(greffes.map((g) => [g.id, g]))
  const racine = (g: G): number => {
    const vues = new Set<number>()
    let courante = g
    while (courante.precedenteId !== null && parId.has(courante.precedenteId) && !vues.has(courante.id)) {
      vues.add(courante.id)
      courante = parId.get(courante.precedenteId)!
    }
    return courante.id
  }
  const suites = new Map<number, G[]>()
  for (const g of greffes) suites.set(racine(g), [...(suites.get(racine(g)) ?? []), g])
  const recente = (a: G, b: G) => (jourCivilStocke(b.date) ?? '').localeCompare(jourCivilStocke(a.date) ?? '') || b.id - a.id
  return [...suites.values()].map((s) => s.sort(recente)).sort((a, b) => recente(a[0], b[0]))
}

/** « Regreffer » se propose sur la dernière tentative d'une branche, si elle n'a pas pris. */
export const peutRegreffer = (g: Pick<GreffeLue, 'resultat'>) => g.resultat === 'echouee' || g.resultat === 'partielle'
