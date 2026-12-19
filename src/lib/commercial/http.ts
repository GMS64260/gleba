import { NextResponse } from 'next/server'
import { ZodError } from 'zod'
import { ErreurCommerciale } from './regles'
import { corpsRefusFromage } from './refus-fromage'

export function erreurCommerciale(error: unknown) {
  // Fromage au lait écarté (422 confirmable) ou à DLC dépassée (409) : le code
  // permet à l'écran de demander la confirmation.
  const refusFromage = corpsRefusFromage(error)
  if (refusFromage) return NextResponse.json(refusFromage.corps, { status: refusFromage.status })
  if (error instanceof ErreurCommerciale) return NextResponse.json({ error: error.message }, { status: error.status })
  if (error instanceof ZodError) return NextResponse.json({ error: error.issues[0]?.message || 'Données invalides', details: error.flatten() }, { status: 400 })
  if (error instanceof SyntaxError) return NextResponse.json({ error: 'Corps JSON invalide' }, { status: 400 })
  console.error('Documents commerciaux : erreur interne', error)
  return NextResponse.json({ error: 'Impossible de traiter ce document. Réessayez après actualisation.' }, { status: 500 })
}
