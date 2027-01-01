/**
 * Prévision de récolte d'une culture créée (revue du 2026-12-19).
 *
 * - Reste à récolter : la première pesée ne fait plus disparaître la
 *   prévision. Tant que la culture est en récolte (non terminée, fenêtre de
 *   récolte encore ouverte), il reste le prévu moins le réalisé cumulé. Une
 *   fois la fenêtre passée, plus rien n'est attendu : une culture qu'on a
 *   oublié de terminer ne laisse pas un reste fantôme dans un mois révolu.
 * - Planche partagée : des cultures SIMULTANÉES sans longueur propre se
 *   partagent la surface de la planche ; des cultures SUCCESSIVES gardent
 *   chacune la planche entière.
 */
import type { Prisma } from '@prisma/client'
import { debutOccupation, estVivaceEnPlace, finDeCycle, type CycleCulture } from '@/lib/cultures/fenetre-recolte'
import { surfaceCultureM2 } from '@/lib/culture-surface'
import type { UniteQuantite } from '@/lib/recolte/projection'

type Realise = { quantite: number; unite: string | null }
type Db = Pick<Prisma.TransactionClient, 'recolte' | 'culture'>

/** Récolté cumulé de chaque culture, toutes années confondues, par unité. */
export async function chargerRealisesParCulture(db: Pick<Db, 'recolte'>, userId: string, cultureIds: number[]): Promise<Map<number, Realise[]>> {
  const realises = new Map<number, Realise[]>()
  if (!cultureIds.length) return realises
  const sommes = await db.recolte.groupBy({ by: ['cultureId', 'unite'], where: { userId, cultureId: { in: cultureIds } }, _sum: { quantite: true } })
  for (const s of sommes) {
    if (s.cultureId == null) continue
    realises.set(s.cultureId, [...(realises.get(s.cultureId) ?? []), { quantite: s._sum.quantite ?? 0, unite: s.unite }])
  }
  return realises
}

/** Prévu moins réalisé dans la MÊME unité (sans unité = kg), jamais négatif. */
export function resteARecolter(prevu: { quantite: number; unite: UniteQuantite }, realises: Realise[]): number {
  const fait = realises.filter((r) => (r.unite ?? 'kg') === prevu.unite).reduce((n, r) => n + r.quantite, 0)
  return Math.max(0, prevu.quantite - fait)
}

const jourLocal = (d: Date) => d.getFullYear() * 10_000 + d.getMonth() * 100 + d.getDate()

/**
 * Où ranger le reste d'une récolte commencée : aujourd'hui, tant que sa
 * fenêtre de récolte est ouverte (jour de fin compris). `null` sans fin de
 * fenêtre saisie ou une fois la fenêtre passée : rien ne dit qu'il reste
 * quelque chose à récolter.
 */
export function dateDuReste(c: { dateRecolte: Date | null; finRecolte: Date | null }, maintenant: Date): Date | null {
  if (!c.dateRecolte || !c.finRecolte) return null
  if (jourLocal(maintenant) > jourLocal(c.finRecolte)) return null
  return maintenant > c.dateRecolte ? maintenant : c.dateRecolte
}

export type OccupantPlanche = CycleCulture & { id: number; plancheId: string | null; longueur: number | null; annee?: number | null; especeId?: string; termineeLe?: Date | null }
type PlancheMesuree = { surface?: number | null; largeur?: number | null; longueur?: number | null } | null

/** Toutes les cultures des planches demandées, par planche. */
export async function chargerOccupantsPlanches(db: Pick<Db, 'culture'>, userId: string, plancheIds: string[]): Promise<Map<string, OccupantPlanche[]>> {
  const parPlanche = new Map<string, OccupantPlanche[]>()
  const ids = [...new Set(plancheIds)]
  if (!ids.length) return parPlanche
  const cultures = await db.culture.findMany({
    where: { userId, plancheId: { in: ids } },
    select: { id: true, plancheId: true, longueur: true, annee: true, especeId: true, termineeLe: true, dateSemis: true, datePlantation: true, dateRecolte: true, finRecolte: true, terminee: true, espece: { select: { vivace: true } } },
  })
  for (const c of cultures) if (c.plancheId) parPlanche.set(c.plancheId, [...(parPlanche.get(c.plancheId) ?? []), c])
  return parPlanche
}

const JOUR = 86_400_000
/** En deçà, deux cultures se relaient sur la planche : la suivante se plante avant que l'autre soit arrachée. */
const CHEVAUCHEMENT_MIN = 14 * JOUR
/** Fin d'une vivace en place, pour comparer des durées. */
const SANS_FIN = Date.UTC(9999, 0, 1)

/**
 * Deux cycles partagent-ils vraiment la planche ? Un recouvrement de quelques
 * jours est un relais, pas un partage : il réduisait de moitié la surface des
 * deux cultures (revue du 2026-12-28). Il compte à partir de deux semaines,
 * ou de la moitié du cycle le plus court.
 */
function partagentLaPlanche(a: { debut: Date; fin: Date | null }, b: { debut: Date; fin: Date | null }): boolean {
  const fin = (i: { fin: Date | null }) => i.fin?.getTime() ?? SANS_FIN
  const commun = Math.min(fin(a), fin(b)) - Math.max(a.debut.getTime(), b.debut.getTime())
  const court = Math.min(fin(a) - a.debut.getTime(), fin(b) - b.debut.getTime())
  return commun > 0 && commun >= Math.min(CHEVAUCHEMENT_MIN, court / 2)
}

