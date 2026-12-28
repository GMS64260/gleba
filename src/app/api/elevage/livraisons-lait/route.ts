/**
 * API Livraisons de lait à la laiterie (PROMPT 26).
 * GET ?annee= / POST / DELETE?id=
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { livraisonLaitSchema } from '@/lib/validations/livraison-lait'
import { corpsLaitIndisponible, jourParis, LaitIndisponibleError, verifierDisponibiliteLait } from '@/lib/elevage/bilan-lait'
import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
import { apresDemain } from '@/lib/interventions/date-realisee'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const { searchParams } = new URL(request.url)
  const annee = searchParams.get('annee')
  const where: { userId: string; date?: { gte: Date; lte: Date } } = { userId: session.user.id }
  if (annee) {
    const a = parseInt(annee, 10)
    where.date = { gte: new Date(a, 0, 1), lte: new Date(a, 11, 31, 23, 59, 59) }
  }
  const livraisons = await prisma.livraisonLait.findMany({ where, orderBy: { date: 'desc' } })
  const litresTotal = livraisons.reduce((s, l) => s + Number(l.litres), 0)
  return NextResponse.json({
    data: livraisons,
    stats: { nb: livraisons.length, litresTotal: Math.round(litresTotal * 100) / 100 },
  })
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  try {
    const parsed = livraisonLaitSchema.safeParse(await request.json())
    if (!parsed.success) {
      // Le message du champ (« centilitre près », « milliers/mL »…) dit quoi corriger.
      const champs = parsed.error.flatten().fieldErrors
      const precision = champs.litres?.[0] ?? champs.cellules?.[0] ?? champs.germes?.[0]
      return NextResponse.json({ error: precision ?? 'Données invalides', details: parsed.error.flatten() }, { status: 400 })
    }
    const d = parsed.data
    // Du lait livré demain comptait dans la paie du mois et vidait le tank du jour.
    if (apresDemain(d.date)) {
      return NextResponse.json({ error: 'Une livraison ne peut pas être datée après aujourd’hui.', champ: 'date' }, { status: 422 })
    }
    // Bilan matière du lait (2026-11-03) : une livraison qui dépasse le lait
    // collecté sur 7 jours demande confirmation (422 confirmable).
    // Revue du 2026-12-19 : contrôle et écriture sous le verrou du compte, que
    // prennent déjà les ventes, les traites et les fabrications ; sans lui, une
    // livraison et une vente simultanées passaient toutes les deux.
    const livraison = await prisma.$transaction(async (tx) => {
      await verrouillerReglements(tx, session.user.id)
      if (d.confirmerLaitIndisponible !== true) {
        const alerte = await verifierDisponibiliteLait(tx, session.user.id, {
          ajout: [{ jour: jourParis(d.date), poste: 'livre', litres: d.litres }],
        })
        if (alerte) throw new LaitIndisponibleError(alerte)
      }
      return tx.livraisonLait.create({
        data: {
          userId: session.user.id,
          date: d.date,
          litres: d.litres,
          laiterie: d.laiterie ?? null,
          tb: d.tb ?? null,
          tp: d.tp ?? null,
          cellules: d.cellules ?? null,
          germes: d.germes ?? null,
          lipolyse: d.lipolyse ?? null,
          notes: d.notes ?? null,
        },
      })
    })
    return NextResponse.json({ data: livraison }, { status: 201 })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof LaitIndisponibleError) return NextResponse.json(corpsLaitIndisponible(err.alerte), { status: 422 })
    console.error('POST /api/elevage/livraisons-lait error:', err)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const { searchParams } = new URL(request.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'ID requis' }, { status: 400 })
  const existing = await prisma.livraisonLait.findFirst({ where: { id, userId: session.user.id } })
  if (!existing) return NextResponse.json({ error: 'Livraison introuvable' }, { status: 404 })
  await prisma.livraisonLait.delete({ where: { id } })
  return NextResponse.json({ success: true })
}
