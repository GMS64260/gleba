/**
 * API Campagnes de lutte / reproduction (PROMPT 24).
 * GET / POST / PATCH / DELETE  /api/elevage/campagnes
 *
 * Planifie les périodes de lutte (monte, désaisonnement, effet bouc) pour
 * étaler les mises-bas et suivre la réussite par groupe. Les saillies s'y
 * rattachent (Saillie.campagneId).
 */

import { jourChange, motifFinAvantDebut } from '@/lib/elevage/chronologie'
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { z } from 'zod'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { dureeGestationEspece, fenetreMiseBasCampagne } from '@/lib/reproduction'
import { especeAnimaleAccessible } from '@/lib/elevage/espece-accessible'
import { dateReelle } from '@/lib/validations/jour-reel'

const TYPES_CONDUITE = [
  'Monte naturelle',
  'Désaisonnement lumineux',
  'Traitement hormonal',
  'Effet bouc',
  'IA',
] as const

const campagneSchema = z.object({
  nom: z.string().min(1).max(200),
  typeConduite: z.enum(TYPES_CONDUITE),
  especeAnimaleId: z.string().nullable().optional(),
  dateDebut: dateReelle(),
  dateFin: dateReelle().nullable().optional(),
  objectifMiseBas: dateReelle().nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
})
const updateCampagneSchema = campagneSchema.partial().extend({ id: z.string().min(1) })

/** Refus d'une espèce invisible du compte (audit 2026-10-19 : ni le POST ni le PATCH ne vérifiaient). */
async function refusEspeceInaccessible(especeAnimaleId: string, userId: string): Promise<NextResponse | null> {
  if (await especeAnimaleAccessible(userId, especeAnimaleId)) return null
  return NextResponse.json(
    { error: `Espèce animale "${especeAnimaleId}" introuvable`, champ: 'especeAnimaleId' },
    { status: 400 }
  )
}

export async function GET() {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const userId = session.user.id

  const campagnes = await prisma.campagneReproduction.findMany({
    where: { userId },
    orderBy: { dateDebut: 'desc' },
    include: {
      especeAnimale: {
        select: { id: true, nom: true, type: true, filiere: true, dureeGestation: true },
      },
      _count: { select: { saillies: true } },
      saillies: { select: { statut: true } },
    },
  })

  // Agrège la réussite par campagne (fertilité intra-campagne)
  const data = campagnes.map((c) => {
    const issues = c.saillies.filter((s) => s.statut !== 'En attente')
    const fecondantes = c.saillies.filter((s) => s.statut === 'Gestante' || s.statut === 'Mise-bas réalisée')
    // Fenêtre de mise-bas projetée (friction 2026-08-14) : seule échéance
    // calculable en monte naturelle de groupe, sans saillie individuelle.
    const duree = c.especeAnimale ? dureeGestationEspece(c.especeAnimale) : null
    const fenetreMiseBas = duree ? fenetreMiseBasCampagne(c, duree) : null
    return {
      id: c.id,
      nom: c.nom,
      typeConduite: c.typeConduite,
      espece: c.especeAnimale?.nom ?? null,
      especeAnimaleId: c.especeAnimaleId,
      filiere: c.especeAnimale?.filiere ?? null,
      dateDebut: c.dateDebut,
      dateFin: c.dateFin,
      objectifMiseBas: c.objectifMiseBas,
      fenetreMiseBas,
      notes: c.notes,
      nbSaillies: c._count.saillies,
      tauxReussite: issues.length > 0 ? Math.round((fecondantes.length / issues.length) * 1000) / 10 : null,
    }
  })
  return NextResponse.json({ data })
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  try {
    const parsed = campagneSchema.safeParse(await request.json())
    if (!parsed.success) {
      return NextResponse.json({ error: 'Données invalides', details: parsed.error.flatten() }, { status: 400 })
    }
    const d = parsed.data
    const refusPeriode = motifFinAvantDebut(d.dateDebut, d.dateFin, 'Période de lutte')
    if (refusPeriode) return NextResponse.json({ error: refusPeriode, champ: 'dateFin' }, { status: 400 })
    if (d.especeAnimaleId) {
      const refusEspece = await refusEspeceInaccessible(d.especeAnimaleId, session.user.id)
      if (refusEspece) return refusEspece
    }
    const campagne = await prisma.campagneReproduction.create({
      data: {
        userId: session.user.id,
        nom: d.nom,
        typeConduite: d.typeConduite,
        especeAnimaleId: d.especeAnimaleId ?? null,
        dateDebut: d.dateDebut,
        dateFin: d.dateFin ?? null,
        objectifMiseBas: d.objectifMiseBas ?? null,
        notes: d.notes ?? null,
      },
    })
    return NextResponse.json({ data: campagne }, { status: 201 })
  } catch (err) {
    console.error('POST /api/elevage/campagnes error:', err)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  try {
    const parsed = updateCampagneSchema.safeParse(await request.json())
    if (!parsed.success) {
      return NextResponse.json({ error: 'Données invalides', details: parsed.error.flatten() }, { status: 400 })
    }
    const { id, ...updates } = parsed.data
    const existing = await prisma.campagneReproduction.findFirst({ where: { id, userId: session.user.id } })
    if (!existing) return NextResponse.json({ error: 'Campagne introuvable' }, { status: 404 })
    // Seulement si l'une des deux dates est envoyée et change (une campagne
    // ancienne déjà inversée reste modifiable sur ses autres champs).
    const debutFinal = updates.dateDebut ?? existing.dateDebut
    const finFinale = updates.dateFin !== undefined ? updates.dateFin : existing.dateFin
    if (
      (updates.dateDebut !== undefined && jourChange(updates.dateDebut, existing.dateDebut))
      || (updates.dateFin !== undefined && jourChange(updates.dateFin, existing.dateFin))
    ) {
      const refusPeriode = motifFinAvantDebut(debutFinal, finFinale, 'Période de lutte')
      if (refusPeriode) return NextResponse.json({ error: refusPeriode, champ: 'dateFin' }, { status: 400 })
    }
    if (updates.especeAnimaleId && updates.especeAnimaleId !== existing.especeAnimaleId) {
      const refusEspece = await refusEspeceInaccessible(updates.especeAnimaleId, session.user.id)
      if (refusEspece) return refusEspece
    }
    const campagne = await prisma.campagneReproduction.update({ where: { id }, data: updates })
    return NextResponse.json({ data: campagne })
  } catch (err) {
    console.error('PATCH /api/elevage/campagnes error:', err)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const { searchParams } = new URL(request.url)
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'ID requis' }, { status: 400 })
  const existing = await prisma.campagneReproduction.findFirst({ where: { id, userId: session.user.id } })
  if (!existing) return NextResponse.json({ error: 'Campagne introuvable' }, { status: 404 })
  // Les saillies rattachées sont détachées (FK onDelete: SetNull) — pas de perte.
  await prisma.campagneReproduction.delete({ where: { id } })
  return NextResponse.json({ success: true })
}
