/** Biens durables : liste, amortissements et achats à compléter (GET `?au`), nouvelle fiche (POST). */
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import { immobilisationSchema } from '@/lib/comptabilite/amortissements'
import { enregistrerImmobilisation, lireImmobilisations } from '@/lib/comptabilite/immobilisations.server'
import { dernierExerciceClos } from '@/lib/comptabilite/cloture.server'
import { invalide, refus } from '@/lib/comptabilite/reponses-patrimoine'
import { jourCivilStocke } from '@/lib/jour-civil'

const ANNEE = /^(19[5-9]\d|20\d{2})$/
export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const annee = request.nextUrl.searchParams.get('annee'), ceSoir = jourCivilStocke(new Date())!
  if (annee !== null && !ANNEE.test(annee)) return NextResponse.json({ error: 'Choisissez une année valide.' }, { status: 400 })
  // Une année finie s'arrête au 31 décembre ; celle en cours, à ce soir ; une année à venir se lit d'avance.
  const jour = annee === null || annee === ceSoir.slice(0, 4) ? ceSoir : `${annee}-12-31`
  try {
    const [lues, exerciceClos] = await Promise.all([lireImmobilisations(session.user.id, jour), dernierExerciceClos(session.user.id)])
    return NextResponse.json({ data: { jour, exerciceClos, ...lues } })
  } catch (e) { return refus(e, 'GET /api/comptabilite/immobilisations') }
}

export const POST = creationRejouable(creer)
async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const lu = immobilisationSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return invalide(lu.error)
  try {
    return NextResponse.json({ data: { id: await enregistrerImmobilisation(session.user.id, session.user.name ?? null, null, lu.data) } }, { status: 201 })
  } catch (e) { return refus(e, 'POST /api/comptabilite/immobilisations') }
}
