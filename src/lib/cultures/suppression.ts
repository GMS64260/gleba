/**
 * Ventes rattachées aux récoltes d'une culture, qui interdisent de la supprimer.
 *
 * Audit 2026-10-08 : `DELETE /api/cultures/[id]` emportait ses récoltes en
 * cascade (`Recolte.culture`, `onDelete: Cascade`) et effaçait au passage leurs
 * ventes automatiques, y compris sur un exercice déjà déclaré (FEC, TVA). Un
 * clic sur une culture faisait disparaître du chiffre d'affaires sans trace.
 *
 * Règle : une culture se supprime seulement si aucune de ses récoltes n'est
 * vendue. Une récolte est vendue quand elle porte le statut « vendu », une
 * facture, ou une écriture de vente en comptabilité. Pour s'en sortir, on
 * supprime d'abord ces ventes : supprimer une récolte vendue depuis
 * Maraîchage > Récoltes retire son écriture de vente, et refuse tant qu'une
 * facture payée n'a pas d'avoir (`annulerFactureLiee`). Les récoltes non
 * vendues, elles, partent avec la culture, comme avant (l'écran l'annonce).
 *
 * Gleba n'a pas de notion d'exercice clos (vérifié le 2026-10-19 : ni modèle ni
 * verrou de clôture) : la règle couvre tous les exercices, sans exception.
 *
 * Toute suppression de culture passe par `supprimerCulture` : la route et
 * l'assistant (zone privée, `delete_culture`).
 */

import { CODE_FICHE_CHANGEE, messageFicheChangee, vueCulture } from '@/lib/api/etat-vu'
import { formatNombre } from '@/lib/format-utils'
import { commandeQuiAttend, messageLotReserve } from '@/lib/commandes/lot-reserve'
import type { Prisma, PrismaClient } from '@prisma/client'
import prisma from '@/lib/prisma'
import { invalidateKpi } from '@/lib/kpi'
import { verrouillerStockCommercial } from '@/lib/stocks/verrou-commercial'
import { compterLignees } from '@/lib/recolte/lignee'

type Tx = Prisma.TransactionClient | PrismaClient

export interface VentesRecoltesCulture {
  /** Toutes les récoltes de la culture. */
  recoltes: number
  /** Récoltes vendues : statut « vendu », facturées, ou portant une vente. */
  recoltesVendues: number
  /** Écritures de vente (recettes) dérivées de ces récoltes. */
  ventes: number
  /** Factures distinctes rattachées à ces récoltes. */
  factures: number
}

export async function compterVentesRecoltesCulture(
  tx: Tx,
  cultureId: number,
  userId: string
): Promise<VentesRecoltesCulture> {
  const recoltes = await tx.recolte.findMany({
    where: { cultureId, userId },
    select: { id: true, recolteOrigineId: true, statut: true, factureId: true },
  })
  if (recoltes.length === 0) return { recoltes: 0, recoltesVendues: 0, ventes: 0, factures: 0 }

  // Toute écriture dérivée d'une de ces récoltes, automatique ou non.
  const ventes = await tx.venteManuelle.findMany({
    where: { userId, sourceType: 'recolte', sourceId: { in: recoltes.map((r) => r.id) } },
    select: { sourceId: true },
  })
  const avecVente = new Set(ventes.map((v) => v.sourceId))
  const vendues = recoltes.filter((r) => r.statut === 'vendu' || r.factureId != null || avecVente.has(r.id))

  // Récoltes saisies : les parts d'un lot scindé ne comptent qu'une fois, dans
  // le total comme parmi les vendues (jamais 0 quand des lignes existent).
  return {
    recoltes: compterLignees(recoltes),
    recoltesVendues: compterLignees(vendues),
    ventes: ventes.length,
    factures: new Set(recoltes.map((r) => r.factureId).filter((id): id is number => id != null)).size,
  }
}

/**
 * Lots de la culture pris par une sortie de Stocks > Consommations : la
 * cascade les effaçait sous leur sortie, qui ne pouvait plus rien rendre
 * (modèle de stock unique, lot 2). Le message renvoie vers l'annulation.
 */
export async function compterLotsSortisParConsommation(tx: Tx, cultureId: number, userId: string): Promise<number> {
  return tx.recolte.count({ where: { userId, cultureId, consommationId: { not: null } } })
}

export const MESSAGE_CULTURE_LOTS_CONSOMMATION =
  'Des récoltes de cette culture ont été sorties par Stocks > Consommations : annulez d’abord ces sorties (leurs lots reviendront en stock), puis supprimez la culture.'

