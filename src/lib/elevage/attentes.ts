/**
 * Consolidation des délais d'attente (remise en vente lait / viande).
 *
 * Un « traitement » est souvent plusieurs injections (mêmes produit + animal,
 * sur quelques jours). Réglementairement, le délai d'attente court à partir de
 * la DERNIÈRE injection. Historiquement chaque ligne de soin portait sa propre
 * fenêtre → deux défauts remontés par la QA (2026-07-24) :
 *   - #2 : la fenêtre était ancrée sur la 1re injection (lait rendu vendable
 *     trop tôt — risque sanitaire) ;
 *   - #9 : chaque ligne émettait sa propre échéance → doublons dans
 *     « Prochaines échéances » et compteur d'urgences gonflé.
 *
 * On regroupe donc les soins par (cible, produit) et on ancre la fenêtre sur la
 * DERNIÈRE injection du traitement — administrée OU planifiée, à condition que
 * le traitement ait déjà commencé (≥ 1 injection faite). Une seule échéance par
 * traitement. Helper partagé par /api/elevage/attentes et /api/elevage/agenda.
 */

import { jourCivilStocke } from '@/lib/jour-civil'
import { derniereInjectionActive, type InjectionEtat } from '@/lib/elevage/injections'

export interface SoinAttenteRow {
  id: number
  animalId: number | null
  lotId: number | null
  type: string
  produit: string | null
  produitId: string | null
  date: Date
  datePrevue: Date | null
  fait: boolean
  tempsAttenteLaitJ: number | null
  tempsAttenteViandeJ: number | null
  tempsAttenteOeufsJ?: number | null
  nbInjections: number | null
  intervalleInjectionsHeures: number | null
  /** Injections réellement saisies du protocole : elles priment sur le calendrier théorique. */
  injections?: InjectionEtat[]
  /** Libellés pré-résolus (côté requête) pour éviter un 2ᵉ round-trip. */
  cibleLabel: string
  cibleNom: string | null
  traitementLabel: string
}

export type CibleType = 'animal' | 'lot' | 'global'

export interface AttenteConsolidee {
  key: string
  soinIds: number[]
  cible: { type: CibleType; id: number | null; label: string; nom: string | null }
  traitement: string
  /** Date de la dernière injection (ancre de la fenêtre). */
  derniereInjection: Date
  /** Fin d'attente lait (dernière injection + délai lait), ou null. */
  finAttenteLait: Date | null
  /** Fin d'attente viande (dernière injection + délai viande), ou null. */
  finAttenteViande: Date | null
  /**
   * Fin d'attente œufs (QA 2026-07-30). Les volailles ont un délai de retrait
   * sur les œufs, que le modèle ne portait pas : la matrice AMM déclinait un
   * délai « lait » sur des pondeuses.
   */
  finAttenteOeufs: Date | null
}

function floorDayUTC(d: Date): Date {
  const x = new Date(d)
  x.setUTCHours(0, 0, 0, 0)
  return x
}

/**
 * Minuit UTC du jour civil d'une date : jour saisi d'une date sans heure, jour
 * local (Europe/Paris en production) d'une date horodatée. Même règle que
 * l'écartement des collectes de lait (`jourCivilAttente`).
 */
export function jourCivilReference(d: Date): Date {
  const jour = jourCivilStocke(d)
  return jour ? new Date(`${jour}T00:00:00.000Z`) : floorDayUTC(d)
}

function addDays(d: Date, days: number): Date {
  const x = new Date(d)
  x.setUTCDate(x.getUTCDate() + days)
  return x
}

/**
 * Date effective de la dernière injection d'une ligne.
 *
 * FB-J1F5VX : les injections saisies font foi, comme pour la fin d'attente
 * stockée sur le soin (`fenetresAttenteDepuisInjections`). Le calendrier
 * théorique (date du soin + (nbInjections − 1) × intervalle) ignorait une
 * injection faite en retard : le tableau de bord annonçait la remise en vente
 * plus tôt que la fiche du soin et que les gardes de vente. Il ne reste que le
 * repli des soins sans ligne d'injection.
 */
