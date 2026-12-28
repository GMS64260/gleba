/** Une édition gardée d'un exercice clos, ou son fichier des écritures (`?format=fec`). */
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { reponseFec } from '@/lib/comptabilite/avec-cloture'
import { lireEdition, lireFecFige } from '@/lib/comptabilite/cloture.server'
import { INTROUVABLE, lireId, refus, type ContexteId } from '@/lib/comptabilite/reponses-patrimoine'

export async function GET(request: NextRequest, contexte: ContexteId) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const id = await lireId(contexte)
  if (!id) return INTROUVABLE('Clôture')
  try {
    if (request.nextUrl.searchParams.get('format') === 'fec') {
      const f = await lireFecFige(session.user.id, id)
      return f ? reponseFec(f.fec!, f.edition > 1 ? f.fecNom!.replace(/(\.\w+)$/, `-edition${f.edition}$1`) : f.fecNom!) : INTROUVABLE('Fichier des écritures')
    }
    const edition = await lireEdition(session.user.id, id)
    return edition ? NextResponse.json({ data: { ...edition, proprietaire: session.user.estProprietaireExploitation } }) : INTROUVABLE('Clôture')
  } catch (e) { return refus(e, 'GET /api/comptabilite/clotures/[id]') }
}