export function aDesVentes(ventes: VentesRecoltesCulture): boolean {
  return ventes.recoltesVendues > 0
}

const pluriel = (n: number, singulier: string, plurielForme: string) =>
  `${n} ${n > 1 ? plurielForme : singulier}`

/**
 * Message de refus : combien de récoltes et de ventes retiennent la culture, et
 * par où commencer.
 */
export function messageSuppressionCultureRefusee(
  culture: { id: number; especeId: string },
  ventes: VentesRecoltesCulture
): string {
  const pieces = [
    ventes.ventes > 0 ? pluriel(ventes.ventes, 'vente en comptabilité', 'ventes en comptabilité') : null,
    ventes.factures > 0 ? pluriel(ventes.factures, 'facture', 'factures') : null,
  ].filter((p): p is string => p !== null)
  const detail = pieces.length > 0 ? ` (${pieces.join(' et ')})` : ''
  const vendues =
    ventes.recoltesVendues === ventes.recoltes
      ? pluriel(ventes.recoltesVendues, 'récolte vendue', 'récoltes vendues')
      : `${pluriel(ventes.recoltesVendues, 'récolte vendue', 'récoltes vendues')} sur ${ventes.recoltes}`
  return (
    `La culture #${culture.id} (${culture.especeId}) a ${vendues}${detail} : la supprimer effacerait ces ventes de la comptabilité. ` +
    `Supprimez d'abord les ventes : dans Maraîchage > Récoltes, supprimer une récolte vendue retire sa vente (une facture payée demande d'abord un avoir). ` +
    `Supprimez ensuite la culture.`
  )
}

/**
 * Traitements phytosanitaires RÉALISÉS rattachés à la culture.
 *
 * `Intervention.cultureId` est une colonne sans clé étrangère : supprimer la
 * culture laissait ses traitements orphelins, et le registre phytosanitaire les
 * affichait en « Culture : Non renseigné », sans espèce (revue du 2026-11-04).
 * Les arbres, eux, figent leur identité avant suppression ; une planche qui
 * porte des interventions est refusée (`compterTracesPlanches`). Même règle ici :
 * la culture reste tant que le registre a besoin d'elle.
 */
export async function compterTraitementsPhytoCulture(
  tx: Tx,
  cultureId: number,
  userId: string
): Promise<number> {
  return tx.intervention.count({
    where: { userId, cultureId, type: 'traitement_phyto', fait: true },
  })
}

export function messageSuppressionCultureTraitee(
  culture: { id: number; especeId: string },
  traitements: number
): string {
  return (
    `La culture #${culture.id} (${culture.especeId}) porte ${pluriel(traitements, 'traitement phytosanitaire réalisé', 'traitements phytosanitaires réalisés')} : ` +
    `le registre phytosanitaire perdrait la culture traitée. Conservez-la (marquez-la terminée), ou corrigez d'abord ces traitements dans Interventions.`
  )
}

export interface OptionsSuppressionCulture {
  /** Invalide le cache des indicateurs une fois la suppression validée (vrai par défaut). */
  invaliderIndicateurs?: boolean
  /** Refuse si la culture porte une récolte, au lieu de la supprimer avec elle. */
  siSansRecolte?: boolean
  /** Ce que l'écran montrait quand la question s'est affichée (`vueCulture`) ; absent : aucune comparaison. */
  vu?: string | null
}

export type ResultatSuppressionCulture =
  | { ok: true; cultureId: number; recoltesSupprimees: number }
  | {
      ok: false
      status: 400 | 404 | 409
      error: string
      /** `FICHE_CHANGEE` : la culture ou ses récoltes ne sont plus celles que la question montrait. */
      code?: string
      details?: VentesRecoltesCulture | { traitementsPhyto: number }
    }

/**
 * Supprime une culture du compte `userId`, avec ses récoltes non vendues.
 *
 * Revue Codex MAR-05 (2026-11-12) : les contrôles étaient lus hors transaction,
 * sans le verrou des ventes. Une vente directe de la récolte, validée entre le
 * contrôle et la suppression, partait en cascade avec la culture, recette
 * comprise. Ici, le verrou commun des ventes et du stock commercial
 * (`verrouillerStockCommercial`, celui de `verrouillerRecolteLibre`) est pris
 * d'abord, puis TOUS les contrôles sont relus dans la transaction : lots suivis
 * par un document commercial, traitements phytosanitaires réalisés, récoltes
 * vendues. La règle métier ne change pas.
 *
 * Signature stable, sans dépendance HTTP : la route et l'outil de l'assistant
 * l'appellent tous deux.
 */