function derniereInjectionLigne(s: SoinAttenteRow): Date {
  const reelle = s.injections?.length ? derniereInjectionActive(s.injections) : null
  if (reelle) return reelle
  const base = s.fait ? s.date : s.datePrevue ?? s.date
  const n = s.nbInjections ?? 1
  const h = s.intervalleInjectionsHeures
  if (n > 1 && h) {
    return new Date(base.getTime() + (n - 1) * h * 3_600_000)
  }
  return base
}

function cibleOf(s: SoinAttenteRow): { type: CibleType; id: number | null } {
  if (s.animalId != null) return { type: 'animal', id: s.animalId }
  if (s.lotId != null) return { type: 'lot', id: s.lotId }
  return { type: 'global', id: null }
}

function groupKey(s: SoinAttenteRow): string {
  const { type, id } = cibleOf(s)
  // On préfère la FK produit ; sinon le libellé produit normalisé ; sinon le
  // type de soin. Deux cures du même produit espacées de plusieurs mois ne se
  // mélangent pas car la requête ne remonte que les fenêtres encore actives
  // (les cures anciennes ont expiré).
  const traitement = (s.produitId ?? s.produit?.trim().toLowerCase() ?? s.type).toString()
  return `${type}:${id ?? 'null'}:${traitement}`
}

const MAX_GAP_MEME_CURE_MS = 7 * 86_400_000

/**
 * Regroupe des lignes de soin en échéances de délai d'attente consolidées.
 * Ne conserve que les traitements COMMENCÉS (≥ 1 injection faite) dont la
 * fenêtre lait et/ou viande est encore active à `today`.
 *
 * @param soins  lignes candidates : injections faites (fenêtre active) ET
 *               injections planifiées à venir du même traitement.
 * @param today  instant ou jour de référence ; lu au jour CIVIL, comme les fins
 *               d'attente (une fin horodatée 23:30 UTC est du lendemain à Paris).
 */
