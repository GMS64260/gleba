/**
 * POST /api/arbres/preparer-saison
 * { annee, arbreIds? | parcelleGeoId?, simuler }
 *
 * Calendrier d'entretien d'une année pour plusieurs arbres. `simuler` rend
 * l'aperçu sans rien écrire. Relancer la même demande n'ajoute rien.
 */
import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { invalidateKpi } from "@/lib/kpi/cache"
import { refusAnneeCalendrier } from "@/lib/verger/annee-calendrier"
import { ErreurVerger } from "@/lib/verger/erreur"
import { MAX_ARBRES_SAISON, preparerSaison } from "@/lib/verger/preparer-saison"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

export async function POST(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id
  try {
    const corps = await request.json().catch(() => null)
    const annee = Number(corps?.annee)
    const refusAnnee = refusAnneeCalendrier(annee)
    if (refusAnnee) return NextResponse.json({ error: refusAnnee, champ: "annee" }, { status: 400 })
    // Une année passée ne se prépare pas : le rattrapage reste possible arbre par arbre.
    if (annee < new Date().getFullYear()) return NextResponse.json({ error: "Choisissez la saison en cours ou une saison à venir.", champ: "annee" }, { status: 400 })

    let arbreIds: number[] | undefined
    if (corps?.arbreIds !== undefined) {
      const lus = Array.isArray(corps.arbreIds) ? [...new Set<number>(corps.arbreIds.map(Number))] : []
      if (!lus.length || lus.some((id) => !Number.isInteger(id) || id <= 0)) return NextResponse.json({ error: "Choisissez au moins un arbre.", champ: "arbreIds" }, { status: 400 })
      arbreIds = lus
    }
    const parcelleGeoId = typeof corps?.parcelleGeoId === "string" && corps.parcelleGeoId ? corps.parcelleGeoId : null
    if (parcelleGeoId && !(await prisma.parcelleGeo.findFirst({ where: { id: parcelleGeoId, userId }, select: { id: true } }))) {
      return NextResponse.json({ error: "Parcelle introuvable.", champ: "parcelleGeoId" }, { status: 404 })
    }

    const simuler = corps?.simuler !== false
    const bilan = await preparerSaison(userId, { arbreIds, parcelleGeoId }, annee, { simuler })
    if ("trop" in bilan) {
      return NextResponse.json({ error: `Cette demande couvre ${bilan.trop} arbres. Préparez au plus ${MAX_ARBRES_SAISON} arbres à la fois, parcelle par parcelle.` }, { status: 400 })
    }
    if (!simuler) invalidateKpi(userId)
    return NextResponse.json({ ...bilan, simulation: simuler })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error("POST /api/arbres/preparer-saison error:", err)
    return NextResponse.json({ error: "La préparation n’a pas abouti. Relancez-la : les arbres déjà préparés ne le seront pas deux fois." }, { status: 500 })
  }
}