export async function supprimerCulture(
  userId: string,
  cultureId: number,
  options: OptionsSuppressionCulture = {}
): Promise<ResultatSuppressionCulture> {
  if (!Number.isInteger(cultureId) || cultureId <= 0) {
    return { ok: false, status: 400, error: 'ID de culture invalide' }
  }

  const resultat = await prisma.$transaction(async (tx): Promise<ResultatSuppressionCulture> => {
    await verrouillerStockCommercial(tx, userId)
    await tx.$queryRaw`SELECT id FROM cultures WHERE id = ${cultureId} AND user_id = ${userId} FOR UPDATE`
    const culture = await tx.culture.findFirst({
      where: { id: cultureId, userId },
      select: { id: true, especeId: true, version: true, recoltes: { select: { id: true, quantite: true, unite: true }, orderBy: { id: 'asc' } } },
    })
    if (!culture) return { ok: false, status: 404, error: `Culture #${cultureId} non trouvée` }
    // La réponse vaut pour la culture et les récoltes que la question montrait : une pesée faite depuis, au
    // champ, partait avec la culture sur une confirmation restée ouverte au bureau (fiche du 2026-12-31).
    if (options.vu != null && options.vu !== vueCulture(culture)) {
      const lots = culture.recoltes.map((r) => `${formatNombre(r.quantite ?? 0, 3)} ${r.unite || 'kg'}`)
      return {
        ok: false, status: 409, code: CODE_FICHE_CHANGEE,
        error: `${messageFicheChangee(`La culture #${cultureId}`)} ${lots.length ? `Elle porte maintenant ${pluriel(lots.length, 'récolte', 'récoltes')} : ${lots.join(', ')}.` : 'Elle ne porte plus de récolte.'}`,
      }
    }

    if (await tx.mouvementStockCommercial.count({ where: { userId, recolte: { cultureId } } })) {
      return {
        ok: false,
        status: 409,
        error: 'Cette culture possède des lots liés à des bons ou factures. Conservez-la pour garder leur traçabilité.',
      }
    }

    // Revue du 2026-11-04 — un traitement phyto réalisé retient la culture :
    // supprimée, elle disparaissait du registre phytosanitaire.
    const traitements = await compterTraitementsPhytoCulture(tx, cultureId, userId)
    if (traitements > 0) {
      return {
        ok: false,
        status: 409,
        error: messageSuppressionCultureTraitee(culture, traitements),
        details: { traitementsPhyto: traitements },
      }
    }

    // Audit 2026-10-08 — une récolte vendue retient la culture : la cascade
    // effaçait ses ventes de la comptabilité, exercice déjà déclaré compris.
    const ventes = await compterVentesRecoltesCulture(tx, cultureId, userId)
    if (aDesVentes(ventes)) {
      return { ok: false, status: 409, error: messageSuppressionCultureRefusee(culture, ventes), details: ventes }
    }

    if (await compterLotsSortisParConsommation(tx, cultureId, userId)) {
      return { ok: false, status: 409, error: MESSAGE_CULTURE_LOTS_CONSOMMATION }
    }

    // Les récoltes partent en cascade (recoltes.culture, ON DELETE CASCADE).
    // Aucune ne porte plus de vente ; la purge des écritures automatiques reste
    // en filet contre une ligne orpheline.
    const recoltes = await tx.recolte.findMany({ where: { cultureId, userId }, select: { id: true } })
    if (options.siSansRecolte && recoltes.length > 0) {
      return { ok: false, status: 409, error: `La culture #${cultureId} (${culture.especeId}) porte déjà ${pluriel(recoltes.length, 'récolte', 'récoltes')} : elle est conservée.` }
    }
    // Une pesée mise de côté pour une commande partirait avec la culture, et la commande resterait prête sans son lot.
    const attendue = await commandeQuiAttend(tx, userId, recoltes.map((r) => r.id))
    if (attendue) return { ok: false, status: 409, error: messageLotReserve('Une pesée de cette culture', attendue.clientNom) }
    if (recoltes.length > 0) {
      await tx.venteManuelle.deleteMany({
        where: { userId, sourceType: 'recolte', sourceId: { in: recoltes.map((r) => r.id) }, auto: true },
      })
    }
    await tx.culture.delete({ where: { id: cultureId } })
    return { ok: true, cultureId, recoltesSupprimees: recoltes.length }
  })

  if (resultat.ok && options.invaliderIndicateurs !== false) invalidateKpi(userId)
  return resultat
}
