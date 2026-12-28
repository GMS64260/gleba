/** Journal des encaissements d'une période. `?format=csv` : le détail, ou ses sous-totaux avec `contenu=sous-totaux`. */
import { NextRequest, NextResponse } from 'next/server'
import { bornesPeriode, refusDatesFiltre } from '@/lib/api/dates-filtre'
import { requireAuthApi } from '@/lib/auth-utils'
import { partAtelier } from '@/lib/comptabilite/journal-encaissements'
import { lignesDetail, lignesSousTotaux } from '@/lib/comptabilite/journal-encaissements-export'
import { chargerJournalEncaissements } from '@/lib/comptabilite/journal-encaissements.server'
import { MODULES_COMPTA, type ModuleCompta } from '@/lib/comptabilite/modules'
import { csvCell } from '@/lib/elevage/declarations-reglementaires'
import { dispositionTelechargement } from '@/lib/http/disposition-fichier'

/** Un exercice et demi : au-delà, la page demanderait des milliers de pièces d'un coup. */
const JOURS_MAX = 550

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  const q = new URL(request.url).searchParams
  const refus = refusDatesFiltre(q, 'debut', 'fin')
  if (refus) return refus
  const { gte, lte } = bornesPeriode(q.get('debut'), q.get('fin'))
  if (!gte || !lte) return NextResponse.json({ error: 'Choisissez le premier et le dernier jour de la période.' }, { status: 400 })
  if (lte < gte) return NextResponse.json({ error: 'La période finit avant de commencer.' }, { status: 400 })
  if (lte.getTime() - gte.getTime() > JOURS_MAX * 86_400_000) return NextResponse.json({ error: 'Choisissez une période de dix-huit mois au plus.' }, { status: 400 })
  const demande = q.get('atelier')
  if (demande && !(MODULES_COMPTA as readonly string[]).includes(demande)) return NextResponse.json({ error: 'Atelier inconnu.' }, { status: 400 })
  const atelier = (demande || null) as ModuleCompta | null
  try {
    const lu = await chargerJournalEncaissements(session.user.id, gte, lte)
    const journal = { ...lu, mouvements: lu.mouvements.flatMap((m) => partAtelier(m, atelier) ?? []) }
    if (q.get('format') !== 'csv') return NextResponse.json({ data: journal }, { headers: { 'Cache-Control': 'private, no-store' } })
    const sousTotaux = q.get('contenu') === 'sous-totaux'
    const lignes = sousTotaux ? lignesSousTotaux(journal.mouvements) : lignesDetail(journal)
    const texte = `\uFEFF${lignes.map((l) => l.map((v) => (typeof v === 'number' ? String(v).replace('.', ',') : csvCell(v))).join(';')).join('\r\n')}\r\n`
    const nom = `encaissements-${q.get('debut')}-${q.get('fin')}${atelier ? `-${atelier}` : ''}${sousTotaux ? '-sous-totaux' : ''}.csv`
    return new NextResponse(texte, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': dispositionTelechargement(nom), 'Cache-Control': 'private, no-store' } })
  } catch (e) {
    console.error('GET /api/comptabilite/encaissements error:', e)
    return NextResponse.json({ error: 'Le journal n’a pas pu être lu.' }, { status: 500 })
  }
}
