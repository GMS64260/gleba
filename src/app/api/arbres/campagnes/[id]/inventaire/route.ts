/**
 * Passage d'une campagne plantée à l'inventaire du verger.
 * GET   rangs, plants déjà inventoriés, fiches et lots à rattacher
 * POST  { ligneId, mode: "rattacher" | "rattacher_lot" | "lot" | "arbres", nombre?, base?, arbreIds?, lotId? }
 */
import { NextRequest, NextResponse } from "next/server"
import { creationRejouable } from "@/lib/api/creation-rejouable"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { invalidateKpi } from "@/lib/kpi/cache"
import { verrouillerStockCommercial } from "@/lib/stocks/verrou-commercial"
import { ErreurVerger } from "@/lib/verger/erreur"
import { lireInventaire, passerEnInventaire } from "@/lib/verger/inventaire-campagne"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

interface Params { params: Promise<{ id: string }> }

const refuser = (err: unknown, quoi: string, message: string) => {
  const clos = refusExerciceClos(err)
  if (clos) return clos
  if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
  console.error(`${quoi} /api/arbres/campagnes/[id]/inventaire error:`, err)
  return NextResponse.json({ error: message }, { status: 500 })
}

async function lireId({ params }: Params) {
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) throw new ErreurVerger("Campagne invalide", 400)
  return id
}

export async function GET(_request: NextRequest, contexte: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    const id = await lireId(contexte)
    return NextResponse.json(await prisma.$transaction((tx) => lireInventaire(tx, session!.user.id, id)))
  } catch (err) {
    return refuser(err, "GET", "L’inventaire de la campagne n’a pas pu être lu.")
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
    const resultat = await prisma.$transaction(async (tx) => {
      await verrouillerStockCommercial(tx, userId)
      const fait = await passerEnInventaire(tx, userId, id, corps)
      return { ...fait, inventaire: await lireInventaire(tx, userId, id) }
    }, { timeout: 60_000 })
    invalidateKpi(userId)
    return NextResponse.json(resultat, { status: 201 })
  } catch (err) {
    return refuser(err, "POST", "Rien n’a été ajouté à l’inventaire.")
  }
}
