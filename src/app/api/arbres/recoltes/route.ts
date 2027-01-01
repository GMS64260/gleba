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
import { cibleDe, SELECT_LOT_CIBLE } from "@/lib/verger/cible"
import { chargerVerdictsDarFruits } from "@/lib/verger/dar"
import { chargerBlocages } from "@/lib/blocage/blocage.server"
import { cleFruits, cleStockLie, libelleFruits, stockLieRetenu } from "@/lib/boutique/stock-lie"
import { chargerSuiviDesLignes } from "@/lib/comptabilite/suivi-ecriture"
import { chargerSuiviCommercialVerger } from "@/lib/verger/suivi-commercial"
import { lotVergerFigeEnListe } from "@/lib/verger/sortie-stock"
import { estSortieDeCloture } from "@/lib/verger/statut-recolte-arbre"
import { quantitesCaisse } from "@/lib/caisse/reservations"
import { chargerMarchesDeCloture } from "@/lib/caisse/verger-caisse"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"
import { chargerAvoirsBois } from "@/lib/comptabilite/avoirs-bois.server"
import { repartirAvoirsParLot } from "@/lib/comptabilite/avoirs-bois"
import { chargerMonnaiesVentesBrutes, monnaieVenteBrute } from "@/lib/comptabilite/devise-ecritures"
import { deviseCouranteExploitation } from "@/lib/comptabilite/devise-reglement"
import { montantVenteFruit } from "@/lib/verger/montant-vente"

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
            variete: true,
          },
        },
        lotArbres: { select: SELECT_LOT_CIBLE },
      },
      orderBy: { date: "desc" },
    })

    const verdicts = await chargerVerdictsDarFruits(prisma, userId, recoltes)
    // Fruits promis à des commandes de la boutique, tous lots de la même variété confondus.
    // Un marché, lui, emporte des kilos d'un lot précis.
    const [retenu, emportes] = await Promise.all([stockLieRetenu(prisma, userId), quantitesCaisse(prisma, userId)])
    const aVendre = (r: (typeof recoltes)[number]) => {
      if (r.statut !== 'en_stock') return {}
      const groupeVente = cleFruits(libelleFruits(cibleDe(r)))
      return { groupeVente, promisBoutique: retenu.get(cleStockLie({ type: 'fruit', ref: groupeVente })) ?? 0, affecteMarche: emportes.get(`fruit:${r.id}:kg`) ?? 0, delaiAvantRecolte: verdicts.get(r.id)?.niveau === 'bloquant', bloque: !!verdicts.get(r.id)?.retrait }
    }
    const blocages = await chargerBlocages(prisma, userId, 'fruit', recoltes.filter(r => r.statut === 'en_stock').map(r => r.id))
    const suivi = await chargerSuiviDesLignes(userId, recoltes.filter(r => r.statut === 'vendu').map(r => ({ id: String(r.id), source: 'RecolteArbre', sourceId: r.id, factureId: r.factureId })))
    const commercial = await chargerSuiviCommercialVerger(userId, 'fruit', recoltes.filter(r => r.stockDisponibleCommercial != null).map(r => r.id))
    const marches = await chargerMarchesDeCloture(prisma, userId, recoltes.flatMap(r => r.mouvementsCommerciaux.filter(m => estSortieDeCloture(m.nature)).map(m => m.id)))
    const couvertes = await facturesCouvertes(prisma, userId, recoltes.map(r => r.factureId))
    // Avoirs des ventes directes facturées, répartis comme pour le bois : la
    // carte « Vendu / livré » gardait le montant d'une facture ramenée à zéro.
    const vendusFactures = recoltes.filter(r => r.statut === 'vendu' && r.factureId != null)
    const avoirs = await chargerAvoirsBois(userId, { factureOrigineIds: [...new Set(vendusFactures.map(r => r.factureId!))] }, 'fruit')
    const avoirsParLot = repartirAvoirsParLot(avoirs, vendusFactures.map(r => ({ id: r.id, factureId: r.factureId, montant: montantVenteFruit(r) })))
    // Devise de chaque vente : celle de sa facture ou de son écriture. Une vente
    // en euros n'est pas réétiquetée en francs quand la ferme change de territoire.
    const deviseCourante = deviseCouranteExploitation(await prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } }))
    const vendus = recoltes.filter(r => r.statut === 'vendu').map(r => ({ sourceType: 'recolte_arbre' as const, id: r.id, factureId: r.factureId }))
    const monnaies = await chargerMonnaiesVentesBrutes(userId, vendus, deviseCourante)
    const vente = (r: (typeof recoltes)[number]) => r.statut !== 'vendu' ? {} : {
      avoirsTTC: Math.round((avoirsParLot.get(r.id) ?? 0) * 100) / 100,
      devise: monnaieVenteBrute(monnaies, { sourceType: 'recolte_arbre', id: r.id }, deviseCourante),
    }
    // `figeCommercial` : seul un BL ou une facture interdit de corriger ou de
    // supprimer le lot ; ses pertes et usages internes s'annulent un à un.
    // `factureCouverte` : facture annulée ou couverte par des avoirs, la vente peut s'annuler.
    return NextResponse.json(recoltes.map(r => ({ ...r, blocage: blocages.get(r.id) ?? null, factureCouverte: couvertes.has(r.factureId!), warnings: verdicts.get(r.id)?.avertissements, ...aVendre(r), ...vente(r), ecriture: suivi.get(String(r.id))?.ecriture,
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
// Même règle que les pesées de légumes : supprimée depuis, elle n'est ni refaite ni annoncée enregistrée.
export const POST = creationRejouable(creer, {
  encoreLa: async (corps, userId) => {
    const id = corps && typeof corps === "object" && !Array.isArray(corps) ? corps.id : null
    return typeof id !== "number" || (await prisma.recolteArbre.count({ where: { id, userId } })) > 0
  },
})

async function creer(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    return NextResponse.json(await creerRecolteFruit(session!.user.id, await request.json()), { status: 201 })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
    console.error("POST /api/arbres/recoltes error:", err)
    return NextResponse.json({ error: "Erreur lors de la création de la récolte" }, { status: 500 })
  }
}
