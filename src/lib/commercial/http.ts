import { NextResponse } from 'next/server'
import { ZodError } from 'zod'
import { ErreurCommerciale, ErreurFiscaliteChangee } from './regles'
import { corpsRefusFromage } from './refus-fromage'
import { corpsRefusStockPromis } from '@/lib/boutique/stock-promis'
import { ErreurCommandePartielle } from '@/lib/commandes/commande-partielle'

export function erreurCommerciale(error: unknown) {
  // Fromage au lait écarté (422 confirmable) ou à DLC dépassée (409) : le code
  // permet à l'écran de demander la confirmation.
  const refusFromage = corpsRefusFromage(error)
  if (refusFromage) return NextResponse.json(refusFromage.corps, { status: refusFromage.status })
  // Stock promis à des commandes de la boutique (422 confirmable).
  const refusPromis = corpsRefusStockPromis(error)
  if (refusPromis) return NextResponse.json(refusPromis.corps, { status: refusPromis.status })
  // Bon qui livre moins que sa commande (422 confirmable).
  if (error instanceof ErreurCommandePartielle) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
  // Pièce établie avec une autre TVA (422 confirmable, taux à choisir si ses lignes n'en portent pas).
  if (error instanceof ErreurFiscaliteChangee) return NextResponse.json({ error: error.message, code: error.code, tauxRequis: error.tauxRequis, lignesSansTaux: error.lignesSansTaux }, { status: error.status })
  if (error instanceof ErreurCommerciale) return NextResponse.json({ error: error.message }, { status: error.status })
  if (error instanceof ZodError) return NextResponse.json({ error: error.issues[0]?.message || 'Données invalides', details: error.flatten() }, { status: 400 })
  if (error instanceof SyntaxError) return NextResponse.json({ error: 'Corps JSON invalide' }, { status: 400 })
  console.error('Documents commerciaux : erreur interne', error)
  return NextResponse.json({ error: 'Impossible de traiter ce document. Réessayez après actualisation.' }, { status: 500 })
}
