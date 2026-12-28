/**
 * GET  /api/verger/porte-greffes[?especeId=<Pommier|Poirier|...>]
 *
 * - Avec `especeId` : retourne les porte-greffes adaptés à cette espèce
 *   (relation many-to-many `porte_greffe_especes`). Utilisé dans l'Assistant
 *   Plantation et dans la fiche Arbre pour le dropdown contextuel.
 * - Sans `especeId` (Bug #4) : retourne tous les porte-greffes avec leurs
 *   espèces compatibles, pour l'onglet Référentiel.
 *
 * QA cmvgddn3l (2026-10-20) — `especeId` est la saisie du formulaire : « prunier »
 * en minuscules ne trouvait aucun porte-greffe (la liaison porte l'id
 * canonique « Prunier ») alors que la sauvegarde de l'arbre, elle, reliait bien
 * la saisie au catalogue. L'espèce est donc résolue par le même helper que
 * POST/PUT /api/arbres (`resoudreEspeceArbre`, casse, accents et tirets
 * ignorés) ; hors catalogue, la saisie brute sert de clé comme avant.
 *
 * Dans les deux cas la visibilité communautaire s'applique : Gleba officiel
 * (userId null) + communauté (partagé) + perso courant (cf.
 * src/lib/referentiel-communaute.ts).
 *
 * POST /api/verger/porte-greffes — création (admin → Gleba officiel ;
 * utilisateur → perso proposé/privé). `especesCompatibles` (liste d'espèces
 * d'arbres) écrit la liaison `porte_greffe_especes` : sans elle, le
 * porte-greffe n'est proposé pour aucun arbre (signalement du 2026-12-18).
 */

import { creationRejouable } from '@/lib/api/creation-rejouable'
import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { statsAvisPourRefs } from "@/lib/avis/stats-liste"
import type { Prisma } from "@prisma/client"
import {
  visibiliteReferentiel,
  attributionCreation,
  masquerProprietaire,
} from "@/lib/referentiel-communaute"
import { resoudreEspeceArbre } from "@/lib/verger/espece-arbre"
import {
  MESSAGE_ESPECE_DISPARUE,
  estEspeceDisparue,
  noteSurCinqValide,
  resoudreEspecesCompatibles,
  sensibilitesValides,
} from "@/lib/verger/porte-greffe-referentiel"

export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  const { searchParams } = new URL(request.url)
  const especeId = searchParams.get("especeId")
  const includeAvis = searchParams.get("avis") === "1"

  const vis = visibiliteReferentiel(session!.user.id)

  if (especeId) {
    const resolue = await resoudreEspeceArbre(prisma, session!.user.id, especeId)
    const especeCle = resolue.especeId ?? especeId
    const where: Prisma.PorteGreffeWhereInput = {
      AND: [{ especes: { some: { especeId: especeCle } } }, vis],
    }
    const portesGreffe = await prisma.porteGreffe.findMany({
      where,
      select: {
        id: true,
        nom: true,
        vigueur: true,
        precocite: true,
        sensibilites: true,
        drageonnement: true,
        notes: true,
        partageCommunaute: true,
      },
      orderBy: { vigueur: "asc" },
    })
    return NextResponse.json({ data: portesGreffe, count: portesGreffe.length, especeId: especeCle })
  }

  // Bug #4 — Référentiel global avec les espèces compatibles incluses.
  const all = await prisma.porteGreffe.findMany({
    where: vis,
    select: {
      id: true,
      nom: true,
      vigueur: true,
      precocite: true,
      sensibilites: true,
      drageonnement: true,
      notes: true,
      userId: true,
      partageCommunaute: true,
      especes: {
        select: {
          especeId: true,
          espece: { select: { nom: true, userId: true, partageCommunaute: true } },
        },
      },
    },
    orderBy: [{ nom: "asc" }],
  })
  const statsMap = includeAvis
    ? await statsAvisPourRefs(prisma, 'PORTE_GREFFE', all.map((pg) => pg.id))
    : null
  // Revue du 2026-10-20 (cmvgeltj1) — l'id du compte qui a proposé une entrée
  // communautaire n'a rien à faire côté client (il servait d'`operateurId`
  // pour faire sortir un nom tiers au registre phyto). L'écran n'a besoin que
  // de l'origine : null = Gleba, l'id du compte courant = perso, sinon un
  // marqueur non identifiant (« Communauté »).
  // Un porte-greffe partagé peut être lié à une espèce restée privée chez son
  // auteur : ni sa clé ni son nom ne sortent pour un autre compte. Le libellé
  // est le nom affiché (la clé d'une espèce personnelle est un identifiant
  // technique, illisible à l'écran).
  const moi = session!.user.id
  const flat = all.map(({ userId, especes, ...pg }) => {
    const visibles = especes.filter(
      (e) => e.espece.userId == null || e.espece.partageCommunaute || e.espece.userId === moi,
    )
    return {
      ...pg,
      userId: masquerProprietaire(userId, moi),
      // Forme historique de la réponse, gardée pour ses lecteurs existants.
      especes: visibles.map((e) => ({ especeId: e.especeId })),
      especesCompatibles: visibles.map((e) => e.especeId),
      especesCompatiblesLibelles: visibles.map((e) => e.espece.nom?.trim() || e.especeId),
      ...(statsMap ? { avisStats: statsMap.get(pg.id) } : {}),
    }
  })
  return NextResponse.json({ data: flat, count: flat.length })
}

