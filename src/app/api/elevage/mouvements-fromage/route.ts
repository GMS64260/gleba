/**
 * API Mouvements de stock fromage / sorties de cave (PROMPT 27).
 * GET ?lotId= / POST / DELETE?id=
 * Une sortie (perte, don, ajustement) porte au moins une pièce ou un poids,
 * n'est pas datée avant la fabrication et ne dépasse pas le stock du lot.
 */

import { refusSortieBloquee } from '@/lib/blocage/blocage.server'
import { messageConflitStockCaisse } from '@/lib/caisse/conflit-stock'
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { z } from 'zod'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { arrondirKg } from '@/lib/elevage/cave-fromage'
import { apresDemain, MESSAGE_SORTIE_STOCK_FUTURE } from '@/lib/interventions/date-realisee'
import {
  INFO_FROMAGE_REVENU_EN_AFFINAGE,
  StockFromageError,
  recalerEtatLotFromage,
  refusSortieAvantFabrication,
  verrouillerEtVerifierStockFromage,
  verrouillerLotFromage,
} from '@/lib/elevage/stock-fromage'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'
import { dateReelle } from '@/lib/validations/jour-reel'

const TYPES = ['sortie_vente', 'sortie_perte', 'sortie_don', 'ajustement'] as const

const schema = z.object({
  lotFromageId: z.string().min(1),
  date: dateReelle(),
  type: z.enum(TYPES),
  nbPieces: z.coerce.number().int().min(0).default(0),
  poidsKg: z.coerce.number().min(0).default(0),
  notes: z.string().max(2000).nullable().optional(),
})

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const { searchParams } = new URL(request.url)
  const lotId = searchParams.get('lotId')
  const where: { userId: string; lotFromageId?: string } = { userId: session.user.id }
  if (lotId) where.lotFromageId = lotId
  const mouvements = await prisma.mouvementFromage.findMany({ where, orderBy: { date: 'desc' } })
  return NextResponse.json({ data: mouvements })
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  try {
    const parsed = schema.safeParse(await request.json())
    if (!parsed.success) {
      return NextResponse.json({ error: 'Données invalides', details: parsed.error.flatten() }, { status: 400 })
    }
    const d = parsed.data
    // Revue du 2026-11-04 — une « sortie vente » saisie ici décrémentait la
    // cave sans vente ni recette. L'écran passe déjà par `/api/elevage/ventes`
    // (qui écrit lui-même ce mouvement) ; la route refuse le raccourci.
    if (d.type === 'sortie_vente') {
      return NextResponse.json(
        { error: 'Une vente de fromage se saisit dans Élevage > Ventes, qui sort le lot de la cave et enregistre la recette.', champ: 'type' },
        { status: 400 },
      )
    }
    if (apresDemain(d.date)) {
      return NextResponse.json({ error: MESSAGE_SORTIE_STOCK_FUTURE, champ: 'date' }, { status: 422 })
    }
    // Le poids s'enregistre au gramme : 0,0004 kg ferait un mouvement vide.
    const poidsKg = arrondirKg(d.poidsKg)
    // Revue du 2026-12-19 : une sortie sans pièce ni poids s'enregistrait et
    // empêchait ensuite de supprimer le lot.
    if (!(d.nbPieces > 0 || poidsKg > 0)) {
      return NextResponse.json({ error: 'Indiquez le nombre de pièces ou le poids sortis de la cave.', champ: 'nbPieces' }, { status: 400 })
    }
    const mouvement = await prisma.$transaction(async (tx) => {
      // Un ajustement retire du stock comme une perte ou un don : il ne peut pas
      // en retirer plus qu'il n'en reste (50 pièces sur 3 restantes laissaient un
      // solde de -47, le lot toujours « prêt »).
      const { lot, stock, poidsKg: poidsASortirKg } = await verrouillerEtVerifierStockFromage(tx, session.user.id, d.lotFromageId, d.nbPieces, poidsKg, undefined, false, d.date)
      const blocage = d.type === 'sortie_don' ? await refusSortieBloquee(tx, session.user.id, 'fromage', lot.id, d.date) : null
      if (blocage) throw new StockFromageError(blocage)
      const refusDate = refusSortieAvantFabrication(lot, d.date)
      if (refusDate) throw new StockFromageError(refusDate)
      // Lot sorti en partie au poids : ses pièces déjà vendues au kilo restent au
      // compte. Les ajuster sans poids retirerait une seconde fois le leur, et
      // rien ne dit si celles-ci sont déjà parties ou manquent en cave.
      if (d.type === 'ajustement' && poidsKg === 0 && stock.entame && stock.suiviPoids && d.nbPieces < stock.restantPieces) {
        throw new StockFromageError('Ce lot est déjà sorti en partie au poids. Indiquez aussi le poids de ces pièces, ou 0,001 kg si elles ont déjà été vendues au kilo : leur poids n’est plus en cave.', 400)
      }

      const saved = await tx.mouvementFromage.create({ data: {
        userId: session.user.id,
        lotFromageId: d.lotFromageId,
        date: d.date,
        type: d.type,
        nbPieces: d.nbPieces,
        poidsKg: poidsASortirKg,
        notes: d.notes ?? null,
      } })

      // Règle de stock unique (`cave-fromage.ts`) : une sortie qui épuise le
      // lot le passe « écoulé », pièces non pesées comprises au poids moyen.
      await recalerEtatLotFromage(tx, session.user.id, lot.id, 'sortie')
      return saved
    })

    return NextResponse.json({ data: mouvement }, { status: 201 })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    const conflitCaisse = messageConflitStockCaisse(err)
    if (conflitCaisse) return NextResponse.json({ error: conflitCaisse, code: 'CONFLIT_STOCK_CAISSE' }, { status: 409 })
    if (err instanceof StockFromageError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    console.error('POST /api/elevage/mouvements-fromage error:', err)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const { searchParams } = new URL(request.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'ID requis' }, { status: 400 })
  const userId = session.user.id
  try {
    const etat = await prisma.$transaction(async (tx) => {
      const vise = await tx.mouvementFromage.findFirst({ where: { id, userId }, select: { lotFromageId: true } })
      if (!vise) throw new StockFromageError('Mouvement introuvable', 404)
      // Relu sous le verrou du lot : la même sortie supprimée deux fois, ou une
      // vente au même instant, ne recalcule pas l'état sur un stock périmé.
      await verrouillerLotFromage(tx, userId, vise.lotFromageId)
      const existing = await tx.mouvementFromage.findFirst({ where: { id, userId } })
      if (!existing) throw new StockFromageError('Mouvement introuvable', 404)
      if (existing.venteProduitId) throw new StockFromageError('Cette sortie vient d’une vente : annulez la vente dans Production > Ventes.')
      if (await tx.mouvementStockCommercial.count({ where: { userId, mouvementFromageId: id } })) {
        throw new StockFromageError('Cette sortie est liée à un document commercial. Utilisez Retour en stock sur le bon ou la facture.')
      }
      await tx.mouvementFromage.delete({ where: { id } })

      // Revue élevage 2026-07-21 — recalcul de l'état : supprimer la sortie qui avait
      // épuisé un lot doit le sortir de 'ecoule' (sinon il disparaît de l'inventaire).
      return recalerEtatLotFromage(tx, userId, existing.lotFromageId, 'retour', 'affinage')
    })
    return NextResponse.json({ success: true, ...(etat === 'affinage' ? { info: INFO_FROMAGE_REVENU_EN_AFFINAGE } : {}) })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    const conflitCaisse = messageConflitStockCaisse(err)
    if (conflitCaisse) return NextResponse.json({ error: conflitCaisse, code: 'CONFLIT_STOCK_CAISSE' }, { status: 409 })
    if (err instanceof StockFromageError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('DELETE /api/elevage/mouvements-fromage error:', err)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}
