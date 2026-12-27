import { NextRequest } from "next/server"

import prisma from "@/lib/prisma"
import { numeroLotRecolte } from "@/lib/etiquettes/caisse"
import { repondreEtiquettes } from "@/lib/etiquettes/reponse"
import { jourCivilStocke } from "@/lib/jour-civil"
import { cleLignee } from "@/lib/recolte/lignee"
import { UNITES_QUANTITE, type UniteQuantite } from "@/lib/recolte/projection"

/** GET /api/recoltes/[id]/etiquettes : étiquettes de caisses d'une récolte de légumes. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return repondreEtiquettes(request, (await params).id, async (id, userId) => {
    const recolte = await prisma.recolte.findFirst({
      where: { id, userId },
      select: {
        id: true, recolteOrigineId: true, date: true, unite: true, prixKg: true, statutBioSnapshot: true, especeId: true,
        espece: { select: { nom: true } },
        culture: { select: { variete: { select: { id: true, nom: true } }, planche: { select: { nom: true } } } },
      },
    })
    if (!recolte) return null
    const produit = recolte.espece.nom || recolte.especeId
    return {
      produit,
      variete: recolte.culture?.variete ? recolte.culture.variete.nom ?? recolte.culture.variete.id : null,
      categorie: null,
      numeroLot: numeroLotRecolte({ ...recolte, planche: recolte.culture?.planche?.nom, espece: produit }),
      recolteLe: jourCivilStocke(recolte.date) ?? "",
      unite: (UNITES_QUANTITE as readonly string[]).includes(recolte.unite ?? "") ? (recolte.unite as UniteQuantite) : "kg",
      prix: recolte.prixKg,
      statutBio: recolte.statutBioSnapshot,
      chemin: `/maraichage/recoltes/${cleLignee(recolte)}`,
    }
  })
}