export function consoliderAttentes(soins: SoinAttenteRow[], today: Date): AttenteConsolidee[] {
  const t0 = jourCivilReference(today).getTime()
  const groupesProduit = new Map<string, SoinAttenteRow[]>()
  for (const s of soins) {
    const k = groupKey(s)
    const arr = groupesProduit.get(k)
    if (arr) arr.push(s)
    else groupesProduit.set(k, [s])
  }

  // Deux cures du même produit restent distinctes. Pour les anciennes données,
  // qui n'ont pas d'identifiant de protocole, on ne regroupe que des lignes
  // séparées de sept jours au maximum.
  const groups = new Map<string, SoinAttenteRow[]>()
  for (const [baseKey, membres] of groupesProduit) {
    const tries = [...membres].sort(
      (a, b) => derniereInjectionLigne(a).getTime() - derniereInjectionLigne(b).getTime(),
    )
    let cluster = 0
    let precedent: Date | null = null
    for (const membre of tries) {
      const courant = derniereInjectionLigne(membre)
      if (precedent && courant.getTime() - precedent.getTime() > MAX_GAP_MEME_CURE_MS) cluster += 1
      const key = `${baseKey}:cure-${cluster}`
      const arr = groups.get(key)
      if (arr) arr.push(membre)
      else groups.set(key, [membre])
      precedent = courant
    }
  }

  const result: AttenteConsolidee[] = []
  for (const [key, membres] of groups) {
    // Traitement commencé uniquement (au moins une injection administrée).
    const faits = membres.filter((m) => m.fait)
    if (faits.length === 0) continue

    // Ancre = dernière injection RÉELLEMENT ADMINISTRÉE. Une ligne encore
    // planifiée ne repousse jamais la fenêtre : la règle est celle de la route
    // qui écrit les données (« un soin planifié n'est pas encore administré, la
    // fenêtre ne devient effective qu'au passage à fait=true »).
    //
    // QA cmsqlj7bn : un rappel planifié à 7 jours décalait la remise en vente
    // d'une semaine par anticipation. QA 2026-09-28 (FB calendrier/soins) : la
    // tolérance de 72 h gardée pour les protocoles J0/J2 faisait la même chose
    // avec les rappels à J+1 et J+2 que la route matérialise en lignes
    // planifiées — le carnet (fin d'attente stockée sur la ligne faite) et le
    // calendrier (consolidation) se contredisaient d'un à deux jours. Un vrai
    // protocole multi-injections se porte sur la ligne administrée
    // (`nbInjections` × `intervalleInjectionsHeures`, cf. derniereInjectionLigne)
    // ; une injection saisie à part compte dès qu'elle est validée.
    let ancre = derniereInjectionLigne(faits[0])
    for (const m of faits) {
      const d = derniereInjectionLigne(m)
      if (d.getTime() > ancre.getTime()) ancre = d
    }

    const tempsLait = Math.max(0, ...membres.map((m) => m.tempsAttenteLaitJ ?? 0))
    const tempsViande = Math.max(0, ...membres.map((m) => m.tempsAttenteViandeJ ?? 0))
    const tempsOeufs = Math.max(0, ...membres.map((m) => m.tempsAttenteOeufsJ ?? 0))
    const finLait = tempsLait > 0 ? addDays(ancre, tempsLait) : null
    const finViande = tempsViande > 0 ? addDays(ancre, tempsViande) : null
    const finOeufs = tempsOeufs > 0 ? addDays(ancre, tempsOeufs) : null

    const laitActif = finLait != null && jourCivilReference(finLait).getTime() >= t0
    const viandeActif = finViande != null && jourCivilReference(finViande).getTime() >= t0
    const oeufsActif = finOeufs != null && jourCivilReference(finOeufs).getTime() >= t0
    if (!laitActif && !viandeActif && !oeufsActif) continue

    const rep = membres[0]
    const c = cibleOf(rep)
    result.push({
      key,
      soinIds: membres.map((m) => m.id),
      cible: { type: c.type, id: c.id, label: rep.cibleLabel, nom: rep.cibleNom },
      traitement: rep.traitementLabel,
      derniereInjection: ancre,
      finAttenteLait: laitActif ? finLait : null,
      finAttenteViande: viandeActif ? finViande : null,
      finAttenteOeufs: oeufsActif ? finOeufs : null,
    })
  }

  // Tri : échéance lait la plus proche d'abord, puis viande.
  result.sort((a, b) => {
    const ax = (a.finAttenteLait ?? a.finAttenteOeufs ?? a.finAttenteViande)!.getTime()
    const bx = (b.finAttenteLait ?? b.finAttenteOeufs ?? b.finAttenteViande)!.getTime()
    return ax - bx
  })
  return result
}

/**
 * Attente de lait qui libère la cible EN DERNIER : plusieurs traitements se
 * chevauchent souvent, et la liste est triée par échéance la plus proche
 * (FB-B9WNSQ : le bandeau de traite annonçait la première remise en vente).
 */
export function derniereAttenteLait<T extends { lait: { remiseVente: string } | null }>(
  attentes: readonly T[],
  concerne: (attente: T) => boolean,
): T | null {
  return attentes.reduce<T | null>((retenue, attente) => {
    if (!attente.lait || !concerne(attente)) return retenue
    return retenue?.lait && Date.parse(retenue.lait.remiseVente) >= Date.parse(attente.lait.remiseVente) ? retenue : attente
  }, null)
}

/** Date de remise en vente = lendemain de la fin d'attente (jour de fin encore écarté). */
export function remiseVente(fin: Date | null): Date | null {
  if (!fin) return null
  // Jour CIVIL de la fin (une fin horodatée 23:30 UTC est du lendemain à
  // Paris), comme l'écartement des collectes de lait (`jourCivilAttente`).
  return addDays(jourCivilReference(fin), 1)
}
