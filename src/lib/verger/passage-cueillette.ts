/**
 * Où cueillir un jour donné (évolution du 2026-12-27) : les délais avant récolte
 * se lisaient à la pesée ou à la vente, donc après la cueillette. Même règle et
 * mêmes traitements que la vente (`jugerTraitementsFruits`), interrogés pour un
 * jour de passage sur chaque lot et chaque arbre fruitier en place.
 *
 * Trois états : à laisser (un délai court encore), à vérifier (un délai n'est pas
 * renseigné), aucun délai connu. L'inconnu ne passe jamais pour libre. Un travail
 * seulement prévu n'a rien laissé sur les fruits : il ne compte pas. Rien n'est
 * enregistré, tout se relit : corriger un traitement corrige la liste.
 */
import type { Prisma } from '@prisma/client'
import { DAR_DEFAUT_LEGAL_JOURS } from '@/lib/phyto/delai-avant-recolte'
import { formatNombre } from '@/lib/format-utils'
import { jourCivilStocke, jourEnLettres } from '@/lib/jour-civil'
import { filtreArbresVivants } from './arbres-vivants'
import { hrefLotArbres, nombreArbres } from './cible'
import { jugerTraitementsFruits, jugerTraitementsSansLieu, type TraitementJuge } from './dar'
import { LOT_EN_PLACE } from './lot-clos'
import { repereCourt } from './repere'
import { TYPES_ARBRE_FRUITIERS } from './types-arbre'

export const ETATS_CUEILLETTE = ['laisser', 'verifier', 'sans_delai'] as const
export type EtatCueillette = (typeof ETATS_CUEILLETTE)[number]

export interface TraitementCueillette {
  etat: 'laisser' | 'verifier'
  /** « Bouillie bordelaise du 3 janvier » */
  nom: string
  explication: string
  /** Jour où son délai est passé. */
  des: string | null
  /** Une fois ce jour passé, il reste à lire l'étiquette : l'inconnu ne devient jamais libre tout seul. */
  puisVerifier: boolean
  /** « 12 arbres sur 40, sans dire lesquels » : tout le lot attend. */
  portee: string | null
  /** Où corriger le traitement. */
  href: string
}
export interface GroupeCueillette {
  cle: string
  nom: string
  espece: string | null
  variete: string | null
  /** Arbres du groupe, dans l'ordre de passage ; vide pour un lot. */
  arbres: { id: number; nom: string; repere: string | null }[]
  effectif: number
  href: string | null
  etat: EtatCueillette
  /** Date la plus contraignante. */
  des: string | null
  /** Ce jour-là, il restera quelque chose à vérifier avant de cueillir. */
  puisVerifier: boolean
  traitements: TraitementCueillette[]
}
export interface PassageCueillette {
  jour: string
  /** Traitements faits sans lieu noté : ils peuvent concerner n'importe quel arbre. */
  sansLieu: TraitementCueillette[]
  parcelles: { id: string | null; nom: string; groupes: GroupeCueillette[] }[]
  /** Arbres par état. */
  total: Record<EtatCueillette, number>
}

type Db = Pick<Prisma.TransactionClient, 'arbre' | 'lotArbres' | 'observationSante' | 'intervention' | 'operationArbre'>

const LIEUX: Record<TraitementJuge['source'], string> = { operation: '/verger?tab=operations', observation: '/verger?tab=sante', intervention: '/interventions' }
const jours = (n: number) => `${n} jour${n > 1 ? 's' : ''}`
const lettres = (iso: string) => jourEnLettres(iso, { day: 'numeric', month: 'long' })
const finDuDelai = (t: TraitementJuge, n: number) => lettres(new Date(Date.parse(jourCivilStocke(t.date)!) + n * 86_400_000).toISOString().slice(0, 10))