// POST — création (admin → Gleba officiel ; user → perso proposé/privé).
async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const isAdmin = session!.user.role === "ADMIN"

  try {
    const body = await request.json()

    const nom = typeof body.nom === "string" ? body.nom.trim() : ""
    if (!nom) {
      return NextResponse.json(
        { error: "Le nom du porte-greffe est requis." },
        { status: 400 }
      )
    }

    // `nom` est unique en base : on signale explicitement le doublon.
    const existing = await prisma.porteGreffe.findUnique({ where: { nom } })
    if (existing) {
      return NextResponse.json(
        { error: `Le porte-greffe "${nom}" existe déjà.` },
        { status: 409 }
      )
    }

    for (const [champ, libelle] of [["vigueur", "La vigueur"], ["precocite", "La précocité"]] as const) {
      if (body[champ] != null && !noteSurCinqValide(body[champ])) {
        return NextResponse.json(
          { error: `${libelle} est une note entière de 1 à 5.` },
          { status: 400 }
        )
      }
    }
    if (body.sensibilites != null && !sensibilitesValides(body.sensibilites)) {
      return NextResponse.json(
        { error: "Les sensibilités doivent être une liste de mots-clés." },
        { status: 400 }
      )
    }

    let especeIds: string[] = []
    if (body.especesCompatibles != null) {
      const resolues = await resoudreEspecesCompatibles(prisma, session!.user.id, body.especesCompatibles)
      if (!resolues.ok) {
        return NextResponse.json({ error: resolues.erreur }, { status: 400 })
      }
      especeIds = resolues.especeIds
    }

    const { userId, partageCommunaute } = attributionCreation(
      isAdmin,
      session!.user.id,
      body.partageCommunaute === true
    )

    const porteGreffe = await prisma.porteGreffe.create({
      data: {
        nom,
        vigueur: noteSurCinqValide(body.vigueur) ? body.vigueur : 3,
        precocite: noteSurCinqValide(body.precocite) ? body.precocite : 3,
        sensibilites: sensibilitesValides(body.sensibilites) ? body.sensibilites : [],
        drageonnement: body.drageonnement === true,
        notes: typeof body.notes === "string" && body.notes.trim() ? body.notes.trim() : null,
        userId,
        partageCommunaute,
        ...(especeIds.length > 0
          ? { especes: { create: especeIds.map((especeId) => ({ especeId })) } }
          : {}),
      },
    })

    return NextResponse.json({ ...porteGreffe, especesCompatibles: especeIds }, { status: 201 })
  } catch (err) {
    if (estEspeceDisparue(err)) {
      return NextResponse.json({ error: MESSAGE_ESPECE_DISPARUE }, { status: 409 })
    }
    console.error("POST /api/verger/porte-greffes error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la création du porte-greffe" },
      { status: 500 }
    )
  }
}

// Réponse perdue puis renvoi : la première fiche est rendue, sans doublon (`creation-rejouable`).
export const POST = creationRejouable(creer)
