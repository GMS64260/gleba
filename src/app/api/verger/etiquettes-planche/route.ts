/**
 * GET /api/verger/etiquettes-planche?ids=1,2,3,...
 *
 * PROMPT DEV 2 Bug #8 — Planche A4 d'étiquettes QR codes arbres.
 *
 * Format compatible Avery L4774 (105×148,5 mm = 4 par A4) en mode
 * 6 étiquettes par page (2 colonnes × 3 lignes, ~95×95 mm chacune).
 * Marche aussi pour découpe manuelle.
 *
 * Chaque étiquette contient :
 *   - nom + espèce + variété
 *   - QR code lien profond vers /verger/[id]
 *   - URL en clair sous le QR pour saisie manuelle d'urgence
 *
 * Si `ids` absent, génère pour tous les arbres fruitiers, petits fruits et
 * lianes fruitières de l'utilisateur (limite 60 pour éviter les PDF trop gros).
 */

import { NextRequest, NextResponse } from "next/server"
import { dispositionDocument } from "@/lib/http/disposition-fichier"
import { origineInstance } from "@/lib/http/origine"
import { requireAuthApi } from "@/lib/auth-utils"
import prisma from "@/lib/prisma"
import { TYPES_ARBRE_FRUITIERS } from "@/lib/verger/types-arbre"
import { dessinerPlanche } from "@/lib/verger/planche-etiquettes"
import { repereCourt } from "@/lib/verger/repere"

const MAX_ARBRES = 60 // 10 pages d'étiquettes max

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  const idsParam = request.nextUrl.searchParams.get("ids")
  let ids: number[] = []
  if (idsParam) {
    ids = idsParam
      .split(",")
      .map((s) => parseInt(s, 10))
      .filter((n) => !Number.isNaN(n))
  }

  // FB-AJYAIU : une liste demandée mais vide ou illisible ne vaut pas « tous
  // les arbres » ; au-delà de la planche, on refuse plutôt que de tronquer.
  if (idsParam !== null && ids.length === 0) {
    return NextResponse.json({ error: "Aucun arbre à étiqueter dans cette sélection.", champ: "ids" }, { status: 400 })
  }
  if (ids.length > MAX_ARBRES) {
    return NextResponse.json(
      { error: `La planche est limitée à ${MAX_ARBRES} arbres : réduisez la sélection.`, champ: "ids" },
      { status: 400 },
    )
  }

  const where: Record<string, unknown> = { userId: session.user.id }
  if (ids.length > 0) {
    where.id = { in: ids.slice(0, MAX_ARBRES) }
  } else {
    where.type = { in: [...TYPES_ARBRE_FRUITIERS] }
  }

  const arbres = await prisma.arbre.findMany({
    where,
    select: {
      id: true,
      nom: true,
      espece: true,
      variete: true,
      datePlantation: true,
      rang: true,
      place: true,
      parcelleGeo: { select: { nom: true } },
    },
    orderBy: { id: "asc" },
    take: MAX_ARBRES,
  })
  // La planche suit l'ordre de la liste envoyée : c'est l'ordre de passage dans le rang.
  if (ids.length > 0) {
    const rang = new Map(ids.map((id, i) => [id, i]))
    arbres.sort((a, b) => rang.get(a.id)! - rang.get(b.id)!)
  }

  if (arbres.length === 0) {
    return NextResponse.json({ error: "Aucun arbre à étiqueter" }, { status: 404 })
  }

  const origin = origineInstance(request)

  const buffer = await dessinerPlanche(arbres.map((a) => ({
    ...a,
    repere: [repereCourt(a), a.parcelleGeo?.nom].filter(Boolean).join(", ") || null,
    chemin: `/verger/${a.id}`,
  })), origin)

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": dispositionDocument(
        request,
        `etiquettes-arbres-${new Date().toISOString().slice(0, 10)}.pdf`,
      ),
    },
  })
}