function expliquer(t: TraitementJuge): string {
  if (t.dar.etat === 'connu') {
    if (t.verdict.niveau === 'bloquant' || t.nature === 'sans_produit') return `Délai de ${jours(t.dar.jours)}, terminé le ${finDuDelai(t, t.dar.jours)}.`
    return `Délai noté de ${jours(t.dar.jours)}, plus court que les ${DAR_DEFAUT_LEGAL_JOURS} jours habituels : vérifiez l’étiquette.`
  }
  const catalogue = t.dar.indicatifJours ? ` Le catalogue indique ${jours(t.dar.indicatifJours)}, sans garantie.` : ''
  return t.verdict.niveau === 'bloquant'
    ? `Délai non renseigné : ${DAR_DEFAUT_LEGAL_JOURS} jours au moins. À partir du ${finDuDelai(t, DAR_DEFAUT_LEGAL_JOURS)}, vérifiez l’étiquette.${catalogue}`
    : `Délai non renseigné : lisez l’étiquette, puis notez-le sur le traitement.${catalogue}`
}

/** Ce qu'un traitement oppose à la cueillette ; `null` s'il n'oppose plus rien. */
export function lireTraitement(t: TraitementJuge, effectifLot: number | null): TraitementCueillette | null {
  const le = `le ${lettres(jourCivilStocke(t.date)!)}`, href = LIEUX[t.source]
  const aVerifier = { etat: 'verifier' as const, des: null, puisVerifier: true, portee: null, href }
  if (t.verdict.niveau === 'rien') return t.gesteAPreciser && !t.voisin
    ? { ...aVerifier, nom: `« ${t.gesteAPreciser} », ${le}`, explication: 'Noté sans méthode ni produit : si un produit a été appliqué, complétez l’observation.' } : null
  const nom = `${t.produit?.trim() || 'Traitement sans produit nommé'}, ${le}`
  if (t.voisin) {
    const surface = t.voisin.surfaceHa ? `${formatNombre(t.voisin.surfaceHa, 2)} ha de cette parcelle` : 'cette parcelle'
    return { ...aVerifier, nom, explication: `Noté sur ${t.voisin.nom ? `« ${t.voisin.nom} »` : 'un autre arbre'}, appliqué sur ${surface} : vérifiez si ces arbres l’ont reçu. ${expliquer(t)}` }
  }
  const des = t.verdict.niveau === 'bloquant' ? t.verdict.traitement.finDelai : null
  const partiel = t.effectifConcerne === null ? null
    : t.dansSonLot ? `Traité sur ${nombreArbres(t.effectifConcerne)} de son ancien lot, sans dire lesquels.`
      : effectifLot != null && t.effectifConcerne < effectifLot ? `Traité sur ${nombreArbres(t.effectifConcerne)} sur ${effectifLot}, sans dire lesquels : laissez tout le lot.` : null
  return {
    etat: des ? 'laisser' : 'verifier', nom, explication: expliquer(t), des,
    puisVerifier: !des || t.dar.etat !== 'connu' || (t.nature === 'amm' && t.dar.jours < DAR_DEFAUT_LEGAL_JOURS), portee: partiel, href,
  }
}

/** État d'une cible : le plus sévère de ses traitements, et la date la plus lointaine. */
export function resumer(traitements: TraitementCueillette[]): Pick<GroupeCueillette, 'etat' | 'des' | 'puisVerifier' | 'traitements'> {
  const tries = [...traitements].sort((a, b) => (b.des ?? '').localeCompare(a.des ?? ''))
  return { etat: tries.some((t) => t.etat === 'laisser') ? 'laisser' : tries.length ? 'verifier' : 'sans_delai', des: tries[0]?.des ?? null, puisVerifier: tries.some((t) => t.puisVerifier), traitements: tries }
}

