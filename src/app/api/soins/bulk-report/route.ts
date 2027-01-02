/**
 * Action en masse "Reporter" sur les soins (PROMPT 20a).
 *
 * POST /api/soins/bulk-report
 *   body: { ids: number[], days: number }  OU { ids: number[], date: 'YYYY-MM-DD' }
 *
 * Décale la date prévue de chaque soin de N jours, ou à une date cible
 * pour l'ensemble du lot. Si days est positif, la nouvelle datePrevue
 * = ancienne + days. Sinon utilise `date` comme valeur absolue.
 */

import { creationRejouable } from '@/lib/api/creation-rejouable'
import { INCREMENT_VERSION, versionFichePerimee } from '@/lib/api/version-fiche'
import { CODE_MODIFIE_AILLEURS } from '@/lib/api/version-lue'
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { jourChange, motifSoinAvantNaissance } from '@/lib/elevage/chronologie'
import prisma from '@/lib/prisma'
import { z } from 'zod'
import { dateReelle } from '@/lib/validations/jour-reel'

// « Reporter de 7 jours » relancé après une réponse perdue décalait deux fois (revue du 2026-12-28).
export const POST = creationRejouable(reporter)

const schema = z
  .object({
    ids: z.array(z.coerce.number().int().positive()).min(1).max(500),
    // Version de chaque soin telle que la liste la montrait ; absente d'un ancien écran.
    versions: z.record(z.string(), z.number().int()).optional(),
    days: z.coerce.number().int().optional(),
    date: dateReelle().optional(),
  })
  .refine((d) => d.days != null || d.date != null, { message: 'days ou date requis' })

async function reporter(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Données invalides', details: parsed.error.flatten() }, { status: 400 })
    }
    const { ids, days, date, versions } = parsed.data
    const userId = session.user.id

    return await prisma.$transaction(async (tx) => {
      // Relus sous verrou : un soin corrigé ou déjà reporté sur un autre poste ne se décale pas à l'aveugle.
      await tx.$queryRaw`SELECT id FROM soins_animaux WHERE user_id = ${userId} AND id = ANY(${ids}) ORDER BY id FOR UPDATE`
      const lus = await tx.soinAnimal.findMany({ where: { id: { in: ids }, userId }, select: { id: true, date: true, datePrevue: true, fait: true, version: true, animal: { select: { dateNaissance: true } } } })
      const changes = lus.filter((s) => versionFichePerimee(versions?.[s.id], s)).length
      if (changes) {
        return NextResponse.json({
          error: `${changes > 1 ? `${changes} soins ont été modifiés` : 'Un soin a été modifié'} depuis l’affichage de la liste : aucun soin n’a été reporté. Vérifiez la liste relue, puis recommencez.`,
          code: CODE_MODIFIE_AILLEURS,
        }, { status: 409 })
      }

      // Reporté en arrière, un rappel passait avant la naissance de l'animal (fiche du 2027-01-02).
      const decalee = (s: (typeof lus)[number]) => {
        if (date) return date
        const next = new Date(s.datePrevue ?? s.date)
        next.setUTCDate(next.getUTCDate() + (days ?? 0))
        return next
      }
      for (const s of lus.filter((s) => s.animal && (date || s.datePrevue || !s.fait))) {
        const avantNaissance = jourChange(decalee(s), s.datePrevue ?? s.date) ? motifSoinAvantNaissance(decalee(s), s.animal!) : null
        if (avantNaissance) return NextResponse.json({ error: `${avantNaissance} Aucun soin n’a été reporté.`, champ: 'date' }, { status: 422 })
      }

      if (date) {
        // Décalage absolu : tous les soins reportés à la même date
        const r = await tx.soinAnimal.updateMany({
          where: { id: { in: ids }, userId },
          // La date prévue figure dans le formulaire du soin : sa version avance.
          data: { datePrevue: date, ...INCREMENT_VERSION },
        })
        return NextResponse.json({ updated: r.count, mode: 'absolute' })
      }

      // Décalage relatif : depuis l'échéance de chaque soin, son rappel ou sa
      // propre date. Un soin à faire sans rappel n'était jamais reporté.
      const soins = lus.filter((s) => s.datePrevue || !s.fait)
      for (const s of soins) {
        await tx.soinAnimal.update({ where: { id: s.id }, data: { datePrevue: decalee(s), ...INCREMENT_VERSION } })
      }
      return NextResponse.json({ updated: soins.length, mode: 'relative' })
    }, { timeout: 30_000 })
  } catch (err) {
    console.error('POST /api/soins/bulk-report error:', err)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}
