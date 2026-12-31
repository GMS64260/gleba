/**
 * GET /api/stocks/fertilisants
 *
 * Le catalogue des fertilisants avec leurs teneurs (N, P2O5, K2O en % du
 * produit brut) et leur densité : ce qu'il faut au formulaire d'une
 * fertilisation pour proposer un choix et dire ce que l'apport représente.
 */
import { NextResponse } from 'next/server'

import { requireAuthApi } from '@/lib/auth-utils'
import { listerFertilisants } from '@/lib/fertilisation/catalogue'
import prisma from '@/lib/prisma'

export async function GET() {
  const { error } = await requireAuthApi()
  if (error) return error

  try {
    return NextResponse.json({ data: await listerFertilisants(prisma) })
  } catch (erreur) {
    console.error('GET /api/stocks/fertilisants error:', erreur)
    return NextResponse.json({ error: 'Erreur lors de la lecture du catalogue des fertilisants' }, { status: 500 })
  }
}