export async function chargerPassageCueillette(db: Db, userId: string, jour: string): Promise<PassageCueillette> {
  const [arbres, lots] = await Promise.all([
    db.arbre.findMany({
      where: { AND: [filtreArbresVivants(userId), { type: { in: [...TYPES_ARBRE_FRUITIERS] } }] },
      select: { id: true, nom: true, espece: true, variete: true, rang: true, place: true, parcelleGeoId: true, parcelleGeo: { select: { nom: true } } },
      orderBy: [{ rang: 'asc' }, { place: 'asc' }, { nom: 'asc' }, { id: 'asc' }],
    }),
    db.lotArbres.findMany({
      where: { userId, ...LOT_EN_PLACE, effectif: { gt: 0 } },
      select: { id: true, nom: true, espece: true, variete: true, effectif: true, parcelleGeoId: true, parcelleGeo: { select: { nom: true } } },
      orderBy: [{ nom: 'asc' }, { id: 'asc' }],
    }),
  ])
  const date = new Date(`${jour}T12:00:00`)
  // Un arbre et un lot peuvent porter le même numéro : les lots sont jugés sous un numéro négatif.
  const [juges, perdus] = await Promise.all([jugerTraitementsFruits(db, userId, [
    ...arbres.map((a) => ({ id: a.id, arbreId: a.id, lotArbresId: null, parcelleId: a.parcelleGeoId, date })),
    ...lots.map((l) => ({ id: -l.id, arbreId: null, lotArbresId: l.id, parcelleId: l.parcelleGeoId, date })),
  ], { voisins: true }), jugerTraitementsSansLieu(db, userId, date)])
  const lire = (id: number, effectif: number | null) => resumer((juges.get(id) ?? []).flatMap((t) => lireTraitement(t, effectif) ?? []))

  const parcelles = new Map<string, PassageCueillette['parcelles'][number]>()
  const parcelle = (id: string | null, nom?: string) => {
    const cle = id ?? ''
    if (!parcelles.has(cle)) parcelles.set(cle, { id, nom: nom ?? 'Sans parcelle', groupes: [] })
    return parcelles.get(cle)!
  }
  const total: PassageCueillette['total'] = { laisser: 0, verifier: 0, sans_delai: 0 }
  for (const l of lots) {
    const vu = lire(-l.id, l.effectif)
    total[vu.etat] += l.effectif
    parcelle(l.parcelleGeoId, l.parcelleGeo.nom).groupes.push({ cle: `lot-${l.id}`, nom: l.nom, espece: l.espece, variete: l.variete, arbres: [], effectif: l.effectif, href: hrefLotArbres(l.id), ...vu })
  }
  // Les arbres de même variété, soumis aux mêmes traitements, se cueillent ou s'attendent ensemble.
  const groupes = new Map<string, GroupeCueillette>()
  for (const a of arbres) {
    const vu = lire(a.id, null)
    total[vu.etat]++
    const cle = JSON.stringify([a.parcelleGeoId, a.espece, a.variete, vu.traitements])
    let groupe = groupes.get(cle)
    if (!groupe) {
      groupe = { cle: `arbre-${a.id}`, nom: [a.espece, a.variete].filter(Boolean).join(' ') || 'Espèce non renseignée', espece: a.espece, variete: a.variete, arbres: [], effectif: 0, href: null, ...vu }
      groupes.set(cle, groupe)
      parcelle(a.parcelleGeoId, a.parcelleGeo?.nom).groupes.push(groupe)
    }
    groupe.arbres.push({ id: a.id, nom: a.nom, repere: repereCourt(a) })
    groupe.effectif++
  }
  const rang = (g: GroupeCueillette) => ETATS_CUEILLETTE.indexOf(g.etat)
  for (const p of parcelles.values()) p.groupes.sort((a, b) => rang(a) - rang(b) || a.nom.localeCompare(b.nom, 'fr'))
  const sansLieu = perdus.flatMap((t) => { const lu = lireTraitement(t, null); return lu ? [{ ...lu, portee: t.localisation ? `Lieu noté : ${t.localisation}.` : null }] : [] })
  return { jour, total, sansLieu, parcelles: [...parcelles.values()].sort((a, b) => Number(!a.id) - Number(!b.id) || a.nom.localeCompare(b.nom, 'fr')) }
}
