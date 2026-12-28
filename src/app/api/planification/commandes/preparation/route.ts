/** GET : feuille de préparation d'un jour, `?jour=AAAA-MM-JJ&tournee=`. Sans jour : le prochain à servir. */
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { getUserId } from '@/lib/exploitation/garde-session'
import { erreurCommande } from '@/lib/commandes/http'
import { chargerPreparation } from '@/lib/commandes/preparation'
import { jourLivraisonSchema } from '@/lib/commandes/regles'

export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi(request)
  if (error) return error
  try {
    const q = request.nextUrl.searchParams
    const jour = q.get('jour') ? jourLivraisonSchema.parse(q.get('jour')) : null
    return NextResponse.json({ data: await chargerPreparation(getUserId(session), { jour, tournee: q.get('tournee') }) })
  } catch (error) {
    return erreurCommande(error)
  }
}
