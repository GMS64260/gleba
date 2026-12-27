/**
 * GET /api/comptabilite/impayees
 *
 * Créances de tous les exercices, avec le calcul du bilan (`chargerEncoursCompta`).
 * L'écran additionnait des listes plafonnées à 1 000 et 5 000 lignes : au-delà,
 * son total tombait sous celui du bilan (FB-IBPVRH).
 */
import { NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { deviseCouranteExploitation } from '@/lib/comptabilite/devise-reglement'
import { chargerEncoursCompta, FIN_DES_TEMPS } from '@/lib/comptabilite/encours'
import { detaillerImpayees } from '@/lib/comptabilite/ventilation-impayees'

export async function GET() {
  const { session, error } = await requireAuthApi()
  if (error) return error
  try {
    const userId = session.user.id
    const devise = deviseCouranteExploitation(
      await prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } }),
    )
    const { creances } = await chargerEncoursCompta(userId, null, FIN_DES_TEMPS, devise)
    return NextResponse.json(detaillerImpayees(creances.items, devise))
  } catch (e) {
    console.error('GET /api/comptabilite/impayees error:', e)
    return NextResponse.json({ error: 'Impossible de charger les créances.' }, { status: 500 })
  }
}
