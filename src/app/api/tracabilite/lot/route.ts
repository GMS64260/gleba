/** Suivi d'un lot : sources, produits issus, quantités restantes et destinataires. `?format=csv` : le tableur. */
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { lireRefLot } from '@/lib/blocage/blocage'
import { clientsVisibles, refusType, reponseErreur } from '@/lib/blocage/http'
import { lignesExport } from '@/lib/blocage/trace'
import { chargerTraceLot } from '@/lib/blocage/trace.server'
import { csvCell } from '@/lib/elevage/declarations-reglementaires'
import { dispositionDocument } from '@/lib/http/disposition-fichier'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const q = new URL(request.url).searchParams
  const lot = lireRefLot(q.get('type'), q.get('id'))
  if (!lot) return NextResponse.json({ error: 'Lot introuvable' }, { status: 404 })
  const refus = refusType(session, lot.type)
  if (refus) return refus
  const csv = q.get('format') === 'csv'
  if (csv && !clientsVisibles(session)) return NextResponse.json({ error: 'La liste des destinataires demande l’accès à la comptabilité, où se trouvent les clients.' }, { status: 403 })
  try {
    const trace = await chargerTraceLot(session.user.id, lot, clientsVisibles(session))
    if (!trace) return NextResponse.json({ error: 'Lot introuvable' }, { status: 404 })
    if (!csv) return NextResponse.json({ data: trace }, { headers: { 'Cache-Control': 'private, no-store' } })
    const texte = `\uFEFF${lignesExport(trace).map((l) => l.map((v) => (typeof v === 'number' ? String(v).replace('.', ',') : csvCell(v))).join(';')).join('\r\n')}\r\n`
    return new NextResponse(texte, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': dispositionDocument(request, `suivi-lot-${trace.lot.type}-${trace.lot.id}.csv`), 'Cache-Control': 'private, no-store' } })
  } catch (e) { return reponseErreur(e, 'GET /api/tracabilite/lot') }
}
