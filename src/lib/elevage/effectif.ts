/**
 * Effectif reconstitué des lots d'animaux : la valeur que lisent tous les écrans,
 * exports et registres (GET /api/elevage/lots, /stats, déclarations, assistant).
 *
 * Un lot compté sur place repart du dernier comptage et de ce qui s'est passé
 * depuis (`effectif-au-jour.ts`). Les autres s'appuient sur le compteur stocké,
 * borné par les mouvements connus (`effectif-compteur.ts`).
 */
import prisma from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { journalEffectif, tetesPresentes } from './effectif-au-jour'
import { effectifsDuCompteur, type LotEffectifInput, type LotEffectifResult } from './effectif-compteur'
import { chargerFaitsLots } from './faits-lots.server'

export type { LotEffectifInput, LotEffectifResult }

/** Effectif de chaque lot fourni, indexé par `lot.id`. Aucune requête si la liste est vide. */
export async function reconstituerEffectifsLots(userId: string, lots: LotEffectifInput[], db: Prisma.TransactionClient = prisma): Promise<Map<number, LotEffectifResult>> {
  const resultat = await effectifsDuCompteur(userId, lots, db)
  if (lots.length === 0) return resultat
  const comptes = await db.mouvementEffectifLot.findMany({ where: { userId, lotId: { in: lots.map((l) => l.id) }, annuleLe: null, compte: { not: null } }, select: { lotId: true }, distinct: ['lotId'] })
  if (comptes.length === 0) return resultat
  const initiales = new Map(lots.map((l) => [l.id, l.quantiteInitiale]))
  for (const { id, faits: lus } of (await chargerFaitsLots(userId, db, comptes.map((c) => c.lotId))).lots) {
    // La quantité d'arrivée peut être en cours de correction : celle de l'appelant.
    const faits = { ...lus, initiale: initiales.get(id)! }, base = resultat.get(id)!
    const effectifCalcule = tetesPresentes(faits), journal = journalEffectif(faits)
    const somme = (lignes: typeof journal) => lignes.reduce((s, l) => s + l.tetes, 0)
    resultat.set(id, {
      ...base, effectifCalcule,
      effectifCollectif: Math.max(0, effectifCalcule - base.nominatifsActifs),
      mouvementsEffectif: somme(journal.filter((l) => l.mouvement)),
      sansDate: Math.max(0, somme(journal) - effectifCalcule),
    })
  }
  return resultat
}
