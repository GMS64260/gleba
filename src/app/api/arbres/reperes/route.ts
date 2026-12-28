/**
 * POST /api/arbres/reperes
 * { arbreIds, rang, placeDepart, sens }
 *
 * Numérote un rang en une fois : les arbres dans l'ordre reçu, celui de la
 * liste à l'écran, à partir d'une place et en montant ou en descendant.
 */
import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { ErreurVerger } from "@/lib/verger/erreur"
import { estArchive } from "@/lib/verger/calendrier-arbre"
import { lireRepere, placesEnDouble, placesEnSerie, refusSerie, repereCourt } from "@/lib/verger/repere"
import { verrouillerStockCommercial } from "@/lib/stocks/verrou-commercial"

const MAX = 500

export async function POST(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id
  try {
    const corps = await request.json().catch(() => null)
    const ids: number[] = Array.isArray(corps?.arbreIds) ? corps.arbreIds.map(Number) : []
    if (!ids.length || ids.some((id) => !Number.isInteger(id) || id <= 0) || new Set(ids).size !== ids.length) {
      return NextResponse.json({ error: "Choisissez les arbres à numéroter.", champ: "arbreIds" }, { status: 400 })
    }
    if (ids.length > MAX) return NextResponse.json({ error: `Numérotez au plus ${MAX} arbres à la fois.`, champ: "arbreIds" }, { status: 400 })
    const { rang } = lireRepere({ rang: corps?.rang ?? null })
    const depart = Number(corps?.placeDepart)
    const sens = corps?.sens === -1 ? -1 : 1
    const refus = refusSerie(ids.length, depart, sens)
    if (refus) return NextResponse.json({ error: refus, champ: "placeDepart" }, { status: 400 })

    const bilan = await prisma.$transaction(async (tx) => {
      await verrouillerStockCommercial(tx, userId)
      const arbres = await tx.arbre.findMany({ where: { id: { in: ids }, userId }, select: { id: true, nom: true, etat: true, dateSuppression: true, parcelleGeoId: true } })
      if (arbres.length !== ids.length) throw new ErreurVerger("Un arbre de la sélection n’existe plus : relisez la liste.", 404, "arbreIds")
      const retires = arbres.filter(estArchive)
      if (retires.length) throw new ErreurVerger(`${retires.length > 1 ? `${retires.length} arbres choisis sont classés morts` : `« ${retires[0].nom} » est classé mort`} : sa place se garde pour l’arbre qui le remplace. Retirez-${retires.length > 1 ? "les" : "le"} de la sélection.`, 409, "arbreIds")
      const places = placesEnSerie(ids.length, depart, sens)
      for (const [i, id] of ids.entries()) await tx.arbre.update({ where: { id, userId }, data: { rang, place: places[i], version: { increment: 1 } } })
      // Doublons vivants laissés par la série, nommés sans rien bloquer.
      const parcelles = [...new Set(arbres.map((a) => a.parcelleGeoId))]
      const voisins = await tx.arbre.findMany({
        where: { userId, place: { in: places }, OR: parcelles.map((parcelleGeoId) => ({ parcelleGeoId })) },
        select: { id: true, nom: true, rang: true, place: true, parcelleGeoId: true, etat: true, dateSuppression: true },
      })
      const doubles = [...placesEnDouble(voisins).values()].filter((occupants) => occupants.some((a) => ids.includes(a.id)))
      return { numerotes: ids.length, premiere: repereCourt({ rang, place: places[0] }), derniere: repereCourt({ rang, place: places[places.length - 1] }),
        doublons: doubles.map((occupants) => ({ place: repereCourt(occupants[0]), arbres: occupants.map((a) => a.nom) })) }
    }, { timeout: 30_000 })
    return NextResponse.json(bilan)
  } catch (err) {
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
    console.error("POST /api/arbres/reperes error:", err)
    return NextResponse.json({ error: "La numérotation n’a pas été enregistrée. Aucun arbre n’a changé." }, { status: 500 })
  }
}
