/** Paiement d'une échéance entière, capital et charges (POST), ou son annulation motivée (DELETE). */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAuthApi } from '@/lib/auth-utils'
import { CODE_FICHE_CHANGEE } from '@/lib/api/etat-vu'
import { annulerPaiementEcheance, EcheanceChangee, payerEcheance } from '@/lib/comptabilite/emprunts.server'
import { INTROUVABLE, invalide, lireId, refus, type ContexteId } from '@/lib/comptabilite/reponses-patrimoine'
import { nouveauReglementSchema } from '@/lib/validations/reglements'

// `vu` : l'empreinte de l'échéance que l'écran montrait (`LigneEcheance.vu`) ; absente d'un ancien écran, rien n'est comparé.
const vu = z.string().max(64).optional()
const paiementSchema = nouveauReglementSchema.pick({ date: true, modeReglement: true, reference: true, cleIdempotence: true }).extend({ vu })
const annulationSchema = z.object({ motif: z.string().trim().min(3, 'Indiquez pourquoi, en quelques mots.').max(500), nature: z.enum(['erreur', 'rejet']).default('erreur'), vu })
/** L'échéance a changé depuis son affichage : l'écran referme la question et relit. */
const changee = (e: unknown) => (e instanceof EcheanceChangee ? NextResponse.json({ error: e.message, code: CODE_FICHE_CHANGEE }, { status: 409 }) : null)
const lectureSeule = (u: { peutEcrireExploitation?: boolean; impersonatedBy?: unknown }) => u.peutEcrireExploitation === false || u.impersonatedBy
const REFUS = () => NextResponse.json({ error: 'Cette session est en lecture seule.' }, { status: 403 })

export async function POST(request: NextRequest, contexte: ContexteId) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  if (lectureSeule(session.user)) return REFUS()
  const id = await lireId(contexte)
  if (!id) return INTROUVABLE('Échéance')
  const lu = paiementSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return invalide(lu.error)
  try {
    await payerEcheance(session.user.id, session.user.acteurId ?? session.user.id, id, lu.data)
    return NextResponse.json({ data: { id } }, { status: 201 })
  } catch (e) { return changee(e) ?? refus(e, 'POST /api/comptabilite/emprunts/echeances/[id]/paiement') }
}

export async function DELETE(request: NextRequest, contexte: ContexteId) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  if (lectureSeule(session.user)) return REFUS()
  const id = await lireId(contexte)
  if (!id) return INTROUVABLE('Échéance')
  const lu = annulationSchema.safeParse(await request.json().catch(() => null))
  if (!lu.success) return invalide(lu.error)
  try {
    await annulerPaiementEcheance(session.user.id, session.user.acteurId ?? session.user.id, id, lu.data.motif, lu.data.nature, lu.data.vu)
    return NextResponse.json({ data: { id } })
  } catch (e) { return changee(e) ?? refus(e, 'DELETE /api/comptabilite/emprunts/echeances/[id]/paiement') }
}
