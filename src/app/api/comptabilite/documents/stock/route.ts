import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import { chargerCatalogueDocument } from '@/lib/commercial/catalogue-stock'
import { signalerStocksPromis } from '@/lib/boutique/stock-promis'
import { signalerMisDeCote } from '@/lib/commandes/mis-de-cote'
import { normaliserDateApi } from '@/lib/validations/date-api'
import prisma from '@/lib/prisma'
import { erreurCommerciale } from '@/lib/commercial/http'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const date = normaliserDateApi(request.nextUrl.searchParams.get('date'))
  if (!date.ok) return NextResponse.json({ error: 'Date de livraison invalide' }, { status: 400 })
  try {
    const catalogue = await chargerCatalogueDocument(session.user.id, prisma, date.value ?? new Date())
    // Œufs, miel, fromage déjà promis à des commandes de la boutique, lots gardés pour
    // une autre commande de client : dit au choix du stock.
    const promis = await signalerStocksPromis(prisma, session.user.id, catalogue)
    return NextResponse.json({ data: await signalerMisDeCote(prisma, session.user.id, promis, request.nextUrl.searchParams.get('commande')) })
  }
  catch (cause) { return erreurCommerciale(cause) }
}
