/**
 * Commandes des clients (#14).
 * GET  : commandes à honorer, semaine par semaine, avec ce que les récoltes couvrent.
 *        `?historique=1` : commandes livrées ou annulées.
 * POST : nouvelle commande, `confirmee` si le client a déjà donné son accord.
 */
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { getUserId } from '@/lib/exploitation/garde-session'
import { erreurCommande } from '@/lib/commandes/http'
import { contenuCommandeSchema } from '@/lib/commandes/regles'
import { chargerHistorique, chargerTableauCommandes, creerCommande } from '@/lib/commandes/service'

export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi(request)
  if (error) return error
  try {
    const userId = getUserId(session)
    if (request.nextUrl.searchParams.get('historique') === '1') return NextResponse.json({ data: await chargerHistorique(userId) })
    return NextResponse.json({ data: await chargerTableauCommandes(userId) })
  } catch (error) {
    return erreurCommande(error)
  }
}

export async function POST(request: NextRequest) {
  const { error, session } = await requireAuthApi(request)
  if (error) return error
  try {
    const corps = await request.json()
    const contenu = contenuCommandeSchema.parse(corps)
    return NextResponse.json({ data: await creerCommande(getUserId(session), contenu, corps?.confirmee === true) }, { status: 201 })
  } catch (error) {
    return erreurCommande(error)
  }
}
