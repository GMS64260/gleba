/**
 * Une commande (#14).
 * GET   : la commande, pour préparer son bon de livraison.
 * PUT   : tout son contenu.
 * PATCH : { statut } seul (confirmer, livrer, annuler, rouvrir).
 */
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAuthApi } from '@/lib/auth-utils'
import { getUserId } from '@/lib/exploitation/garde-session'
import { lireVersionLue } from '@/lib/api/version-fiche'
import { erreurCommande } from '@/lib/commandes/http'
import { STATUTS_COMMANDE, contenuCommandeSchema } from '@/lib/commandes/regles'
import { ErreurCommande, changerStatutCommande, lireCommande, modifierCommande } from '@/lib/commandes/service'

type Contexte = { params: Promise<{ id: string }> }

function versionLue(corps: unknown) {
  const lecture = lireVersionLue(corps)
  if (!lecture.ok) throw new ErreurCommande(lecture.erreur, 400)
  return lecture.version
}

export async function GET(request: NextRequest, { params }: Contexte) {
  const { error, session } = await requireAuthApi(request)
  if (error) return error
  try {
    return NextResponse.json({ data: await lireCommande(getUserId(session), (await params).id) })
  } catch (error) {
    return erreurCommande(error)
  }
}

export async function PUT(request: NextRequest, { params }: Contexte) {
  const { error, session } = await requireAuthApi(request)
  if (error) return error
  try {
    const corps = await request.json()
    await modifierCommande(getUserId(session), (await params).id, contenuCommandeSchema.parse(corps), versionLue(corps))
    return NextResponse.json({ ok: true })
  } catch (error) {
    return erreurCommande(error)
  }
}

export async function PATCH(request: NextRequest, { params }: Contexte) {
  const { error, session } = await requireAuthApi(request)
  if (error) return error
  try {
    const corps = await request.json()
    const { statut } = z.object({ statut: z.enum(STATUTS_COMMANDE) }).parse(corps)
    await changerStatutCommande(getUserId(session), (await params).id, statut, versionLue(corps))
    return NextResponse.json({ ok: true })
  } catch (error) {
    return erreurCommande(error)
  }
}
