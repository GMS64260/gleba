/** Paiement d'une échéance entière, capital et charges (POST), ou son annulation motivée (DELETE). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAuthApi } from '@/lib/auth-utils'
import { annulerPaiementEcheance, payerEcheance } from '@/lib/comptabilite/emprunts.server'
import { INTROUVABLE, invalide, lireId, refus, type ContexteId } from '@/lib/comptabilite/reponses-patrimoine'
import { nouveauReglementSchema } from '@/lib/validations/reglements'

const paiementSchema = nouveauReglementSchema.pick({ date: true, modeReglement: true, reference: true, cleIdempotence: true })
const annulationSchema = z.object({ motif: z.string().trim().min(3, 'Indiquez pourquoi, en quelques mots.').max(500), nature: z.enum(['erreur', 'rejet']).default('erreur') })
const lectureSeule = (u: { peutEcrireExploitation?: boolean; impersonatedBy?: unknown }) => u.peutEcrireExploitation === false || u.impersonatedBy
const REFUS = () => NextResponse.json({ error: 'Cette session est en lecture seule.' }, { status: 403 })

export async function POST(request: NextRequest, contexte: ContexteId) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  if (lectureSeule(session.user)) return REFUS()
  const id = await lireId(contexte)
  if (!id) return INTROUVABLE('Échéance')
  const lu = paiementSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return invalide(lu.error)
  if (lu.data.modeReglement === 'À crédit') return NextResponse.json({ error: 'Choisissez un mode de paiement.' }, { status: 400 })
  try {
    await payerEcheance(session.user.id, session.user.acteurId ?? session.user.id, id, { ...lu.data, modeReglement: lu.data.modeReglement })
    return NextResponse.json({ data: { id } }, { status: 201 })
  } catch (e) { return refus(e, 'POST /api/comptabilite/emprunts/echeances/[id]/paiement') }
}

export async function DELETE(request: NextRequest, contexte: ContexteId) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  if (lectureSeule(session.user)) return REFUS()
  const id = await lireId(contexte)
  if (!id) return INTROUVABLE('Échéance')
  const lu = annulationSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return invalide(lu.error)
  try {
    await annulerPaiementEcheance(session.user.id, session.user.acteurId ?? session.user.id, id, lu.data.motif, lu.data.nature)
    return NextResponse.json({ data: { id } })
  } catch (e) { return refus(e, 'DELETE /api/comptabilite/emprunts/echeances/[id]/paiement') }
}
