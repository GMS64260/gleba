import { NextResponse } from 'next/server'
import { ZodError } from 'zod'
import { ErreurCommerciale, ErreurFiscaliteChangee } from './regles'
import { corpsRefusFromage } from './refus-fromage'
import { corpsRefusStockPromis } from '@/lib/boutique/stock-promis'
import { ErreurStockMisDeCote } from '@/lib/commandes/mis-de-cote'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'
import { StockFromageError } from '@/lib/elevage/stock-fromage'
import { StockRucheError } from '@/lib/elevage/stock-ruche'

/** Miel ou fromage manquant à la date du bon ou de la facture : le motif est dit, comme pour les autres stocks. */
export const refusStockElevage = (error: unknown) =>
  (error instanceof StockRucheError || error instanceof StockFromageError ? NextResponse.json({ error: error.message }, { status: error.status }) : null)

export function erreurCommerciale(error: unknown) {
  const clos = refusExerciceClos(error)
  if (clos) return clos
  // Fromage au lait écarté (422 confirmable) ou à DLC dépassée (409) : le code
  // permet à l'écran de demander la confirmation.
  const refusFromage = corpsRefusFromage(error)
  if (refusFromage) return NextResponse.json(refusFromage.corps, { status: refusFromage.status })
  // Stock promis à des commandes de la boutique (422 confirmable).
  const refusPromis = corpsRefusStockPromis(error)
  if (refusPromis) return NextResponse.json(refusPromis.corps, { status: refusPromis.status })
  // Pièce établie avec une autre TVA (422 confirmable, taux à choisir si ses lignes n'en portent pas).
  if (error instanceof ErreurFiscaliteChangee) return NextResponse.json({ error: error.message, code: error.code, tauxRequis: error.tauxRequis, lignesSansTaux: error.lignesSansTaux }, { status: error.status })
  // Lot mis de côté pour une autre commande (422 confirmable).
  if (error instanceof ErreurStockMisDeCote) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
  const refusElevage = refusStockElevage(error)
  if (refusElevage) return refusElevage
  if (error instanceof ErreurCommerciale) return NextResponse.json({ error: error.message }, { status: error.status })
  if (error instanceof ZodError) return NextResponse.json({ error: error.issues[0]?.message || 'Données invalides', details: error.flatten() }, { status: 400 })
  if (error instanceof SyntaxError) return NextResponse.json({ error: 'Corps JSON invalide' }, { status: 400 })
  console.error('Documents commerciaux : erreur interne', error)
  return NextResponse.json({ error: 'Impossible de traiter ce document. Réessayez après actualisation.' }, { status: 500 })
}
