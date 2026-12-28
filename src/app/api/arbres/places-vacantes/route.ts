/**
 * GET /api/arbres/places-vacantes
 * Places dont l'arbre est mort et qu'aucun arbre vivant n'occupe : ce qu'il
 * reste à replanter, avec le dernier occupant.
 */
import { NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { placesVacantes, repereCourt } from "@/lib/verger/repere"

export async function GET() {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id
  try {
    const arbres = await prisma.arbre.findMany({
      where: { userId, place: { not: null } },
      select: {
        id: true, nom: true, type: true, espece: true, variete: true, rang: true, place: true, parcelleGeoId: true, etat: true, dateSuppression: true,
        posX: true, posY: true, gpsLat: true, gpsLng: true, parcelleGeo: { select: { id: true, nom: true } },
      },
    })
    const ordre = new Intl.Collator("fr", { numeric: true })
    return NextResponse.json(placesVacantes(arbres)
      .map((a) => ({ ...a, repere: repereCourt(a) }))
      .sort((a, b) => ordre.compare(a.parcelleGeo?.nom ?? "", b.parcelleGeo?.nom ?? "") || ordre.compare(a.rang ?? "", b.rang ?? "") || (a.place ?? 0) - (b.place ?? 0)))
  } catch (err) {
    console.error("GET /api/arbres/places-vacantes error:", err)
    return NextResponse.json({ error: "Les places vacantes n’ont pas pu être lues." }, { status: 500 })
  }
}