const aSaLongueur = (c: { longueur: number | null }, planche: PlancheMesuree) => (c.longueur ?? 0) > 0 && (planche?.largeur ?? 0) > 0
/** Intervalle d'occupation ; `fin` nulle = vivace en place ; `null` = dates insuffisantes. */
function intervalle(c: CycleCulture): { debut: Date; fin: Date | null } | null {
  const debut = debutOccupation(c) ?? (c.dateRecolte ? new Date(c.dateRecolte) : null)
  if (!debut) return null
  if (estVivaceEnPlace(c)) return { debut, fin: null }
  const fin = finDeCycle(c)
  return fin ? { debut, fin } : null
}

/**
 * Surface retenue pour la prévision d'une culture.
 *
 * Avec une longueur propre : largeur × longueur, comme partout. Sans : la
 * surface de la planche, moins celle des cultures à longueur propre présentes
 * au même moment, partagée entre les cultures sans longueur présentes au même
 * moment. Le moment le plus chargé de son cycle fait foi.
 *
 * « Au même moment » : cycles qui se recouvrent vraiment (voir
 * `partagentLaPlanche` : quelques jours de relais sont une succession). Quand les dates de
 * l'une des deux ne permettent pas de conclure, la voisine ne compte que si
 * elle n'est pas terminée ET du même millésime : une vieille culture sans
 * dates, jamais terminée, ne réduit pas les prévisions des années suivantes.
 */
export function surfacePrevisionCulture(c: OccupantPlanche & { planche: PlancheMesuree }, occupants: OccupantPlanche[]): number {
  const entiere = surfaceCultureM2({ longueur: c.longueur, planche: c.planche })
  if (aSaLongueur(c, c.planche) || entiere <= 0) return entiere
  const mien = intervalle(c)
  const voisines = occupants.filter((o) => {
    if (o.id === c.id) return false
    const i = intervalle(o)
    return !mien || !i || partagentLaPlanche(mien, i)
  })
  if (!voisines.length) return entiere
  const presente = (o: OccupantPlanche, t: Date): boolean => {
    const i = intervalle(o)
    if (!mien || !i) return !o.terminee && o.annee != null && o.annee === c.annee
    return i.debut <= t && (i.fin === null || t < i.fin)
  }
  const instants = mien
    ? [mien.debut, ...voisines.flatMap((o) => { const i = intervalle(o); return i && i.debut > mien.debut && (mien.fin === null || i.debut < mien.fin) ? [i.debut] : [] })]
    : [new Date(0)]
  let retenue = entiere
  for (const t of instants) {
    const presentes = voisines.filter((o) => presente(o, t))
    const propres = presentes.filter((o) => aSaLongueur(o, c.planche)).reduce((n, o) => n + surfaceCultureM2({ longueur: o.longueur, planche: c.planche }), 0)
    const sansLongueur = 1 + presentes.filter((o) => !aSaLongueur(o, c.planche)).length
    retenue = Math.min(retenue, Math.max(0, entiere - propres) / sansLongueur)
  }
  return retenue
}

/**
 * Surface qu'une culture a occupée en moyenne pendant son cycle, pour ses coûts
 * et son rendement. Le moment le plus chargé, juste pour une prévision
 * prudente, faisait doubler le rendement d'une culture qui n'a eu sa voisine
 * que le temps d'un relais (revue du 2026-12-28). `periode` borne une vivace à
 * l'exercice. Sans dates suffisantes, la surface de prévision est retenue.
 */
export function surfaceOccupeeCulture(c: OccupantPlanche & { planche: PlancheMesuree }, occupants: OccupantPlanche[], periode?: { debut: Date; fin: Date }): number {
  const entiere = surfaceCultureM2({ longueur: c.longueur, planche: c.planche })
  if (aSaLongueur(c, c.planche) || entiere <= 0) return entiere
  const mien = intervalle(c)
  const voisines = occupants.filter((o) => o.id !== c.id).map((o) => ({ o, i: intervalle(o) }))
  if (!voisines.length) return entiere
  if (!mien || voisines.some(({ i }) => !i)) return surfacePrevisionCulture(c, occupants)
  const debut = mien.fin === null && periode ? Math.max(mien.debut.getTime(), periode.debut.getTime()) : mien.debut.getTime()
  const fin = mien.fin?.getTime() ?? periode?.fin.getTime() ?? 0
  if (fin <= debut) return surfacePrevisionCulture(c, occupants)
  const partagees = voisines.flatMap(({ o, i }) => (i && partagentLaPlanche(mien, i) ? [{ o, debut: i.debut.getTime(), fin: i.fin?.getTime() ?? SANS_FIN }] : []))
  const coupes = [...new Set([debut, fin, ...partagees.flatMap((p) => [p.debut, p.fin]).filter((t) => t > debut && t < fin)])].sort((a, b) => a - b)
  let cumul = 0
  for (let n = 0; n + 1 < coupes.length; n++) {
    const presentes = partagees.filter((p) => p.debut <= coupes[n] && p.fin > coupes[n]).map((p) => p.o)
    const propres = presentes.filter((o) => aSaLongueur(o, c.planche)).reduce((m, o) => m + surfaceCultureM2({ longueur: o.longueur, planche: c.planche }), 0)
    const sansLongueur = 1 + presentes.filter((o) => !aSaLongueur(o, c.planche)).length
    cumul += (Math.max(0, entiere - propres) / sansLongueur) * (coupes[n + 1] - coupes[n])
  }
  return cumul / (fin - debut)
}
