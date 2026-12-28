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
 *
 * L'écran lit ce fichier : la lecture en base vit dans `passage-cueillette.server.ts`.
 */
import { DAR_DEFAUT_LEGAL_JOURS } from '@/lib/phyto/delai-avant-recolte'
import { formatNombre } from '@/lib/format-utils'
import { jourCivilStocke, jourEnLettres } from '@/lib/jour-civil'
import { nombreArbres } from './cible'
import type { TraitementJuge } from './dar'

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
