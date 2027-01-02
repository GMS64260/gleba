/**
 * Suppression d'un soin d'élevage, partagée par l'écran (DELETE
 * /api/elevage/soins) et l'assistant (outil delete_soin).
 *
 * Signalement 2026-09-25 : un éleveur ne pouvait effacer un traitement saisi
 * par erreur ni à l'écran ni par l'assistant, alors que la route existait.
 * Les deux chemins passent désormais par cette seule écriture.
 *
 * C9 (revue réglementaire du 2026-11-12) : un soin ADMINISTRÉ ne se supprime
 * plus sans trace. Voir `annulation-soin.ts` : refus pour une administration
 * réelle ; pour une erreur de saisie motivée, l'original est journalisé avant
 * l'effacement. Un soin seulement planifié se supprime comme avant.
 */

import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { estLotMedicamentAuRebut } from '@/lib/elevage/stock-medicament'
import { deleteAutoEntry } from '@/lib/auto-compta'
import { ciblesLaitAffectees, resyncEcartementLait } from '@/lib/elevage/attente-lait'
import { fromagesTouchesParEcartement, type SignalementFromages } from '@/lib/elevage/fromages-lait-ecarte'
import { invalidateKpi } from '@/lib/kpi'
import { controlerAnnulation, journaliserAnnulationSoin, RefusSousVerrou, soinAdministre } from '@/lib/elevage/annulation-soin'
import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
import { phraseRappels, rappelsDuSoin } from '@/lib/elevage/rappels-soin.server'

// Fenêtre couverte par un soin (pour cibler le resync) : de sa date à la plus
// lointaine de ses fins d'attente. Bornes filtrées des nulls.
export function fenetreSoin(...dates: (Date | null | undefined)[]): { min: Date; max: Date } | null {
  const ds = dates.filter((x): x is Date => x != null)
  if (ds.length === 0) return null
  const t = ds.map((d) => d.getTime())
  return { min: new Date(Math.min(...t)), max: new Date(Math.max(...t)) }
}

/**
 * Rend à un lot de pharmacie les doses d'un soin supprimé ou rouvert, sauf si
 * le lot a été mis au rebut entre-temps (rien ne retourne dans un lot jeté).
 */
export async function restituerPrelevement(
  tx: Prisma.TransactionClient,
  userId: string,
  stockMedicamentId: string,
  quantite: number,
): Promise<void> {
  const lot = await tx.stockMedicamentElevage.findFirst({
    where: { id: stockMedicamentId, userId },
    select: { quantite: true, notes: true },
  })
  if (!lot || estLotMedicamentAuRebut(lot)) return
  await tx.stockMedicamentElevage.update({
    where: { id: stockMedicamentId },
    data: { quantite: { increment: quantite } },
  })
}

export interface OptionsSuppressionSoin {
  /** Nature et motif, exigés pour un soin administré (`controlerAnnulation`). */
  annulation?: unknown
  /** Ses rappels encore à faire : les annuler avec lui, ou les garder. Demandé s'il en a. */
  rappels?: unknown
  /** Personne connectée qui supprime ; le titulaire du compte par défaut. */
  acteurId?: string
  /** Lève si le soin, relu sous le verrou, n'est plus celui que la question montrait (`exigerFicheVue`). */
  controlerVue?: (soin: { version: number }) => void
}

export async function supprimerSoin(userId: string, soinId: number, options: OptionsSuppressionSoin = {}) {
  // Revue Codex CR-SOI-01 : la lecture et la décision se faisaient AVANT la
  // transaction et sans le verrou des écritures de soins. Un soin lu
  // « planifié » pouvait être administré entre-temps (PATCH, daterInjection),
  // puis supprimé sans nature, sans motif ni journal. Tout se lit et se décide
  // désormais sous `verrouillerReglements`, le même verrou que ces écritures.
  try {
    const { existing, fromagesEcartes, rappelsAnnules } = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, userId)
      const existing = await tx.soinAnimal.findFirst({ where: { id: soinId, userId } })
      if (!existing) throw new RefusSousVerrou({ ok: false, status: 404, error: 'Soin non trouvé' })
      options.controlerVue?.(existing)
      const injections = await tx.injectionSoin.findMany({
        where: { soinId, userId },
        orderBy: { numero: 'asc' },
        select: { numero: true, datePrevue: true, dateRealisee: true, statut: true },
      })
      const demande = soinAdministre(existing, injections) ? controlerAnnulation(options.annulation) : null
      if (demande && !demande.ok) throw new RefusSousVerrou(demande)
      // Un rappel oublié sur le mauvais animal restait à faire (tableau de bord,
      // calendrier, registre) : son sort se décide avec celui du soin.
      const rappels = await rappelsDuSoin(tx, userId, existing)
      if (rappels.length > 0 && options.rappels !== 'annuler' && options.rappels !== 'garder') {
        const plusieurs = rappels.length > 1
        throw new RefusSousVerrou({
          ok: false, status: 409, code: 'RAPPELS_A_DECIDER', rappels,
          error: `Ce soin a ${plusieurs ? `${rappels.length} rappels encore prévus` : 'un rappel encore prévu'} (${phraseRappels(rappels)}). ${plusieurs ? 'Faut-il les annuler ou les garder' : 'Faut-il l’annuler ou le garder'} ?`,
        })
      }
      const rappelsAnnules = options.rappels === 'annuler' ? rappels : []
      if (rappelsAnnules.length > 0) {
        await tx.soinAnimal.deleteMany({ where: { userId, fait: false, id: { in: rappelsAnnules.map((r) => r.id) } } })
      }

      // Réintégration recompute-from-truth : on supprime d'abord le soin, puis
      // on recalcule l'écartement sur sa fenêtre et ses cibles. Juste parce
      // que le soin n'a jamais été administré, ou que l'erreur de saisie est
      // déclarée et journalisée ci-dessous.
      if (demande?.ok) {
        await journaliserAnnulationSoin(tx, {
          userId,
          acteurId: options.acteurId ?? userId,
          soinId: existing.id,
          action: 'suppression',
          demande: demande.demande,
          injections,
        })
      }
      await deleteAutoEntry('soin_animal', existing.id, 'depense', userId, tx)
      if (existing.stockMedicamentId && existing.quantitePreleveeStock > 0) {
        await restituerPrelevement(tx, userId, existing.stockMedicamentId, existing.quantitePreleveeStock)
      }
      await tx.soinAnimal.delete({ where: { id: existing.id } })
      let fromagesEcartes: SignalementFromages | null = null
      if (existing.finAttenteLait) {
        const cibles = await ciblesLaitAffectees(tx, userId, existing.animalId, existing.lotId)
        const f = fenetreSoin(existing.date, existing.finAttenteLait)
        // Le recalcul peut aussi écarter une traite qu'un autre soin couvre.
        if (f) fromagesEcartes = await fromagesTouchesParEcartement(tx, userId, (await resyncEcartementLait(tx, userId, cibles, f.min, f.max)).ecartees)
      }
      return { existing, fromagesEcartes, rappelsAnnules }
    })
    invalidateKpi(userId)
    return { ok: true as const, soin: existing, fromagesEcartes, rappelsAnnules }
  } catch (error) {
    if (error instanceof RefusSousVerrou) return error.resultat
    throw error
  }
}
