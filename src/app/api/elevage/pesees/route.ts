/**
 * API Pesées (GAP P1 — historique de poids & GMQ, review caprin 2026-07-22).
 * GET ?animalId=  → historique + GMQ ; POST ; DELETE?id=
 * Le poids était jusqu'ici un champ unique écrasé (Animal.poidsActuel) → aucune
 * courbe de croissance. On historise, on calcule le GMQ (gain moyen quotidien)
 * entre pesées, et une nouvelle dernière pesée devient Animal.poidsActuel.
 * Un poids saisi à la main sur la fiche n'est pas une pesée : celle qui le
 * remplace le retient (`poidsFicheAvant`) et le rend si on la retire (FB-PGZ8LN).
 * Scopé userId ; appartenance de l'animal validée à l'écriture.
 */

import { INCREMENT_VERSION } from '@/lib/api/version-fiche'
import { finJourCivil } from '@/lib/jour-civil'
import { motifPeseeAvantNaissance } from '@/lib/elevage/chronologie'
import { apresDemain } from '@/lib/interventions/date-realisee'
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { z } from 'zod'
import { requireAuthApi } from '@/lib/auth-utils'
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { dateReelle } from '@/lib/validations/jour-reel'

const schema = z.object({
  animalId: z.coerce.number().int().positive(),
  date: dateReelle(),
  poidsKg: z.coerce.number().positive('Le poids doit être positif'),
  notes: z.string().max(1000).nullable().optional(),
})

async function animalPossede(userId: string, animalId: number): Promise<boolean> {
  const a = await prisma.animal.findFirst({ where: { id: animalId, userId }, select: { id: true } })
  return !!a
}

type Suivi = { userId: string; animalId: number }

/** Pesée la plus récente : elle donne le poids courant de l'animal. */
const dernierePesee = (tx: Prisma.TransactionClient, { userId, animalId }: Suivi) => tx.pesee.findFirst({
  // Jamais une pesée datée après aujourd'hui (saisies antérieures au refus ci-dessous).
  where: { userId, animalId, date: { lte: finJourCivil(new Date()) } },
  orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
  select: { id: true, poidsKg: true },
})

const peseeSuivante = (tx: Prisma.TransactionClient, suivi: Suivi, p: { date: Date; createdAt: Date }) => tx.pesee.findFirst({
  where: { ...suivi, OR: [{ date: { gt: p.date } }, { date: p.date, createdAt: { gt: p.createdAt } }] },
  orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
  select: { id: true, poidsFicheAvant: true },
})

/** Poids de la fiche et dernière pesée, l'animal verrouillé : deux saisies simultanées se suivent. */
async function etatPoids(tx: Prisma.TransactionClient, suivi: Suivi) {
  await tx.$queryRaw`SELECT id FROM animaux WHERE id = ${suivi.animalId} AND user_id = ${suivi.userId} FOR UPDATE`
  const animal = await tx.animal.findFirst({ where: { id: suivi.animalId, userId: suivi.userId }, select: { poidsActuel: true } })
  return { poids: animal?.poidsActuel ?? null, derniere: await dernierePesee(tx, suivi) }
}

