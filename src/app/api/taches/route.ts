/**
 * API Route pour les taches du jour/semaine
 * GET /api/taches?start=&end=
 *
 * Inclut automatiquement les tâches en retard (non faites, date < start)
 * avec un champ retardJours indiquant le nombre de jours de retard.
 *
 * Toute la logique vit dans `src/lib/taches-potager.ts`, partagée avec
 * l'outil assistant `get_taches` (QA cmsno8277 : l'assistant recomptait les
 * retards à sa façon et divergeait de l'écran).
 */

import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi, getUserId } from '@/lib/auth-utils'
import { bornesPeriode } from '@/lib/api/dates-filtre'
import { getTachesPotager } from '@/lib/taches-potager'
import { porteeArrosage } from '@/lib/irrigation/portee-arrosage'
import { getActeurId } from '@/lib/exploitation/garde-session'

export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const userId = getUserId(session)
    const { searchParams } = new URL(request.url)

    const startStr = searchParams.get('start')
    const endStr = searchParams.get('end')

    if (!startStr || !endStr) {
      return NextResponse.json(
        { error: 'Dates start et end requises' },
        { status: 400 }
      )
    }

    const { gte: start, lte: end } = bornesPeriode(startStr, endStr)
    if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return NextResponse.json({ error: 'Dates start et end illisibles' }, { status: 400 })
    }
    // QA Camille 2026-05-15 — Bug #2 : la query hardcodait l'année
    // courante, donc passer 2026 → 2024 dans le sélecteur n'avait
    // aucun effet sur les tâches. On lit désormais `?year=` ; fallback
    // sur année courante si absent.
    const yearParam = searchParams.get('year')
    const currentYear = new Date().getFullYear()
    const annee = yearParam ? parseInt(yearParam, 10) : currentYear
    if (!Number.isInteger(annee) || annee < 2000 || annee > 2100) {
      return NextResponse.json({ error: 'Année invalide' }, { status: 400 })
    }

    // Lecture pure : l'arrosage du jour se calcule, il n'y a plus de passage
    // planifié à périmer ni à auto-valider (refonte du 2026-10-10).
    const data = await getTachesPotager(userId, { start, end, annee })
    // Chaque planche à arroser porte la portée opaque sous laquelle l'écran garde la clé d'un
    // arrosage envoyé : la même que sur Irriguer, pour la même planche (`portee-arrosage.ts`).
    const acteurId = getActeurId(session)
    return NextResponse.json({ ...data, irrigation: data.irrigation.map((ligne) => ({ ...ligne, porteeArrosage: porteeArrosage(acteurId, userId, ligne.cle) })) })
  } catch (error) {
    console.error('GET /api/taches error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des tâches', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
