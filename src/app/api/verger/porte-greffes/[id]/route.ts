/**
 * PUT    /api/verger/porte-greffes/[id] — modifier un porte-greffe.
 * DELETE /api/verger/porte-greffes/[id] — supprimer un porte-greffe.
 *
 * Réservé à l'auteur d'une entrée perso (ou à un admin) — 403 sinon. L'auteur
 * d'un perso peut basculer « proposer à la communauté » via partageCommunaute.
 * Harmonisé sur src/app/api/especes/[id]/route.ts.
 *
 * `especesCompatibles`, quand il est envoyé, REMPLACE la liste des espèces
 * liées (liste vide = plus aucune). Absent, la liaison n'est pas touchée : la
 * bascule de partage n'envoie que `partageCommunaute`.
 */

import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import {
  masquerEntree,
  peutEditerReferentiel,
  whereReferentielCible,
} from "@/lib/referentiel-communaute"
import {
  MESSAGE_ESPECE_DISPARUE,
  estEspeceDisparue,
  noteSurCinqValide,
  resoudreEspecesCompatibles,
  sensibilitesValides,
} from "@/lib/verger/porte-greffe-referentiel"

type RouteParams = { params: Promise<{ id: string }> }

// PUT
export async function PUT(request: NextRequest, { params }: RouteParams) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const isAdmin = session!.user.role === "ADMIN"

  try {
    const { id } = await params
    const body = await request.json()

    // Entrée privée d'un autre compte = entrée inexistante (404), jamais 403.
    const existing = await prisma.porteGreffe.findFirst({
      where: whereReferentielCible(id, session!.user.id, isAdmin),
    })
    if (!existing) {
      return NextResponse.json(
        { error: `Porte-greffe "${id}" non trouvé` },
        { status: 404 }
      )
    }

    if (!peutEditerReferentiel(existing, session!.user.id, isAdmin)) {
      return NextResponse.json(
        { error: "Vous ne pouvez modifier que vos propres porte-greffes." },
        { status: 403 }
      )
    }

    const data: Record<string, unknown> = {}
    if (typeof body.nom === "string") {
      const nom = body.nom.trim()
      // `nom` est unique : refuser un renommage vers un nom déjà pris.
      if (nom && nom !== existing.nom) {
        const clash = await prisma.porteGreffe.findUnique({ where: { nom } })
        if (clash) {
          return NextResponse.json(
            { error: `Le porte-greffe "${nom}" existe déjà.` },
            { status: 409 }
          )
        }
        data.nom = nom
      }
    }
    for (const [champ, libelle] of [["vigueur", "La vigueur"], ["precocite", "La précocité"]] as const) {
      if (body[champ] == null) continue
      if (!noteSurCinqValide(body[champ])) {
        return NextResponse.json(
          { error: `${libelle} est une note entière de 1 à 5.` },
          { status: 400 }
        )
      }
      data[champ] = body[champ]
    }
    if (body.sensibilites != null) {
      if (!sensibilitesValides(body.sensibilites)) {
        return NextResponse.json(
          { error: "Les sensibilités doivent être une liste de mots-clés." },
          { status: 400 }
        )
      }
      data.sensibilites = body.sensibilites
    }
    if (body.drageonnement !== undefined) data.drageonnement = body.drageonnement === true
    if (body.notes !== undefined)
      data.notes = typeof body.notes === "string" && body.notes.trim() ? body.notes.trim() : null

    let especeIds: string[] | null = null
    if (body.especesCompatibles != null) {
      const resolues = await resoudreEspecesCompatibles(prisma, session!.user.id, body.especesCompatibles)
      if (!resolues.ok) {
        return NextResponse.json({ error: resolues.erreur }, { status: 400 })
      }
      especeIds = resolues.especeIds
      // Remplacement dans la même écriture que la fiche : pas d'état
      // intermédiaire où le porte-greffe n'a plus aucune espèce.
      data.especes = {
        deleteMany: {},
        create: especeIds.map((especeId) => ({ especeId })),
      }
    }

    // L'auteur d'un perso peut basculer « proposer à la communauté ».
    if (existing.userId && body.partageCommunaute !== undefined) {
      data.partageCommunaute = body.partageCommunaute === true
    }

    const porteGreffe = await prisma.porteGreffe.update({ where: { id }, data })
    return NextResponse.json({
      ...masquerEntree(porteGreffe, session!.user.id),
      ...(especeIds ? { especesCompatibles: especeIds } : {}),
    })
  } catch (err) {
    if (estEspeceDisparue(err)) {
      return NextResponse.json({ error: MESSAGE_ESPECE_DISPARUE }, { status: 409 })
    }
    console.error("PUT /api/verger/porte-greffes/[id] error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour du porte-greffe" },
      { status: 500 }
    )
  }
}

// DELETE
export async function DELETE(_request: NextRequest, { params }: RouteParams) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const isAdmin = session!.user.role === "ADMIN"

  try {
    const { id } = await params

    // Entrée privée d'un autre compte = entrée inexistante (404), jamais 403.
    const existing = await prisma.porteGreffe.findFirst({
      where: whereReferentielCible(id, session!.user.id, isAdmin),
    })
    if (!existing) {
      return NextResponse.json(
        { error: `Porte-greffe "${id}" non trouvé` },
        { status: 404 }
      )
    }

    if (!peutEditerReferentiel(existing, session!.user.id, isAdmin)) {
      return NextResponse.json(
        { error: "Vous ne pouvez supprimer que vos propres porte-greffes." },
        { status: 403 }
      )
    }

    // Revue du 2026-11-04 — arbres et campagnes pointent le porte-greffe en
    // `SetNull` : supprimer une entrée partagée (ou officielle, par un admin)
    // effaçait celui des arbres des AUTRES exploitations, sans retour possible.
    // Même règle que la suppression d'une espèce : refus nommé tant qu'il sert.
    const [arbres, campagnes] = await Promise.all([
      prisma.arbre.count({ where: { porteGreffeId: id } }),
      prisma.campagnePlantation.count({ where: { porteGreffeId: id } }),
    ])
    if (arbres > 0 || campagnes > 0) {
      const usages = [
        arbres > 0 ? `${arbres} arbre(s)` : null,
        campagnes > 0 ? `${campagnes} campagne(s) de plantation` : null,
      ].filter(Boolean)
      return NextResponse.json(
        {
          error: `Impossible de supprimer le porte-greffe « ${existing.nom} » : il est utilisé par ${usages.join(' et ')}.`
            + (existing.userId ? ' Repassez-le en privé pour ne plus le partager.' : ''),
          details: { arbres, campagnes },
        },
        { status: 409 }
      )
    }

    await prisma.porteGreffe.delete({ where: { id } })
    return NextResponse.json({ success: true, deleted: id })
  } catch (err) {
    console.error("DELETE /api/verger/porte-greffes/[id] error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la suppression du porte-greffe" },
      { status: 500 }
    )
  }
}
