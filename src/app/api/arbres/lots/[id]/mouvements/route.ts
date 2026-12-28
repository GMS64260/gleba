/**
 * Mouvements d'un lot d'arbres.
 * GET    /api/arbres/lots/[id]/mouvements                  historique et bilan
 * POST   { type: "perte" | "ajout", quantite, date, motif?, notes?, effectifVu? }
 * DELETE ?mouvementId=N                                    annule le dernier
 */
import { NextRequest, NextResponse } from "next/server"
import { creationRejouable } from "@/lib/api/creation-rejouable"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { invalidateKpi } from "@/lib/kpi/cache"
import { verrouillerStockCommercial } from "@/lib/stocks/verrou-commercial"
import { ErreurVerger } from "@/lib/verger/erreur"
import { bilanLot, lireQuantiteMouvement } from "@/lib/verger/mouvements-lot"
import { annulerDernierMouvement, enregistrerMouvementLot, jourMouvement, lotSousVerrou } from "@/lib/verger/mouvements-lot.server"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

interface Params { params: Promise<{ id: string }> }

const refuser = (err: unknown, quoi: string) => {
  const clos = refusExerciceClos(err)
  if (clos) return clos
  if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
  console.error(`${quoi} error:`, err)
  return NextResponse.json({ error: "Le mouvement n’a pas été enregistré." }, { status: 500 })
}

async function lireId({ params }: Params): Promise<number> {
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) throw new ErreurVerger("Lot invalide", 400)
  return id
}

export async function GET(_request: NextRequest, contexte: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id
  try {
    const id = await lireId(contexte)
    const lot = await prisma.lotArbres.findFirst({ where: { id, userId }, select: { id: true, nom: true, effectif: true, closLe: true, datePlantation: true } })
    if (!lot) return NextResponse.json({ error: "Lot introuvable" }, { status: 404 })
    const [mouvements, arbres] = await Promise.all([
      prisma.mouvementLotArbres.findMany({ where: { userId, lotArbresId: id }, orderBy: { id: "desc" } }),
      prisma.arbre.findMany({ where: { userId, lotOrigineId: id }, select: { id: true, nom: true, etat: true }, orderBy: { id: "asc" } }),
    ])
    return NextResponse.json({ lot, mouvements, arbres, bilan: bilanLot(lot.effectif, mouvements) })
  } catch (err) {
    return refuser(err, "GET /api/arbres/lots/[id]/mouvements")
  }
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest, contexte: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id
  try {
    const id = await lireId(contexte)
    const corps = await request.json().catch(() => ({}))
    const type = corps?.type
    if (type !== "perte" && type !== "ajout") throw new ErreurVerger("Choisissez une perte ou un ajout.", 400, "type")
    const resultat = await prisma.$transaction(async (tx) => {
      await verrouillerStockCommercial(tx, userId)
      const lot = await lotSousVerrou(tx, userId, id)
      if (type === "ajout" && lot.closLe) throw new ErreurVerger("Ce lot est clos : rouvrez-le avant d’y ajouter des plants.", 409)
      if (corps.effectifVu !== undefined && Number(corps.effectifVu) !== lot.effectif) {
        throw new ErreurVerger(`Ce lot compte maintenant ${lot.effectif} arbre${lot.effectif > 1 ? "s" : ""}, et non ${Number(corps.effectifVu)} : rien n’a été noté. Vérifiez ses mouvements, puis recommencez.`, 409, "effectifVu")
      }
      const quantite = lireQuantiteMouvement(corps.quantite, type, lot.effectif)
      const date = jourMouvement(corps.date, lot)
      return enregistrerMouvementLot(tx, userId, lot, { date, type, quantite, motif: typeof corps.motif === "string" ? corps.motif : null, notes: typeof corps.notes === "string" ? corps.notes : null })
    })
    invalidateKpi(userId)
    return NextResponse.json(resultat, { status: 201 })
  } catch (err) {
    return refuser(err, "POST /api/arbres/lots/[id]/mouvements")
  }
}

export async function DELETE(request: NextRequest, contexte: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id
  try {
    const id = await lireId(contexte)
    const mouvementId = Number(request.nextUrl.searchParams.get("mouvementId"))
    if (!Number.isInteger(mouvementId) || mouvementId <= 0) throw new ErreurVerger("Mouvement invalide", 400)
    const lot = await prisma.$transaction(async (tx) => {
      await verrouillerStockCommercial(tx, userId)
      return annulerDernierMouvement(tx, userId, await lotSousVerrou(tx, userId, id), mouvementId)
    })
    invalidateKpi(userId)
    return NextResponse.json({ lot })
  } catch (err) {
    return refuser(err, "DELETE /api/arbres/lots/[id]/mouvements")
  }
}
