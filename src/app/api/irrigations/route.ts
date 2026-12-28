/**
 * API Routes pour les Irrigations Planifiées
 * GET /api/irrigations - Liste des irrigations
 * POST /api/irrigations - Créer une irrigation
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import prisma from '@/lib/prisma'
import { requireAuthApi, getUserId } from '@/lib/auth-utils'
import { masquerReferentielsEmbarques } from '@/lib/referentiel-embarque'
import { corpsObjet, dateLisible, entierPositif } from '@/lib/irrigation/validation-requete'
import type { Prisma } from '@prisma/client'

// GET /api/irrigations
export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const userId = getUserId(session)
    const { searchParams } = new URL(request.url)

    const cultureId = searchParams.get('cultureId')
    const start = searchParams.get('start')
    const end = searchParams.get('end')
    const fait = searchParams.get('fait')

    const where: Prisma.IrrigationPlanifieeWhereInput = { userId }

    // Filtres illisibles : 400, plutôt qu'un NaN ou une date invalide que
    // Prisma refuse (500).
    if (cultureId) {
      const id = entierPositif(cultureId)
      if (id === null) return NextResponse.json({ error: 'cultureId invalide' }, { status: 400 })
      where.cultureId = id
    }

    if (start && end) {
      const gte = dateLisible(start)
      const lte = dateLisible(end)
      if (!gte || !lte) return NextResponse.json({ error: 'Période invalide' }, { status: 400 })
      where.datePrevue = { gte, lte }
    }

    if (fait !== null && fait !== undefined) {
      where.fait = fait === 'true'
    }

    const irrigations = await prisma.irrigationPlanifiee.findMany({
      where,
      include: {
        culture: {
          include: {
            espece: {
              select: {
                id: true,
                couleur: true,
                besoinEau: true,
              },
            },
          },
        },
      },
      orderBy: { datePrevue: 'asc' },
    })

    return NextResponse.json({ data: irrigations })
  } catch (error) {
    console.error('GET /api/irrigations error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des irrigations', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

// POST /api/irrigations
export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const userId = getUserId(session)
    const body = await corpsObjet(request)
    if (!body) return NextResponse.json({ error: 'Corps de requête invalide' }, { status: 400 })

    const cultureId = entierPositif(body.cultureId)
    const datePrevue = dateLisible(body.datePrevue)
    if (cultureId === null || !datePrevue) {
      return NextResponse.json(
        { error: 'cultureId et datePrevue sont requis' },
        { status: 400 }
      )
    }
    if (body.notes != null && typeof body.notes !== 'string') {
      return NextResponse.json({ error: 'notes invalides' }, { status: 400 })
    }
    const notes = typeof body.notes === 'string' ? body.notes : undefined

    // Vérifier que la culture appartient à l'utilisateur
    const culture = await prisma.culture.findFirst({
      where: { id: cultureId, userId },
    })

    if (!culture) {
      return NextResponse.json(
        { error: 'Culture non trouvée' },
        { status: 404 }
      )
    }

    const irrigation = await prisma.irrigationPlanifiee.create({
      data: {
        userId,
        cultureId,
        datePrevue,
        notes,
      },
      include: {
        culture: {
          include: {
            espece: true,
          },
        },
      },
    })

    // Espèce embarquée : jamais l'id de l'auteur d'une entrée partagée par un
    // autre compte (revue 2026-10-20).
    return NextResponse.json(masquerReferentielsEmbarques(irrigation, userId), { status: 201 })
  } catch (error) {
    console.error('POST /api/irrigations error:', error)
    return NextResponse.json(
      { error: "Erreur lors de la création de l'irrigation", details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
