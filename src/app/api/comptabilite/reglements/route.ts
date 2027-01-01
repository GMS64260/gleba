import { lireJsonBorne } from '@/lib/comptabilite/requete-bornee'
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import {
  cibleReglementSchema,
  nouveauReglementSchema,
  annulerReglementSchema,
  corrigerReglementSchema,
} from '@/lib/validations/reglements'
import {
  lireReglements,
  enregistrerReglement,
  annulerReglement,
  corrigerReglementSansEffet,
} from '@/lib/comptabilite/reglements'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
import { RefusAnnulationReglement } from '@/lib/comptabilite/annulation-reglement'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'
function erreurReponse(e: unknown) {
  const clos = refusExerciceClos(e)
  if (clos) return clos
  // Un refus d'annulation porte son code : corrigé depuis l'ouverture, ou déjà annulé autrement.
  if (e instanceof ErreurReglement)
    return NextResponse.json({ error: e.message, ...(e instanceof RefusAnnulationReglement ? { code: e.code } : {}) }, { status: e.status })
  // Ne jamais imprimer une charge bancaire, une clé ou un jeton de connexion.
  console.error('/api/comptabilite/reglements error:', e instanceof Error ? e.name : 'inconnue')
  return NextResponse.json(
    { error: 'Le règlement n’a pas été enregistré. Actualisez puis réessayez.' },
    { status: 500 },
  )
}
export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const cible = cibleReglementSchema.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!cible.success) return NextResponse.json({ error: 'Pièce invalide' }, { status: 400 })
  try {
    return NextResponse.json(await lireReglements(session.user.id, cible.data))
  } catch (e) {
    return erreurReponse(e)
  }
}
export async function POST(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  if (session.user.peutEcrireExploitation === false || session.user.impersonatedBy)
    return NextResponse.json({ error: 'Cette session est en lecture seule.' }, { status: 403 })
  let donnees: unknown
  try {
    donnees = await lireJsonBorne(request, 16384)
  } catch (e) {
    return erreurReponse(e)
  }
  const entree = nouveauReglementSchema.safeParse(donnees)
  if (!entree.success)
    return NextResponse.json(
      { error: 'Données invalides', details: entree.error.flatten() },
      { status: 400 },
    )
  try {
    return NextResponse.json(
      {
        data: await enregistrerReglement(
          session.user.id,
          session.user.acteurId ?? session.user.id,
          entree.data,
        ),
      },
      { status: 201 },
    )
  } catch (e) {
    return erreurReponse(e)
  }
}
export async function DELETE(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  if (session.user.peutEcrireExploitation === false || session.user.impersonatedBy)
    return NextResponse.json({ error: 'Cette session est en lecture seule.' }, { status: 403 })
  let donnees: unknown
  try {
    donnees = await lireJsonBorne(request, 16384)
  } catch (e) {
    return erreurReponse(e)
  }
  const entree = annulerReglementSchema.safeParse(donnees)
  if (!entree.success)
    return NextResponse.json({ error: 'Motif d’annulation requis.' }, { status: 400 })
  try {
    await annulerReglement(
      session.user.id,
      session.user.acteurId ?? session.user.id,
      entree.data.id,
      entree.data.motif,
      entree.data.nature,
      { referenceLue: entree.data.referenceLue, notesLue: entree.data.notesLue },
    )
    return NextResponse.json({ success: true })
  } catch (e) {
    return erreurReponse(e)
  }
}

/** Corrige la référence ou la note d'un règlement, sans annulation ni nouvelle écriture. */
export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  if (session.user.peutEcrireExploitation === false || session.user.impersonatedBy)
    return NextResponse.json({ error: 'Cette session est en lecture seule.' }, { status: 403 })
  let donnees: unknown
  try {
    donnees = await lireJsonBorne(request, 16384)
  } catch (e) {
    return erreurReponse(e)
  }
  const entree = corrigerReglementSchema.safeParse(donnees)
  if (!entree.success)
    return NextResponse.json(
      { error: 'Seules la référence et la note d’un règlement se corrigent ici.' },
      { status: 400 },
    )
  try {
    return NextResponse.json({ data: await corrigerReglementSansEffet(session.user.id, entree.data) })
  } catch (e) {
    return erreurReponse(e)
  }
}
