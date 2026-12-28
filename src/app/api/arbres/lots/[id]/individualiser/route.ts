/**
 * POST /api/arbres/lots/[id]/individualiser
 * { effectifVu, nombre?, base?, premier?, date, type?, rang?, placeDepart?, simuler }
 *
 * `simuler` rend les noms et ce que les fiches reprennent, sans rien écrire.
 * Un second envoi ne crée rien : l'effectif lu n'est plus celui du lot.
 */
import { NextRequest, NextResponse } from "next/server"
import { creationRejouable } from "@/lib/api/creation-rejouable"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { invalidateKpi } from "@/lib/kpi/cache"
import { verrouillerStockCommercial } from "@/lib/stocks/verrou-commercial"
import { ErreurVerger } from "@/lib/verger/erreur"
import { individualiserLot, planIndividualisation } from "@/lib/verger/individualiser-lot"
import { lotSousVerrou } from "@/lib/verger/mouvements-lot.server"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

interface Params { params: Promise<{ id: string }> }

export const POST = creationRejouable(creer)

async function creer(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id
  try {
    const id = Number((await params).id)
    if (!Number.isInteger(id) || id <= 0) throw new ErreurVerger("Lot invalide", 400)
    const corps = await request.json().catch(() => ({}))
    const lire = async (db: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => ({
      parcelleGeo: await db.parcelleGeo.findFirst({ where: { userId, lotsArbres: { some: { id } } }, select: { nom: true } }),
    })
    if (corps?.simuler !== false) {
      const plan = await prisma.$transaction(async (tx) => {
        const lot = await tx.lotArbres.findFirst({ where: { id, userId } })
        if (!lot) throw new ErreurVerger("Lot introuvable", 404)
        return (await planIndividualisation(tx, userId, { ...lot, ...await lire(tx) }, corps)).plan
      })
      return NextResponse.json({ ...plan, simulation: true })
    }
    const resultat = await prisma.$transaction(async (tx) => {
      await verrouillerStockCommercial(tx, userId)
      const lot = await lotSousVerrou(tx, userId, id)
      return individualiserLot(tx, userId, { ...lot, ...await lire(tx) }, corps)
    }, { timeout: 60_000 })
    invalidateKpi(userId)
    return NextResponse.json(resultat, { status: 201 })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
    console.error("POST /api/arbres/lots/[id]/individualiser error:", err)
    return NextResponse.json({ error: "Les fiches n’ont pas été créées. Le lot n’a pas changé." }, { status: 500 })
  }
}
