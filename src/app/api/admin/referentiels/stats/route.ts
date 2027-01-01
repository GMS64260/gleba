/**
 * API Admin - Stats référentiels
 * GET /api/admin/referentiels/stats
 */

import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { requireAdminApi } from '@/lib/auth-utils'

export async function GET() {
  const { error } = await requireAdminApi()
  if (error) return error

  try {
    const [
      familles,
      fournisseurs,
      especes,
      varietes,
      itps,
      fertilisants,
      associations,
      rotations,
    ] = await Promise.all([
      prisma.famille.count(),
      prisma.fournisseur.count({ where: { userId: null } }),
      prisma.espece.count(),
      prisma.variete.count(),
      prisma.iTP.count(),
      prisma.fertilisant.count({ where: { userId: null } }),
      prisma.association.count(),
      prisma.rotation.count(),
    ])

    return NextResponse.json({
      familles,
      fournisseurs,
      especes,
      varietes,
      itps,
      fertilisants,
      associations,
      rotations,
    })
  } catch (error) {
    console.error('GET /api/admin/referentiels/stats error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des statistiques' },
      { status: 500 }
    )
  }
}
