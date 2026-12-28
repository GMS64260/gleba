/**
 * API Routes pour la Pollinisation des arbres
 * GET /api/arbres/pollinisation - Matrice de compatibilité
 * POST /api/arbres/pollinisation - Créer une association
 * DELETE /api/arbres/pollinisation?id=X - Supprimer une association
 */
import { NextRequest, NextResponse } from "next/server"
import { creationRejouable } from "@/lib/api/creation-rejouable"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { computePollinisationVerger, refusAssociation } from "@/lib/pollinisation-verger"
import { choisirVarieteArbre, whereVarietesCandidates } from "@/lib/verger/variete-arbre"
import { NIVEAUX_ASSOCIATION } from "@/lib/verger/compatibilite-floraison"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

export async function GET() {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    // Le calcul vit dans src/lib/pollinisation-verger.ts (SSOT partagée avec
    // l'outil assistant `get_pollinisation`) — lot assistant 2026-08-11.
    return NextResponse.json(await computePollinisationVerger(session!.user.id))
  } catch (err) {
    console.error("GET /api/arbres/pollinisation error:", err)
    return NextResponse.json({ error: "Erreur lors de la récupération des données de pollinisation" }, { status: 500 })
  }
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()

    if (!body.arbrePolliniseId || !body.arbrePollinisateurId) {
      return NextResponse.json({ error: "Les deux arbres sont requis" }, { status: 400 })
    }

    const polliniseId = parseInt(body.arbrePolliniseId)
    const pollinisateurId = parseInt(body.arbrePollinisateurId)

    if (polliniseId === pollinisateurId) {
      return NextResponse.json({ error: "Un arbre ne peut pas se polliniser lui-même" }, { status: 400 })
    }

    // Vérifier que les deux arbres appartiennent à l'utilisateur
    const arbres = await prisma.arbre.findMany({
      where: { id: { in: [polliniseId, pollinisateurId] }, userId: session!.user.id },
    })
    if (arbres.length !== 2) {
      return NextResponse.json({ error: "Arbres non trouvés" }, { status: 404 })
    }

    const pollinise = arbres.find((a) => a.id === polliniseId)!
    const pollinisateur = arbres.find((a) => a.id === pollinisateurId)!
    // QA 2026-10-19 — variété résolue comme dans la matrice (id, à défaut
    // libellé dans l'espèce de l'arbre) : une variété personnelle affectée
    // par son nom n'était pas retrouvée par son seul id.
    const varietesCandidates = await prisma.variete.findMany({
      where: whereVarietesCandidates([pollinise, pollinisateur], session!.user.id),
      select: {
        id: true,
        nom: true,
        nomNormalise: true,
        especeId: true,
        userId: true,
        ploidie: true,
        groupePollinisation: true,
        semaineFloraison: true,
        dureeFloraison: true,
      },
    })
    const varietePollinise = choisirVarieteArbre(pollinise, varietesCandidates, session!.user.id)
    const varietePollinisateur = choisirVarieteArbre(pollinisateur, varietesCandidates, session!.user.id)
    // Mêmes critères que la matrice, qui les rejoue sur les liens déjà enregistrés.
    const refus = refusAssociation(pollinise, pollinisateur, varietePollinise, varietePollinisateur)
    if (refus) return NextResponse.json({ error: refus }, { status: 422 })

    // QA cmvgee5s9 — « incompatible » n'est pas un niveau d'association : il
    // désigne un pollinisateur exclu (floraisons disjointes, pollen stérile),
    // refusé plus haut avec son motif propre.
    const compatibilite = body.compatibilite == null || body.compatibilite === "" ? "bonne" : body.compatibilite
    if (!(NIVEAUX_ASSOCIATION as readonly string[]).includes(compatibilite)) {
      return NextResponse.json(
        { error: `Données invalides — compatibilite : valeur attendue ${NIVEAUX_ASSOCIATION.join(", ")}.` },
        { status: 400 },
      )
    }

    const association = await prisma.pollinisationArbre.create({
      data: {
        arbrePolliniseId: polliniseId,
        arbrePollinisateurId: pollinisateurId,
        compatibilite,
        notes: body.notes || null,
      },
      include: {
        arbrePollinise: { select: { id: true, nom: true } },
        arbrePollinisateur: { select: { id: true, nom: true } },
      },
    })

    return NextResponse.json(association, { status: 201 })
  } catch (err: unknown) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err && typeof err === 'object' && 'code' in err && err.code === "P2002") {
      return NextResponse.json({ error: "Cette association existe déjà" }, { status: 409 })
    }
    console.error("POST /api/arbres/pollinisation error:", err)
    return NextResponse.json({ error: "Erreur lors de la création de l'association" }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const id = request.nextUrl.searchParams.get("id")
    if (!id) {
      return NextResponse.json({ error: "ID requis" }, { status: 400 })
    }

    const existing = await prisma.pollinisationArbre.findFirst({
      where: {
        id: parseInt(id),
        arbrePollinise: { userId: session!.user.id },
      },
    })
    if (!existing) {
      return NextResponse.json({ error: "Association non trouvée" }, { status: 404 })
    }

    await prisma.pollinisationArbre.delete({ where: { id: parseInt(id) } })
    return NextResponse.json({ success: true })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    console.error("DELETE /api/arbres/pollinisation error:", err)
    return NextResponse.json({ error: "Erreur lors de la suppression" }, { status: 500 })
  }
}
