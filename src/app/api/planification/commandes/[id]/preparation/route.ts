/** PUT : état, responsable et lots mis de côté pour une commande. Ne sort aucun stock. */
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { getUserId } from '@/lib/exploitation/garde-session'
import { erreurCommande, versionDemandee } from '@/lib/commandes/http'
import { enregistrerPreparation } from '@/lib/commandes/preparation'
import { preparationSchema } from '@/lib/commandes/regles'

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { error, session } = await requireAuthApi(request)
  if (error) return error
  try {
    const corps = await request.json()
    await enregistrerPreparation(getUserId(session), (await params).id, preparationSchema.parse(corps), versionDemandee(corps))
    return NextResponse.json({ ok: true })
  } catch (error) {
    return erreurCommande(error)
  }
}
