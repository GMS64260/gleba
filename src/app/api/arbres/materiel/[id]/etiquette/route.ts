/** GET /api/arbres/materiel/[id]/etiquette : étiquette QR d'un lot de greffons, de porte-greffes ou de boutures. */
import { NextRequest, NextResponse } from "next/server"
import { dispositionDocument } from "@/lib/http/disposition-fichier"
import { origineInstance } from "@/lib/http/origine"
import { requireAuthApi } from "@/lib/auth-utils"
import { jourAffiche } from "@/lib/jour-civil"
import prisma from "@/lib/prisma"
import { libelleNature } from "@/lib/verger/materiel-vegetal"
import { dessinerPlanche } from "@/lib/verger/planche-etiquettes"

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const id = Number((await params).id)
  const lot = Number.isInteger(id) && id > 0
    ? await prisma.materielVegetal.findFirst({ where: { id, userId: session!.user.id }, include: { arbreSource: { select: { nom: true } } } })
    : null
  if (!lot) return NextResponse.json({ error: "Lot introuvable" }, { status: 404 })
  const origine = lot.arbreSource?.nom ?? lot.provenance
  const buffer = await dessinerPlanche([{
    id: lot.id, nom: lot.nom, espece: lot.espece, variete: lot.variete, datePlantation: null,
    lignes: [
      `${libelleNature(lot.nature)} : ${lot.quantiteInitiale} au départ`,
      `Prélevé ou reçu le ${jourAffiche(lot.datePrelevement)}`,
      ...(lot.dateMiseEnCulture ? [`Mis en culture le ${jourAffiche(lot.dateMiseEnCulture)}`] : []),
      ...(origine ? [`Origine : ${origine}`] : []),
      ...(lot.emplacement ? [`Lieu : ${lot.emplacement}`] : []),
    ],
    chemin: `/verger?tab=plantations#materiel-${lot.id}`,
  }], origineInstance(request))
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: { "Content-Type": "application/pdf", "Content-Disposition": dispositionDocument(request, `etiquette-lot-${lot.id}.pdf`) },
  })
}
