/** Les bâtiments du plan et les lots qui y logent : têtes, soins à faire, délais d'attente. */
import { NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { chargerElevageDesBatiments } from '@/lib/elevage/batiments.server'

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
