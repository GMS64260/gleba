/**
 * POST /api/arbres/:id/generer-calendrier
 * Génère automatiquement les opérations d'entretien pour un arbre
 */

import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { findTreeCareProfile } from "@/lib/tree-care-calendar"
import { deviseCouranteExploitation } from "@/lib/comptabilite/devise-reglement"
import { refusAnneeCalendrier } from "@/lib/verger/annee-calendrier"
import { estArchive, MESSAGE_ARBRE_MORT, recalculerCalendrierArbre } from "@/lib/verger/calendrier-arbre"
import { ErreurVerger } from "@/lib/verger/erreur"

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const arbreId = parseInt(id)
    if (isNaN(arbreId)) {
      return NextResponse.json({ error: "ID invalide" }, { status: 400 })
    }

    const arbre = await prisma.arbre.findFirst({
      where: { id: arbreId, userId: session!.user.id },
    })

    if (!arbre) {
      return NextResponse.json({ error: "Arbre non trouvé" }, { status: 404 })
    }

    if (estArchive(arbre)) {
      return NextResponse.json({ error: MESSAGE_ARBRE_MORT }, { status: 409 })
    }

    if (!arbre.espece) {
      return NextResponse.json(
        { error: "L'arbre n'a pas d'espèce renseignée" },
        { status: 400 }
      )
    }

    // Ticket cmsofzh0w — le type de l'arbre borne la recherche : un
    // Châtaignier FORESTIER ne doit pas recevoir le calendrier fruitier.
    const profile = findTreeCareProfile(arbre.espece, arbre.type)
    if (!profile) {
      // Message explicite quand l'espèce existe au référentiel mais que la
      // conduite de l'arbre (forestier, ornement, haie) l'exclut.
      const profilAutreConduite = findTreeCareProfile(arbre.espece)
      const message = profilAutreConduite
        ? `"${arbre.espece}" est enregistré comme arbre de type "${arbre.type}" : le calendrier ${profilAutreConduite.type} du référentiel ne s'applique pas à cette conduite`
        : `Aucun calendrier d'entretien connu pour "${arbre.espece}"`
      return NextResponse.json({ error: message }, { status: 404 })
    }

    const body = await request.json().catch(() => ({}))
    const anneeDemandee = body?.year === undefined || body?.year === null ? null : Number(body.year)
    const refusAnnee = anneeDemandee === null ? null : refusAnneeCalendrier(anneeDemandee)
    if (refusAnnee) {
      return NextResponse.json({ error: refusAnnee, champ: "year" }, { status: 400 })
    }

    const saisiesPerdues = body?.accepterPerteCouts === true ? "effacer" as const : "refuser" as const
    const resultat = await prisma.$transaction((tx) =>
      recalculerCalendrierArbre(tx, session!.user.id, arbre, profile, { annee: anneeDemandee, saisiesPerdues }))
    if (saisiesPerdues === "refuser" && resultat.coutsPerdus.length > 0) {
      const exploitation = await prisma.exploitation.findUnique({ where: { userId: session!.user.id }, select: { devise: true, territoire: true } })
      return NextResponse.json({
        error: "Des travaux saisis seraient effacés par ce recalcul.",
        coutsPerdus: resultat.coutsPerdus,
        devise: deviseCouranteExploitation(exploitation),
      }, { status: 409 })
    }
    const { restantes, annee } = resultat
    return NextResponse.json({ count: restantes.length, espece: profile.espece, year: annee, operations: restantes })
  } catch (err) {
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error("POST /api/arbres/[id]/generer-calendrier error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la génération du calendrier" },
      { status: 500 }
    )
  }
}
