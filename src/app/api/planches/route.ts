/**
 * API Routes pour les Planches
 * GET /api/planches - Liste des planches
 * POST /api/planches - Créer une planche
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import prisma from '@/lib/prisma'
import { createPlancheSchema } from '@/lib/validations'
import { Prisma } from '@prisma/client'
import { requireAuthApi } from '@/lib/auth-utils'
import { avecPortees } from '@/lib/api/portee-creation'
import { invalidateKpi } from '@/lib/kpi'
import { surfaceRetenue } from '@/lib/planches/surface'
import { parcelleRefusee } from '@/lib/parcelles/appartenance'
import { lireParametresListe } from '@/lib/cultures/pagination-liste'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

/** Colonnes de `Planche` sur lesquelles la liste peut être triée. */
const TRIS_PLANCHE = Object.values(Prisma.PlancheScalarFieldEnum)

// GET /api/planches
export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)

    // Pagination et tri, bornés (une valeur inexploitable retombe sur le défaut)
    const { page, pageSize, skip, sortBy, sortOrder } = lireParametresListe(searchParams, {
      taillePageDefaut: 100,
      trisPermis: TRIS_PLANCHE,
      triDefaut: 'nom',
      ordreDefaut: 'asc',
    })

    // Filtres
    const search = searchParams.get('search') || ''
    const ilot = searchParams.get('ilot')
    const rotationId = searchParams.get('rotationId')

    // Construction du where - FILTRE PAR USER
    const where: Prisma.PlancheWhereInput = {
      userId: session!.user.id,
    }

    if (search) {
      where.OR = [
        { nom: { contains: search, mode: 'insensitive' } },
        { ilot: { contains: search, mode: 'insensitive' } },
        { notes: { contains: search, mode: 'insensitive' } },
      ]
    }

    if (ilot) {
      where.ilot = ilot
    }

    if (rotationId) {
      where.rotationId = rotationId
    }

    // Requête avec comptage
    const [planches, total] = await Promise.all([
      prisma.planche.findMany({
        where,
        include: {
          rotation: true,
          _count: {
            select: {
              cultures: true,
              fertilisations: true,
            },
          },
        },
        orderBy: { [sortBy]: sortOrder },
        skip,
        take: pageSize,
      }),
      prisma.planche.count({ where }),
    ])

    // Le formulaire de culture, le plan du jardin et l'assistant lisent les planches avant de créer une
    // culture : la portée sous laquelle ils gardent la clé de cet envoi part avec cette lecture.
    return avecPortees(NextResponse.json({
      data: planches,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    }), session!, { '/api/cultures': 'culture' })
  } catch (error) {
    console.error('GET /api/planches error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des planches' },
      { status: 500 }
    )
  }
}

// POST /api/planches
export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()

    // Validation
    const validationResult = createPlancheSchema.safeParse(body)
    if (!validationResult.success) {
      return NextResponse.json(
        { error: validationResult.error.issues[0]?.message ?? 'Données invalides', details: validationResult.error.flatten() },
        { status: 400 }
      )
    }

    const data = validationResult.data

    // Vérifier si la planche existe déjà pour cet utilisateur (per-user unique)
    const existing = await prisma.planche.findUnique({
      where: {
        nom_userId: {
          nom: data.nom,
          userId: session!.user.id,
        },
      },
    })

    if (existing) {
      return NextResponse.json(
        { error: `La planche "${data.nom}" existe déjà` },
        { status: 409 }
      )
    }

    const parcelle = await parcelleRefusee(prisma, session!.user.id, data.parcelleGeoId)
    if (parcelle) return NextResponse.json(parcelle, { status: 400 })

    // Calculer la surface si largeur et longueur sont fournies
    const surface = surfaceRetenue(data.largeur, data.longueur, data.surface)

    // Création avec userId (id auto-generated as cuid)
    const { nom, ...rest } = data
    const planche = await prisma.planche.create({
      data: {
        ...rest,
        nom,
        surface,
        userId: session!.user.id,
      },
      include: {
        rotation: true,
      },
    })

    invalidateKpi(session!.user.id)
    return NextResponse.json(planche, { status: 201 })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    console.error('POST /api/planches error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la création de la planche' },
      { status: 500 }
    )
  }
}
