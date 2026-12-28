/**
 * API Routes pour les Rotations
 * GET /api/rotations - Liste des rotations (referentiel global)
 * POST /api/rotations - Creer une rotation
 */

import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import prisma from '@/lib/prisma'
import { createRotationSchema } from '@/lib/validations'
import { Prisma } from '@prisma/client'
import { requireAuthApi, requireAdminApi } from '@/lib/auth-utils'
import { etapesRotationInvalides, masquerItinerairesPrives, messageEtapesInvalides } from '@/lib/rotations/itp-etapes'
import { lireParametresListe } from '@/lib/cultures/pagination-liste'
import { anneesEnDouble, messageAnneesEnDouble } from '@/lib/rotations/numerotation'

/** Colonnes de `Rotation` sur lesquelles la liste peut être triée. */
const TRIS_ROTATION = Object.values(Prisma.RotationScalarFieldEnum)

// GET /api/rotations
export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id

  try {
    const { searchParams } = new URL(request.url)

    // Pagination et tri, bornés (une valeur inexploitable retombe sur le défaut)
    const { page, pageSize, skip, sortBy, sortOrder } = lireParametresListe(searchParams, {
      taillePageDefaut: 50,
      trisPermis: TRIS_ROTATION,
      triDefaut: 'id',
      ordreDefaut: 'asc',
    })

    // Filtres
    const search = searchParams.get('search') || ''
    const active = searchParams.get('active')

    // Construction du where
    const where: Prisma.RotationWhereInput = {}

    if (search) {
      where.OR = [
        { id: { contains: search, mode: 'insensitive' } },
        { notes: { contains: search, mode: 'insensitive' } },
      ]
    }

    if (active !== null && active !== undefined) {
      where.active = active === 'true'
    }

    // Requete avec comptage - optimisée avec select au lieu de include
    const [rotations, total] = await Promise.all([
      prisma.rotation.findMany({
        where,
        select: {
          id: true,
          active: true,
          nbAnnees: true,
          notes: true,
          details: {
            select: {
              id: true,
              annee: true,
              itpId: true,
              itp: {
                select: {
                  id: true,
                  userId: true,
                  partageCommunaute: true,
                  espece: {
                    select: {
                      id: true,
                      couleur: true,
                    },
                  },
                },
              },
            },
            orderBy: { annee: 'asc' },
          },
          _count: {
            select: {
              // BUG #16 (audit Marc 2026-05-15) : avant on comptait toutes
              // les planches reliées à la rotation (tous users) → on tombait
              // souvent à 0 pour le tenant courant et Marc voyait
              // « 0 planches » sur ses 5 rotations actives. On filtre
              // désormais sur `userId` du tenant.
              planches: { where: { userId } },
            },
          },
        },
        orderBy: { [sortBy]: sortOrder },
        skip,
        take: pageSize,
      }),
      prisma.rotation.count({ where }),
    ])

    return NextResponse.json({
      // Même masque que la fiche de la rotation ; l'auteur de l'itinéraire ne sort pas.
      data: rotations.map((rotation) => ({
        ...rotation,
        details: masquerItinerairesPrives(rotation.details, userId)
          .map(({ itp, ...etape }) => ({ ...etape, itp: itp && { id: itp.id, espece: itp.espece } })),
      })),
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
    })
  } catch (error) {
    console.error('GET /api/rotations error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des rotations', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

// POST /api/rotations
export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { error, session } = await requireAdminApi()
  if (error) return error

  try {
    const body = await request.json()

    // Validation
    const validationResult = createRotationSchema.safeParse(body)
    if (!validationResult.success) {
      return NextResponse.json(
        { error: 'Donnees invalides', details: validationResult.error.flatten() },
        { status: 400 }
      )
    }

    const { details, ...rotationData } = validationResult.data

    // Une étape par année du cycle : deux étapes sur la même année laissaient
    // un plan dont la vérification de rotation ne lisait que la dernière.
    const doubles = anneesEnDouble(details)
    if (doubles.length > 0) {
      return NextResponse.json({ error: messageAnneesEnDouble(doubles) }, { status: 400 })
    }

    // Chaque étape doit pointer un itinéraire réellement exploitable : sans ce
    // contrôle, un identifiant inexistant tombait en 500 (violation de clé
    // étrangère) et un itinéraire retiré du service entrait dans le plan.
    const etapesInvalides = await etapesRotationInvalides(prisma, session!.user.id, details)
    if (etapesInvalides.length > 0) {
      return NextResponse.json(
        { error: messageEtapesInvalides(etapesInvalides), etapes: etapesInvalides },
        { status: 400 }
      )
    }

    // Verifier si la rotation existe deja
    const existing = await prisma.rotation.findUnique({
      where: { id: rotationData.id },
    })

    if (existing) {
      return NextResponse.json(
        { error: `La rotation "${rotationData.id}" existe déjà` },
        { status: 409 }
      )
    }

    // Calculer nbAnnees si des details sont fournis
    const nbAnnees = details && details.length > 0
      ? Math.max(...details.map(d => d.annee))
      : rotationData.nbAnnees

    // Creation avec details - optimisée avec select
    const rotation = await prisma.rotation.create({
      data: {
        ...rotationData,
        nbAnnees,
        details: details ? {
          create: details.map(d => ({
            annee: d.annee,
            itpId: d.itpId,
          })),
        } : undefined,
      },
      select: {
        id: true,
        active: true,
        nbAnnees: true,
        notes: true,
        details: {
          select: {
            id: true,
            annee: true,
            itpId: true,
            itp: {
              select: {
                id: true,
                espece: {
                  select: {
                    id: true,
                    couleur: true,
                  },
                },
              },
            },
          },
          orderBy: { annee: 'asc' },
        },
      },
    })

    return NextResponse.json(rotation, { status: 201 })
  } catch (error) {
    console.error('POST /api/rotations error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la création de la rotation' },
      { status: 500 }
    )
  }
}
