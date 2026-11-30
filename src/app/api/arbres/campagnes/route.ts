import { verifierReferencesCampagne, masquerReferencesCampagnes } from "@/lib/verger/references-campagne"
import { ErreurVerger } from "@/lib/verger/erreur"
/**
 * API Routes pour les Campagnes de plantation (replantation forestière, haie, agroforesterie, verger)
 * GET /api/arbres/campagnes - Liste
 * POST /api/arbres/campagnes - Créer (avec génération automatique des etapes types)
 */

import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { ETAPES_TYPES, datePrevueEtapeType, type TypeFormation } from "@/data/essences-forestieres"

// GET /api/arbres/campagnes?statut=...&type=...
/**
 * Nombre saisi dans un formulaire : `0` est une valeur, pas une absence. Le
 * test « valeur ? … : null » effaçait une surface enregistrée à 0 ha (équipe
 * debug, D267).
 */
function nombreSaisi(valeur: unknown, entier = false): number | null {
  if (valeur == null || valeur === '') return null
  const n = entier ? parseInt(String(valeur), 10) : parseFloat(String(valeur))
  return Number.isFinite(n) ? n : null
}

export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const statut = request.nextUrl.searchParams.get("statut")
    const type = request.nextUrl.searchParams.get("type")
    const where: Record<string, unknown> = { userId: session!.user.id }
    if (statut && statut !== "all") where.statut = statut
    if (type && type !== "all") where.typeFormation = type

    const campagnes = await prisma.campagnePlantation.findMany({
      where,
      include: {
        parcelleGeo: { select: { id: true, nom: true, surface: true } },
        zoneVerger: { select: { id: true, nom: true } },
        espece: { select: { id: true, nom: true, nomLatin: true } },
        productionBois: { select: { id: true, type: true, date: true, volumeM3: true } },
        _count: {
          select: {
            etapes: true,
            observations: true,
          },
        },
      },
      orderBy: [{ datePlantationPrevue: "desc" }, { createdAt: "desc" }],
    })

    return NextResponse.json(await masquerReferencesCampagnes(prisma, session!.user.id, campagnes))
  } catch (err) {
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
    console.error("GET /api/arbres/campagnes error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la récupération des campagnes" },
      { status: 500 }
    )
  }
}