// Le poids figure dans le formulaire de l'animal : sa version avance.
const ecrirePoids = (tx: Prisma.TransactionClient, { userId, animalId }: Suivi, poidsActuel: number | null) =>
  tx.animal.updateMany({ where: { id: animalId, userId }, data: { poidsActuel, ...INCREMENT_VERSION } })

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const { searchParams } = new URL(request.url)
  const animalIdStr = searchParams.get('animalId')
  if (!animalIdStr) return NextResponse.json({ error: 'animalId requis' }, { status: 400 })
  const animalId = parseInt(animalIdStr, 10)
  if (!(await animalPossede(session.user.id, animalId))) {
    return NextResponse.json({ error: 'Animal introuvable' }, { status: 404 })
  }

  const pesees = await prisma.pesee.findMany({
    where: { userId: session.user.id, animalId },
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, date: true, poidsKg: true, notes: true },
  })

  // GMQ (g/jour) de chaque pesée vs la précédente.
  const data = pesees.map((p, i) => {
    let gmq: number | null = null
    if (i > 0) {
      const prev = pesees[i - 1]
      const jours = (p.date.getTime() - prev.date.getTime()) / 86_400_000
      if (jours > 0) gmq = Math.round(((p.poidsKg - prev.poidsKg) / jours) * 1000)
    }
    return { id: p.id, date: p.date.toISOString(), poidsKg: p.poidsKg, notes: p.notes, gmq }
  })

  // GMQ global (première → dernière pesée).
  let gmqGlobal: number | null = null
  if (pesees.length >= 2) {
    const first = pesees[0]
    const last = pesees[pesees.length - 1]
    const jours = (last.date.getTime() - first.date.getTime()) / 86_400_000
    if (jours > 0) gmqGlobal = Math.round(((last.poidsKg - first.poidsKg) / jours) * 1000)
  }

  return NextResponse.json({ data, gmqGlobal, nb: pesees.length })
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
    if (!(await animalPossede(session.user.id, d.animalId))) {
      return NextResponse.json({ error: 'Animal introuvable dans votre cheptel.' }, { status: 400 })
    }
    // Une pesée de demain remplaçait le poids courant de l'animal (équipe debug, D135).
    if (apresDemain(d.date)) {
      return NextResponse.json({ error: 'Une pesée ne peut pas être datée après aujourd’hui.', champ: 'date' }, { status: 422 })
    }
    const animal = await prisma.animal.findFirst({ where: { id: d.animalId, userId: session.user.id }, select: { dateNaissance: true } })
    const avantNaissance = animal ? motifPeseeAvantNaissance(d.date, animal) : null
    if (avantNaissance) return NextResponse.json({ error: avantNaissance, champ: 'date' }, { status: 422 })
    const pesee = await prisma.$transaction(async (tx) => {
      const suivi = { userId: session.user.id, animalId: d.animalId }
      const avant = await etatPoids(tx, suivi)
      const saved = await tx.pesee.create({ data: { ...suivi, date: d.date, poidsKg: d.poidsKg, notes: d.notes ?? null } })
      if ((await dernierePesee(tx, suivi))?.id !== saved.id) {
        // Une pesée ancienne, saisie après coup, ne change pas le poids courant. Elle
        // reprend le poids de fiche que retenait la suivante, qui la remplace désormais.
        const suivante = await peseeSuivante(tx, suivi, saved)
        if (!suivante || suivante.poidsFicheAvant === null) return saved
        await tx.pesee.update({ where: { id: suivante.id }, data: { poidsFicheAvant: null } })
        return tx.pesee.update({ where: { id: saved.id }, data: { poidsFicheAvant: suivante.poidsFicheAvant } })
      }
      await ecrirePoids(tx, suivi, saved.poidsKg)
      if (avant.poids === null || avant.poids === avant.derniere?.poidsKg) return saved
      return tx.pesee.update({ where: { id: saved.id }, data: { poidsFicheAvant: avant.poids } })
    })
    return NextResponse.json({ data: pesee }, { status: 201 })
  } catch (err) {
    console.error('POST /api/elevage/pesees error:', err)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const { searchParams } = new URL(request.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'ID requis' }, { status: 400 })
  const existing = await prisma.pesee.findFirst({ where: { id, userId: session.user.id }, select: { animalId: true } })
  if (!existing) return NextResponse.json({ error: 'Pesée introuvable' }, { status: 404 })
  await prisma.$transaction(async (tx) => {
    const suivi = { userId: session.user.id, animalId: existing.animalId }
    const avant = await etatPoids(tx, suivi)
    const retiree = await tx.pesee.findFirst({ where: { id, ...suivi } })
    if (!retiree) return // retirée entre-temps par un autre écran
    await tx.pesee.delete({ where: { id } })
    if (avant.derniere?.id !== id) {
      // La pesée suivante remplace désormais ce que celle-ci avait remplacé.
      const suivante = retiree.poidsFicheAvant === null ? null : await peseeSuivante(tx, suivi, retiree)
      if (suivante && suivante.poidsFicheAvant === null) {
        await tx.pesee.update({ where: { id: suivante.id }, data: { poidsFicheAvant: retiree.poidsFicheAvant } })
      }
      return
    }
    // Un poids saisi depuis sur la fiche n'appartient pas à cette pesée.
    if (avant.poids !== retiree.poidsKg) return
    await ecrirePoids(tx, suivi, retiree.poidsFicheAvant ?? (await dernierePesee(tx, suivi))?.poidsKg ?? null)
  })
  return NextResponse.json({ success: true })
}
