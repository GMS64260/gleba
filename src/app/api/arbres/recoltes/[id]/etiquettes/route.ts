import { NextRequest } from "next/server"

import prisma from "@/lib/prisma"
import { numeroLotRecolte } from "@/lib/etiquettes/caisse"
import { repondreEtiquettes } from "@/lib/etiquettes/reponse"
import { jourCivilStocke } from "@/lib/jour-civil"
import { cibleDe, SELECT_LOT_CIBLE } from "@/lib/verger/cible"
import { nomDuFruit } from "@/lib/verger/nom-fruit"
import { identiteFruit } from "@/lib/verger/identite-fruit"

/** GET /api/arbres/recoltes/[id]/etiquettes : étiquettes de caisses d'une récolte de fruits. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return repondreEtiquettes(request, (await params).id, async (id, userId) => {
    const recolte = await prisma.recolteArbre.findFirst({
      where: { id, userId },
      select: {
        id: true, date: true, prixKg: true, statutBioSnapshot: true, numLot: true, categorieCommerciale: true,
        especeSnapshot: true, varieteSnapshot: true,
        parcelle: { select: { nom: true } },
        arbre: { select: { id: true, nom: true, espece: true, variete: true } },
        lotArbres: { select: SELECT_LOT_CIBLE },
      },
    })
    if (!recolte) return null
    const cible = cibleDe(recolte)
    // Le fruit pesé ce jour-là, pas ce que la fiche de l'arbre dit aujourd'hui :
    // corriger ou surgreffer l'arbre réécrivait l'étiquette d'anciens lots. Un
    // lot d'avant ce suivi se lit encore sur l'arbre.
    const fige = identiteFruit(recolte, cible)
    const espece = fige.espece || cible.nom
    return {
      produit: nomDuFruit(espece),
      variete: fige.variete,
      categorie: recolte.categorieCommerciale,
      // Le verger numérote déjà ses lots, à la main ou tout seul.
      numeroLot: recolte.numLot?.trim() || numeroLotRecolte({ id: recolte.id, date: recolte.date, planche: recolte.parcelle?.nom, espece }),
      recolteLe: jourCivilStocke(recolte.date) ?? "",
      unite: "kg",
      prix: recolte.prixKg,
      statutBio: recolte.statutBioSnapshot,
      chemin: cible.href,
    }
  })
}
