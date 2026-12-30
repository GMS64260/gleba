/** L'élevage de la carte des parcelles : soins à faire, délais d'attente, bâtiments, lots sans parcelle. */
import { NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { chargerElevageDeLaCarte } from '@/lib/elevage/carte.server'

export async function GET() {
  // Sans la requête, comme `GET /api/elevage/batiments` : la carte se relit à chaque déplacement,
  // et chaque lecture entamerait le quota par adresse IP partagé par toute la ferme.
  const { session, error } = await requireAuthApi()
  if (error) return error
  try {
    return NextResponse.json({ data: await chargerElevageDeLaCarte(session.user.id) })
  } catch (err) {
    console.error('GET /api/elevage/carte error:', err)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}
