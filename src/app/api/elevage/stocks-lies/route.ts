/** GET — stocks de l'élevage qu'un produit de la boutique peut vendre. */
import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { requireAuthApi } from '@/lib/auth-utils'
import { typesStockLieOuverts } from '@/lib/boutique/acces-stock-lie'
import { listerStocksLiables } from '@/lib/boutique/stock-lie-disponible'

export async function GET() {
  const { error, session } = await requireAuthApi()
  if (error) return error
  // Le catalogue agrège plusieurs ateliers et peut dépasser le délai par défaut de cinq secondes.
  const stocks = await prisma.$transaction((tx) => listerStocksLiables(tx, session!.user.id), { timeout: 30000 })
  // Les fruits viennent du verger : un membre qui n'a que l'élevage ne les lit pas.
  const ouverts: readonly string[] = typesStockLieOuverts(session)
  return NextResponse.json(stocks.filter((s) => ouverts.includes(s.type)), { headers: { 'Cache-Control': 'private, no-store' } })
}