// POST /api/arbres/campagnes
export async function POST(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()

    if (!body.nom?.trim()) {
      return NextResponse.json({ error: "Le nom est requis" }, { status: 400 })
    }
    if (!body.typeFormation) {
      return NextResponse.json({ error: "Le type de formation est requis" }, { status: 400 })
    }

    // Densité calculée si non fournie mais surface + nombre disponibles
    let densite: number | null = body.densitePlantsParHa ? parseFloat(body.densitePlantsParHa) : null
    if (!densite && body.nombrePlants && body.surfaceHa) {
      const n = parseInt(body.nombrePlants)
      const s = parseFloat(body.surfaceHa)
      if (n > 0 && s > 0) densite = n / s
    }

    const datePrevue = body.datePlantationPrevue ? new Date(body.datePlantationPrevue) : null

    // Audit 2026-07 (#15, IDOR) : vérifier que les ressources liées appartiennent
    // bien à l'utilisateur (sinon on pouvait rattacher sa campagne à la parcelle
    // / zone / production bois d'un autre compte).
    const uid = session!.user.id
    if (body.parcelleGeoId) {
      const ok = await prisma.parcelleGeo.findFirst({ where: { id: body.parcelleGeoId, userId: uid }, select: { id: true } })
      if (!ok) return NextResponse.json({ error: "Parcelle introuvable" }, { status: 400 })
    }
    if (body.zoneVergerId) {
      const zid = parseInt(body.zoneVergerId)
      const ok = !Number.isNaN(zid) && (await prisma.zoneVerger.findFirst({ where: { id: zid, userId: uid }, select: { id: true } }))
      if (!ok) return NextResponse.json({ error: "Zone introuvable" }, { status: 400 })
    }
    if (body.productionBoisId) {
      const pid = parseInt(body.productionBoisId)
      const ok = !Number.isNaN(pid) && (await prisma.productionBois.findFirst({ where: { id: pid, userId: uid }, select: { id: true } }))
      if (!ok) return NextResponse.json({ error: "Production bois introuvable" }, { status: 400 })
    }

    await verifierReferencesCampagne(prisma, uid, body)
    const campagne = await prisma.campagnePlantation.create({
      data: {
        userId: session!.user.id,
        nom: body.nom.trim(),
        typeFormation: body.typeFormation,
        nature: body.nature || "boisement",
        cause: body.cause || null,
        peuplementPrecedent: body.peuplementPrecedent || null,
        essencePrecedente: body.essencePrecedente || null,
        ageAvantCoupe: body.ageAvantCoupe ? parseInt(body.ageAvantCoupe) : null,
        surfacePrecedenteHa: nombreSaisi(body.surfacePrecedenteHa),
        productionBoisId: body.productionBoisId ? parseInt(body.productionBoisId) : null,
        parcelleGeoId: body.parcelleGeoId || null,
        zoneVergerId: body.zoneVergerId ? parseInt(body.zoneVergerId) : null,
        surfaceHa: nombreSaisi(body.surfaceHa),
        especeId: body.especeId || null,
        essenceLibre: body.essenceLibre || null,
        varieteOuProvenance: body.varieteOuProvenance || null,
        nombrePlants: nombreSaisi(body.nombrePlants, true),
        densitePlantsParHa: densite,
        ecartementRang: body.ecartementRang ? parseFloat(body.ecartementRang) : null,
        ecartementPlant: body.ecartementPlant ? parseFloat(body.ecartementPlant) : null,
        pepiniere: body.pepiniere || null,
        prixUnitaire: body.prixUnitaire ? parseFloat(body.prixUnitaire) : null,
        budgetPrevu: body.budgetPrevu ? parseFloat(body.budgetPrevu) : null,
        aidesObtenues: body.aidesObtenues || null,
        montantAides: body.montantAides ? parseFloat(body.montantAides) : null,
        statut: body.statut || "planifiee",
        datePlantationPrevue: datePrevue,
        protectionType: body.protectionType || null,
        objectifs: body.objectifs || null,
        notes: body.notes || null,
        // PROMPT 09 — Spécificités verger fruitier (NULL pour les autres types).
        porteGreffeId: body.porteGreffeId || null,
        typePlant: body.typePlant || null,
        conduite: body.conduite || null,
        labelProvenance: body.labelProvenance || null,
      },
    })

    // Génération automatique des etapes types
    if (body.genererEtapes !== false && datePrevue) {
      const etapesTypes = ETAPES_TYPES[body.typeFormation as TypeFormation]
      if (etapesTypes && etapesTypes.length > 0) {
        // QA cmsqm0tlw — la taille de formation était posée à « plantation
        // + 365 j » brut : une plantation d'automne (20/11) programmait la
        // taille au 20/11 suivant, feuilles en place, alors que le propre
        // référentiel Gleba dit « Janv. → Mars ». Les étapes de taille sont
        // recalées dans la première fenêtre hivernale (15/02) qui SUIT la
        // date brute — même logique que le calendrier d'entretien par espèce.
        await prisma.etapeCampagne.createMany({
          data: etapesTypes.map((e, idx) => {
            return {
              userId: session!.user.id,
              campagneId: campagne.id,
              type: e.type,
              ordre: idx,
              description: e.libelle,
              datePrevue: datePrevueEtapeType(datePrevue, e),
              fait: false,
            }
          }),
        })
      }
    }

    const result = await prisma.campagnePlantation.findUnique({
      where: { id: campagne.id },
      include: {
        parcelleGeo: { select: { id: true, nom: true } },
        zoneVerger: { select: { id: true, nom: true } },
        espece: { select: { id: true, nom: true, nomLatin: true } },
        etapes: { orderBy: { ordre: "asc" } },
      },
    })

    return NextResponse.json(result, { status: 201 })
  } catch (err) {
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
    console.error("POST /api/arbres/campagnes error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la création de la campagne" },
      { status: 500 }
    )
  }
}
