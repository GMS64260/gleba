/**
 * Cultures qui se disputent une planche, sur leurs dates réelles et toutes saisons confondues.
 *
 * QA cmy7tbq7l (2026-12-28) : la vue « par planches » comparait des numéros de semaine, et les
 * seules cultures de l'année affichée. Un ail planté en novembre 2026 et récolté en août 2027
 * y laissait passer un haricot semé en avril 2027 sur la même planche.
 */
import type { Prisma } from '@prisma/client'
import { dateSemaineChrono } from '@/lib/assistant-helpers'
import { debutOccupation, estVivaceEnPlace, finDeCycle, type CycleCulture } from './fenetre-recolte'

const JOUR = 86_400_000
/** En deçà de deux semaines, deux cultures se relaient : la suivante arrive avant que l'autre soit arrachée. */
const RELAIS = 14 * JOUR

export interface Occupation {
  id: string | number
  especeId: string | null
  nom: string | null
  saison: number | null
  du: Date
  /** Nulle : vivace en place, sans fin de cycle. */
  au: Date | null
  /** Longueur cultivée (m) ; nulle : toute la planche. */
  longueur: number | null
}

/** Période d'occupation d'une culture ; `null` quand ses dates ne permettent pas de conclure. */
export function periodeOccupee(c: CycleCulture): { du: Date; au: Date | null } | null {
  const du = debutOccupation(c)
  if (!du) return null
  if (estVivaceEnPlace(c)) return { du, au: null }
  const au = finDeCycle(c)
  return au && au >= du ? { du, au } : null
}

const fin = (o: Pick<Occupation, 'au'>) => o.au?.getTime() ?? Infinity

/**
 * Pour chaque culture d'une planche, celles qui l'occupent en même temps sans lui laisser la place.
 * Deux cultures qui se partagent la longueur de la planche ne se gênent pas.
 */
export function chevauchementsPlanche(occupations: readonly Occupation[], longueurPlanche: number | null): Map<Occupation['id'], Occupation[]> {
  const longueur = (longueurPlanche ?? 0) > 0 ? longueurPlanche! : null
  const taille = (o: Occupation) => ((o.longueur ?? 0) > 0 ? o.longueur! : longueur ?? 0)
  const resultat = new Map<Occupation['id'], Occupation[]>()
  for (const a of occupations) {
    const voisines = occupations.filter((b) => b.id !== a.id && Math.min(fin(a), fin(b)) - Math.max(a.du.getTime(), b.du.getTime()) >= RELAIS)
    const genantes = new Set(longueur === null ? voisines : [])
    if (longueur !== null) for (const t of [a.du, ...voisines.map((v) => v.du).filter((d) => d > a.du)]) {
      const presentes = voisines.filter((v) => v.du <= t && t.getTime() < fin(v))
      if (taille(a) + presentes.reduce((n, v) => n + taille(v), 0) > longueur + 0.01) presentes.forEach((v) => genantes.add(v))
    }
    if (genantes.size) resultat.set(a.id, [...genantes].sort((x, y) => x.du.getTime() - y.du.getTime()))
  }
  return resultat
}

/** Ligne de la vue annuelle, telle que `getCulturesPrevues` la rend. */
export interface LigneSaison {
  plancheRef?: string | null
  plancheLongueur: number | null
  cultureId: number | null
  especeId: string | null
  semaineSemis: number | null
  semainePlantation: number | null
  semaineRecolte: number | null
}

/** Dates de la culture, complétées par les semaines affichées (celles de l'itinéraire) quand elles manquent. */
function completer(c: CycleCulture, ligne: LigneSaison, annee: number): CycleCulture {
  const semaine = ligne.semainePlantation ?? ligne.semaineSemis
  const du = debutOccupation(c) ?? (semaine ? dateSemaineChrono(annee, semaine) : null)
  let recolte = c.dateRecolte ?? (ligne.semaineRecolte ? dateSemaineChrono(annee, ligne.semaineRecolte) : null)
  if (!c.dateRecolte && ligne.semaineRecolte && du && recolte && recolte < du) recolte = dateSemaineChrono(annee + 1, ligne.semaineRecolte)
  return { ...c, dateSemis: null, datePlantation: du, dateRecolte: recolte }
}

/**
 * Chevauchements de chaque ligne de la saison, avec les cultures de toutes les saisons encore en
 * place. Une culture marquée terminée a rendu sa planche, comme à la création d'une culture.
 */
export async function chargerChevauchementsSaison<L extends LigneSaison>(
  db: Pick<Prisma.TransactionClient, 'culture'>,
  userId: string,
  annee: number,
  lignes: readonly L[],
  cyclesSuggeres: ReadonlyMap<L, CycleCulture>,
): Promise<Map<L, Occupation[]>> {
  const parPlanche = new Map<string, { longueur: number | null; occupations: Occupation[] }>()
  for (const l of lignes) if (l.plancheRef) parPlanche.set(l.plancheRef, { longueur: l.plancheLongueur, occupations: [] })
  const cultures = parPlanche.size
    ? await db.culture.findMany({
      where: { userId, plancheId: { in: [...parPlanche.keys()] }, terminee: null },
      select: { id: true, plancheId: true, annee: true, longueur: true, especeId: true, dateSemis: true, datePlantation: true, dateRecolte: true, finRecolte: true, terminee: true, espece: { select: { nom: true, vivace: true } } },
    })
    : []
  const ligneParCulture = new Map(lignes.flatMap((l) => (l.cultureId ? [[l.cultureId, l] as const] : [])))
  for (const c of cultures) {
    const ligne = ligneParCulture.get(c.id)
    const periode = periodeOccupee(ligne ? completer(c, ligne, annee) : c)
    if (periode) parPlanche.get(c.plancheId!)!.occupations.push({ id: c.id, especeId: c.especeId, nom: c.espece?.nom ?? null, saison: c.annee, longueur: c.longueur, ...periode })
  }
  const cle = new Map<L, Occupation['id']>()
  lignes.forEach((l, i) => {
    if (l.cultureId) { cle.set(l, l.cultureId); return }
    const cycle = cyclesSuggeres.get(l), periode = cycle && periodeOccupee(cycle)
    if (!l.plancheRef || !periode) return
    cle.set(l, `suggestion-${i}`)
    parPlanche.get(l.plancheRef)!.occupations.push({ id: `suggestion-${i}`, especeId: l.especeId, nom: null, saison: annee, longueur: null, ...periode })
  })
  const chevauchements = new Map([...parPlanche.values()].flatMap((p) => [...chevauchementsPlanche(p.occupations, p.longueur)]))
  return new Map(lignes.flatMap((l) => { const g = chevauchements.get(cle.get(l) ?? ''); return g ? [[l, g] as const] : [] }))
}
