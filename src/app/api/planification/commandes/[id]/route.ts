/**
 * Une commande (#14).
 * GET   : la commande, pour préparer son bon de livraison.
 * PUT   : tout son contenu.
 * PATCH : { statut, motif? } (confirmer, livrer ou solder, annuler, rouvrir), ou { dateLivraison } (reporter).
 */
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { getUserId } from '@/lib/exploitation/garde-session'
import { erreurCommande, versionDemandee } from '@/lib/commandes/http'
import { contenuCommandeSchema, suiteCommandeSchema } from '@/lib/commandes/regles'
import { changerStatutCommande, lireCommande, modifierCommande, reporterCommande } from '@/lib/commandes/service'

type Contexte = { params: Promise<{ id: string }> }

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
    // `liberes` : ce que la commande, réduite, ne garde plus de côté ; l'écran le dit.
    const { liberes } = await modifierCommande(getUserId(session), (await params).id, contenuCommandeSchema.parse(corps), versionDemandee(corps))
    return NextResponse.json({ ok: true, data: { liberes } })
  } catch (error) {
    return erreurCommande(error)
  }
}

export async function PATCH(request: NextRequest, { params }: Contexte) {
  const { error, session } = await requireAuthApi(request)
  if (error) return error
  try {
    const corps = await request.json()
    const suite = suiteCommandeSchema.parse(corps), userId = getUserId(session), { id } = await params
    // `aReaffecter` : ce qu'une commande rouverte n'a pas pu reprendre de ses anciennes caisses.
    const aReaffecter = 'statut' in suite ? (await changerStatutCommande(userId, id, suite.statut, versionDemandee(corps), suite.motif)).aReaffecter : []
    if (!('statut' in suite)) await reporterCommande(userId, id, suite.dateLivraison, versionDemandee(corps))
    return NextResponse.json({ ok: true, data: { aReaffecter } })
  } catch (error) {
    return erreurCommande(error)
  }
}
