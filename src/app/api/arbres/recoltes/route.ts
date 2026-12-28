/**
 * API Récoltes Arbres (avec gestion statut stock/vente)
 * GET /api/arbres/recoltes - Liste des recoltes avec filtre statut
 * POST /api/arbres/recoltes - Créer une recolte (statut en_stock par défaut)
 */

import { NextRequest, NextResponse } from "next/server"
import { creationRejouable } from "@/lib/api/creation-rejouable"
import prisma from "@/lib/prisma"
import { facturesCouvertes } from "@/lib/facture-utils"
import { requireAuthApi } from "@/lib/auth-utils"
import { creerRecolteFruit } from "@/lib/verger/creation-recolte"
import { ErreurVerger } from "@/lib/verger/erreur"
import { SELECT_LOT_CIBLE } from "@/lib/verger/cible"
import { chargerAvertissementsDarFruits } from "@/lib/verger/dar"
import { chargerSuiviDesLignes } from "@/lib/comptabilite/suivi-ecriture"
import { chargerSuiviCommercialVerger } from "@/lib/verger/suivi-commercial"
import { lotVergerFigeEnListe } from "@/lib/verger/sortie-stock"
import { estSortieDeCloture } from "@/lib/verger/statut-recolte-arbre"
import { chargerMarchesDeCloture } from "@/lib/caisse/verger-caisse"

// GET /api/arbres/recoltes
export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const userId = session!.user.id
    const searchParams = request.nextUrl.searchParams

    // Filtres
    const arbreId = searchParams.get("arbreId")
    const year = searchParams.get("year")
    const lotArbresId = searchParams.get("lotArbresId")
    const statut = searchParams.get("statut")

    const where: Record<string, unknown> = { userId }

    if (arbreId) {
      where.arbreId = parseInt(arbreId)
    }
    if (lotArbresId) where.lotArbresId = parseInt(lotArbresId)

    if (year) {
      const yearNum = parseInt(year)
      where.date = {
        gte: new Date(yearNum, 0, 1),
        lt: new Date(yearNum + 1, 0, 1),
      }
    }

    if (statut) {
      where.statut = statut
    }

    const recoltes = await prisma.recolteArbre.findMany({
      where,
      include: {
        mouvementsCommerciaux: { where: { userId, nature: { not: 'livraison' } },
          select: { id: true, nature: true, quantite: true, unite: true, date: true, notes: true }, orderBy: { date: 'desc' } },
        _count: { select: { mouvementsCommerciaux: { where: { userId, nature: 'livraison' } } } },
        arbre: {
          select: {
            id: true,
            nom: true,
            type: true,
            espece: true,
          },
        },
        lotArbres: { select: SELECT_LOT_CIBLE },
      },
      orderBy: { date: "desc" },
    })

    const warnings = await chargerAvertissementsDarFruits(prisma, userId, recoltes)
    const suivi = await chargerSuiviDesLignes(userId, recoltes.filter(r => r.statut === 'vendu').map(r => ({ id: String(r.id), source: 'RecolteArbre', sourceId: r.id, factureId: r.factureId })))
    const commercial = await chargerSuiviCommercialVerger(userId, 'fruit', recoltes.filter(r => r.stockDisponibleCommercial != null).map(r => r.id))
    const marches = await chargerMarchesDeCloture(prisma, userId, recoltes.flatMap(r => r.mouvementsCommerciaux.filter(m => estSortieDeCloture(m.nature)).map(m => m.id)))
    const couvertes = await facturesCouvertes(prisma, userId, recoltes.map(r => r.factureId))
    // `figeCommercial` : seul un BL ou une facture interdit de corriger ou de
    // supprimer le lot ; ses pertes et usages internes s'annulent un à un.
    // `factureCouverte` : facture annulée ou couverte par des avoirs, la vente peut s'annuler.
    return NextResponse.json(recoltes.map(r => ({ ...r, factureCouverte: couvertes.has(r.factureId!), warnings: warnings.get(r.id), ecriture: suivi.get(String(r.id))?.ecriture,
      ventesCommerciales: commercial.get(r.id) ?? [],
      mouvementsCommerciaux: r.mouvementsCommerciaux.map(m => ({ ...m, marche: marches.get(m.id) })),
      figeCommercial: lotVergerFigeEnListe('fruit', { quantite: r.quantite, unite: 'kg' }, r.stockDisponibleCommercial, r.mouvementsCommerciaux, r._count.mouvementsCommerciaux) })))
  } catch (err) {
    console.error("GET /api/arbres/recoltes error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la récupération des récoltes" },
      { status: 500 }
    )
  }
}

// POST /api/arbres/recoltes
export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    return NextResponse.json(await creerRecolteFruit(session!.user.id, await request.json()), { status: 201 })
  } catch (err) {
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
    console.error("POST /api/arbres/recoltes error:", err)
    return NextResponse.json({ error: "Erreur lors de la création de la récolte" }, { status: 500 })
  }
}
