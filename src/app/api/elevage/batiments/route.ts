/** Les bâtiments du plan et les lots qui y logent : têtes, soins à faire, délais d'attente. */
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import { chargerElevageDesBatiments } from '@/lib/elevage/batiments.server'
import { ErreurMouvementCheptel } from '@/lib/elevage/creation-mouvement-cheptel'
import { ajoutBatimentSchema } from '@/lib/elevage/placement'
import { ajouterBatiment } from '@/lib/elevage/placement.server'

export async function GET() {
  // Sans la requête : elle ferait compter cette lecture, faite à chaque fiche de lot et à chaque
  // vue 3D, dans le quota par adresse IP que se partagent factures, inventaires et registres.
  const { session, error } = await requireAuthApi()
  if (error) return error
  try {
    return NextResponse.json({ data: await chargerElevageDesBatiments(session.user.id) })
  } catch (err) {
    console.error('GET /api/elevage/batiments error:', err)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}

/** Ajoute un bâtiment au plan sans le dessiner. */
export const POST = creationRejouable(ajouter)

async function ajouter(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const corps = ajoutBatimentSchema.safeParse(await request.json().catch(() => null))
  if (!corps.success) return NextResponse.json({ error: 'Indiquez la largeur et la longueur du bâtiment, entre 0,3 et 500 mètres.' }, { status: 400 })
  try {
    return NextResponse.json({ data: await ajouterBatiment(session.user.id, corps.data) }, { status: 201 })
  } catch (err) {
    if (err instanceof ErreurMouvementCheptel) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('POST /api/elevage/batiments error:', err)
    return NextResponse.json({ error: 'Le bâtiment n’a pas été ajouté. Réessayez.' }, { status: 500 })
  }
}
