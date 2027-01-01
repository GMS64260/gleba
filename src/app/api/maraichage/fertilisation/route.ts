/**
 * GET /api/maraichage/fertilisation?annee=2026
 *
 * Ce que chaque planche a reçu en azote, en phosphore et en potasse sur
 * l'année : fertilisations saisies au journal et lignes importées, converties
 * d'après les teneurs des fiches de fertilisant (`src/lib/fertilisation/`).
 * `bilan` : pour la campagne de la même année, ce que les cultures de chaque
 * planche demandent, ce qu'elle a reçu, et l'écart.
 */
import { NextRequest, NextResponse } from 'next/server'

import { lireAnnee } from '@/lib/api/annee'
import { requireAuthApi } from '@/lib/auth-utils'
import { chargerBilan } from '@/lib/fertilisation/charger-bilan'
import { chargerSyntheseApports } from '@/lib/fertilisation/synthese'
import prisma from '@/lib/prisma'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { annee } = lireAnnee(new URL(request.url).searchParams)
    const [apports, bilan] = await Promise.all([
      chargerSyntheseApports(prisma, session.user.id, annee),
      chargerBilan(prisma, session.user.id, annee),
    ])
    return NextResponse.json({ ...apports, bilan })
  } catch (erreur) {
    console.error('GET /api/maraichage/fertilisation error:', erreur)
    return NextResponse.json({ error: 'Erreur lors du calcul des apports' }, { status: 500 })
  }
}
