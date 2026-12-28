import { NextResponse } from 'next/server'
import { ZodError } from 'zod'
import { FicheModifieeAilleurs, lireVersionLue, type VersionLue } from '@/lib/api/version-fiche'
import { ErreurCommande } from './service'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

/** Version de la commande que l'écran a lue. */
export function versionDemandee(corps: unknown): VersionLue {
  const lecture = lireVersionLue(corps)
  if (!lecture.ok) throw new ErreurCommande(lecture.erreur, 400)
  return lecture.version
}

export function erreurCommande(error: unknown): NextResponse {
  const clos = refusExerciceClos(error)
  if (clos) return clos
  if (error instanceof FicheModifieeAilleurs) return error.reponse()
  if (error instanceof ErreurCommande) return NextResponse.json({ error: error.message, ...(error.code && { code: error.code }) }, { status: error.status })
  if (error instanceof ZodError) return NextResponse.json({ error: error.issues[0]?.message || 'Vérifiez la saisie' }, { status: 400 })
  if (error instanceof SyntaxError) return NextResponse.json({ error: 'Corps JSON invalide' }, { status: 400 })
  console.error('Commandes : erreur interne', error)
  return NextResponse.json({ error: 'La demande n’a pas abouti. Réessayez dans un instant.' }, { status: 500 })
}
