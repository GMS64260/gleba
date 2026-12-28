/** PATCH : un geste sur une échéance administrative (faite, reportée, annulée, rouverte, modifiée). */
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { FicheModifieeAilleurs, lireVersionLue } from '@/lib/api/version-fiche'
import { gesteEcheanceSchema } from '@/lib/elevage/echeances-administratives'
import { traiterEcheance } from '@/lib/elevage/echeances-administratives.server'
import { ErreurElevage } from '@/lib/elevage/erreurs'
import { corpsRefusElevage } from '@/lib/elevage/sortie-animal.server'
import { ErreurFichierJustificatif } from '@/lib/elevage/justificatif-fichier.server'

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { error, session } = await requireAuthApi(request)
  if (error) return error
  const { id } = await params
  const corps: unknown = await request.json().catch(() => null)
  const lu = gesteEcheanceSchema.safeParse(corps), version = lireVersionLue(corps)
  if (!lu.success) return NextResponse.json({ error: lu.error.issues[0].message, champ: lu.error.issues[0].path[0] }, { status: 400 })
  if (!version.ok) return NextResponse.json({ error: version.erreur }, { status: 400 })
  try {
    return NextResponse.json({ data: await traiterEcheance(session.user.id, session.user.name ?? null, id, lu.data, version.version) })
  } catch (e) {
    if (e instanceof FicheModifieeAilleurs) return e.reponse()
    if (e instanceof ErreurElevage) return NextResponse.json(corpsRefusElevage(e), { status: e.status })
    if (e instanceof ErreurFichierJustificatif) return NextResponse.json({ error: e.message }, { status: 409 })
    console.error('PATCH /api/elevage/administration/echeances/[id] :', e)
    return NextResponse.json({ error: 'L’échéance n’a pas pu être enregistrée.' }, { status: 500 })
  }
}
