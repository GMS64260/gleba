import { NextResponse } from 'next/server'
import { ZodError } from 'zod'
import { FicheModifieeAilleurs } from '@/lib/api/version-fiche'
import { ErreurCommande } from './service'

export function erreurCommande(error: unknown): NextResponse {
  if (error instanceof FicheModifieeAilleurs) return error.reponse()
  if (error instanceof ErreurCommande) return NextResponse.json({ error: error.message, ...(error.code && { code: error.code }) }, { status: error.status })
  if (error instanceof ZodError) return NextResponse.json({ error: error.issues[0]?.message || 'Vérifiez la saisie' }, { status: 400 })
  if (error instanceof SyntaxError) return NextResponse.json({ error: 'Corps JSON invalide' }, { status: 400 })
  console.error('Commandes : erreur interne', error)
  return NextResponse.json({ error: 'La demande n’a pas abouti. Réessayez dans un instant.' }, { status: 500 })
}
