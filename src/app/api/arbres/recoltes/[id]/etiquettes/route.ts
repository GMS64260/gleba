import { NextRequest } from "next/server"

import prisma from "@/lib/prisma"
import { numeroLotRecolte } from "@/lib/etiquettes/caisse"
import { repondreEtiquettes } from "@/lib/etiquettes/reponse"
import { jourCivilStocke } from "@/lib/jour-civil"
import { nomDuFruit } from "@/lib/verger/nom-fruit"

/** GET /api/arbres/recoltes/[id]/etiquettes : étiquettes de caisses d'une récolte de fruits. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return repondreEtiquettes(request, (await params).id, async (id, userId) => {
    const recolte = await prisma.recolteArbre.findFirst({
      where: { id, userId },
      select: {
        id: true, date: true, prixKg: true, statutBioSnapshot: true, numLot: true, categorieCommerciale: true,
        parcelle: { select: { nom: true } },
        arbre: { select: { id: true, nom: true, espece: true, variete: true } },
      },
    })
    if (!recolte) return null
    const espece = recolte.arbre.espece || recolte.arbre.nom
    return {
      produit: nomDuFruit(espece),
      variete: recolte.arbre.variete,
      categorie: recolte.categorieCommerciale,
      // Le verger numérote déjà ses lots, à la main ou tout seul.
      numeroLot: recolte.numLot?.trim() || numeroLotRecolte({ id: recolte.id, date: recolte.date, planche: recolte.parcelle?.nom, espece }),
      recolteLe: jourCivilStocke(recolte.date) ?? "",
      unite: "kg",
      prix: recolte.prixKg,
      statutBio: recolte.statutBioSnapshot,
      chemin: `/verger/${recolte.arbre.id}`,
    }
  })
}
