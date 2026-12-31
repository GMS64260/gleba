/** Un inventaire de stock : lecture ou export (GET `?format=csv`), saisie et validation (PUT), abandon d'un brouillon (DELETE). */
import { NextRequest, NextResponse } from 'next/server'
import { lireVersionLue } from '@/lib/api/version-fiche'
import { requireAuthApi } from '@/lib/auth-utils'
import { saisieInventaireSchema } from '@/lib/comptabilite/inventaire-stocks'
import { csvInventaire } from '@/lib/comptabilite/inventaire-stocks-export'
import { enregistrerInventaire, lireInventaire, supprimerBrouillon } from '@/lib/comptabilite/inventaire-stocks.server'
import { INTROUVABLE, invalide, lireId, refus, versionDemandee, type ContexteId } from '@/lib/comptabilite/reponses-patrimoine'
import { dispositionTelechargement } from '@/lib/http/disposition-fichier'

export async function GET(request: NextRequest, contexte: ContexteId) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const id = await lireId(contexte)
  if (!id) return INTROUVABLE('Inventaire')
  try {
    const i = await lireInventaire(session.user.id, id)
    if (!i) return INTROUVABLE('Inventaire')
    if (request.nextUrl.searchParams.get('format') !== 'csv') return NextResponse.json({ data: i })
    return new NextResponse(csvInventaire(i), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': dispositionTelechargement(`inventaire-stocks-${i.date}${i.edition > 1 ? `-edition-${i.edition}` : ''}.csv`), 'Cache-Control': 'private, no-store' } })
  } catch (e) { return refus(e, 'GET /api/comptabilite/inventaires/[id]') }
}

export async function PUT(request: NextRequest, contexte: ContexteId) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const id = await lireId(contexte)
  if (!id) return INTROUVABLE('Inventaire')
  const corps = await request.json().catch(() => null), lu = saisieInventaireSchema.safeParse(corps), version = versionDemandee(lireVersionLue(corps))
  if (!lu.success) return invalide(lu.error)
  if (version instanceof NextResponse) return version
  try {
    await enregistrerInventaire(session.user.id, session.user.name ?? null, id, lu.data, version)
    return NextResponse.json({ data: { id } })
  } catch (e) { return refus(e, 'PUT /api/comptabilite/inventaires/[id]') }
}

export async function DELETE(request: NextRequest, contexte: ContexteId) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const id = await lireId(contexte)
  if (!id) return INTROUVABLE('Inventaire')
  // La version du comptage affiché, si l'écran l'envoie : sans corps (ancien écran), rien n'est comparé.
  const version = versionDemandee(lireVersionLue(await request.json().catch(() => null)))
  if (version instanceof NextResponse) return version
  try {
    await supprimerBrouillon(session.user.id, id, version)
    return NextResponse.json({ data: { id } })
  } catch (e) { return refus(e, 'DELETE /api/comptabilite/inventaires/[id]') }
}
