/**
 * API Production Bois
 * GET /api/arbres/bois - Liste des productions
 * POST /api/arbres/bois - Créer une production
 */

import { NextRequest, NextResponse } from "next/server"
import { creationRejouable } from "@/lib/api/creation-rejouable"
import prisma from "@/lib/prisma"
import { facturesCouvertes } from "@/lib/facture-utils"
import { chargerSuiviDesLignes } from "@/lib/comptabilite/suivi-ecriture"
import { chargerSuiviCommercialVerger } from "@/lib/verger/suivi-commercial"
import { lotVergerFigeEnListe } from "@/lib/verger/sortie-stock"
import { estSortieDeCloture } from "@/lib/verger/statut-recolte-arbre"
import { chargerMarchesDeCloture } from "@/lib/caisse/verger-caisse"
import { quantiteBois } from "@/lib/commercial/stock-types"
import { requireAuthApi } from "@/lib/auth-utils"
import { m3PleinToStere, stereToM3Plein } from "@/lib/recolte/lot"
// Types de production bois : liste unique partagée avec l'écran (QA cmvnp0dm9).
import { CODE_ARBRE_REQUIS, refusOrigineBois, refusTypeProductionBois } from "@/lib/verger/production-bois"
import { prixFruitApi, dateRecolteApi, quantiteLotApi } from '@/lib/verger/creation-recolte'
import { refusBoisAvantPlantation, refusProductionBoisFuture } from '@/lib/verger/date-recolte-arbre'
import { ErreurVerger } from '@/lib/verger/erreur'
import { chargerBlocages } from '@/lib/blocage/blocage.server'
import { prochainNumeroLotVerger } from '@/lib/verger/numero-lot'
import { verrouillerStockCommercial } from '@/lib/stocks/verrou-commercial'
import { chargerAvoirsBois } from '@/lib/comptabilite/avoirs-bois.server'
import { repartirAvoirsParLot } from '@/lib/comptabilite/avoirs-bois'
import { chargerMonnaiesVentesBrutes, monnaieVenteBrute } from '@/lib/comptabilite/devise-ecritures'
import { deviseCouranteExploitation } from '@/lib/comptabilite/devise-reglement'
import { lireRefCible, SELECT_LOT_CIBLE } from '@/lib/verger/cible'
import { chargerCibleObservee } from '@/lib/verger/cible-observee'
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

// DEV3 #4 — Destinations canoniques (audit Marc 2026-05-14)
export const DESTINATIONS_BOIS = [
  { value: "Stock interne", label: "Stock interne" },
  { value: "Vente", label: "Vente" },
  { value: "Auto-consommation", label: "Auto-consommation" },
  { value: "Don", label: "Don" },
]

// DEV3 #4 — Qualités de bois (audit Marc)
export const QUALITES_BOIS = [
  { value: "Bois d'œuvre", label: "Bois d'œuvre" },
  { value: "Bois de chauffage", label: "Bois de chauffage" },
  { value: "BRF", label: "BRF" },
  { value: "Plaquette", label: "Plaquette" },
  { value: "Piquet", label: "Piquet" },
  { value: "Déchet vert", label: "Déchet vert" },
]

// GET /api/arbres/bois
export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const userId = session!.user.id
    const searchParams = request.nextUrl.searchParams

    // Filtres
    const arbreId = searchParams.get("arbreId")
    const year = searchParams.get("year")
    const type = searchParams.get("type")
    const destination = searchParams.get("destination")

    const where: Record<string, unknown> = { userId }

    if (arbreId) {
      where.arbreId = parseInt(arbreId)
    }

    if (year) {
      const yearNum = parseInt(year)
      where.date = {
        gte: new Date(yearNum, 0, 1),
        lt: new Date(yearNum + 1, 0, 1),
      }
    }

    if (type) {
      where.type = type
    }

    if (destination) {
      where.destination = destination
    }

    const productions = await prisma.productionBois.findMany({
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

    const suivi = await chargerSuiviDesLignes(userId, productions.filter(p => p.statut === 'vendu').map(p => ({ id: String(p.id), source: 'ProductionBois', sourceId: p.id, factureId: p.factureId })))
    const commercial = await chargerSuiviCommercialVerger(userId, 'bois', productions.filter(p => p.stockDisponibleCommercial != null).map(p => p.id))
    // Avoirs des ventes directes facturées : répartis au prorata du prix entre
    // les lots d'une même facture, pour que la carte « CA Ventes » les déduise
    // comme les Rapports (FB-6Y9GPS).
    const vendusFactures = productions.filter(p => p.statut === 'vendu' && p.factureId != null)
    const avoirs = await chargerAvoirsBois(userId, { factureOrigineIds: [...new Set(vendusFactures.map(p => p.factureId!))] })
    const avoirsParLot = repartirAvoirsParLot(avoirs, vendusFactures.map(p => ({ id: p.id, factureId: p.factureId, montant: p.prixVente || 0 })))
    // Devise de chaque vente : celle de sa facture ou de son écriture, pas celle du jour.
    const deviseCourante = deviseCouranteExploitation(await prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } }))
    const vendus = productions.filter(p => p.statut === 'vendu').map(p => ({ sourceType: 'production_bois' as const, id: p.id, factureId: p.factureId }))
    const monnaies = await chargerMonnaiesVentesBrutes(userId, vendus, deviseCourante)
    const marches = await chargerMarchesDeCloture(prisma, userId, productions.flatMap(p => p.mouvementsCommerciaux.filter(m => estSortieDeCloture(m.nature)).map(m => m.id)))
    const couvertes = await facturesCouvertes(prisma, userId, vendusFactures.map(p => p.factureId))
    const blocages = await chargerBlocages(prisma, userId, 'bois', productions.filter(p => p.statut === 'en_stock').map(p => p.id))
    // `figeCommercial` : seul un BL ou une facture interdit de corriger ou de
    // supprimer le lot ; ses usages internes s'annulent un à un.
    // `factureCouverte` : facture annulée ou couverte par des avoirs, la vente peut s'annuler.
    return NextResponse.json(productions.map(p => ({ ...p, blocage: blocages.get(p.id) ?? null, factureCouverte: couvertes.has(p.factureId!), avoirsTTC: Math.round((avoirsParLot.get(p.id) ?? 0) * 100) / 100,
      ...(p.statut === 'vendu' ? { devise: monnaieVenteBrute(monnaies, { sourceType: 'production_bois', id: p.id }, deviseCourante) } : {}), ecriture: suivi.get(String(p.id))?.ecriture, ventesCommerciales: commercial.get(p.id) ?? [],
      mouvementsCommerciaux: p.mouvementsCommerciaux.map(m => ({ ...m, marche: marches.get(m.id) })),
      figeCommercial: lotVergerFigeEnListe('bois', quantiteBois(p), p.stockDisponibleCommercial, p.mouvementsCommerciaux, p._count.mouvementsCommerciaux) })))
  } catch (err) {
    console.error("GET /api/arbres/bois error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la récupération des productions de bois" },
      { status: 500 }
    )
  }
}

// POST /api/arbres/bois
export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const userId = session!.user.id
    const body = await request.json()
    const prixVente = prixFruitApi(body.prixVente, 'prixVente')

    // Validation. Un type hors liste n'aurait aucun libellé à afficher sur la
    // vente ni sur la facture (QA cmvnp0dm9).
    const refusType = refusTypeProductionBois(body.type)
    if (refusType) {
      return NextResponse.json({ error: refusType, champ: "type" }, { status: 400 })
    }

    return await prisma.$transaction(async tx => {
      await verrouillerStockCommercial(tx, userId)
      // Arbre ou lot d'arbres du compte, si la saisie en nomme un. Le bois d'un
      // lot clos s'accepte à toute date : il se débite après l'arrachage.
      const cible = lireRefCible(body)
      const effectifConcerne = cible ? await chargerCibleObservee(tx, userId, cible, body.effectifConcerne, null) : null
      const origine = !cible ? null
        : cible.lotArbresId != null
          ? await tx.lotArbres.findFirst({ where: { id: cible.lotArbresId, userId }, select: { espece: true, parcelleGeoId: true, datePlantation: true } })
          : await tx.arbre.findFirst({ where: { id: cible.arbreId, userId }, select: { espece: true, parcelleGeoId: true, datePlantation: true } })

      // QA 2026-07-30 — Une production d'élagage ou d'abattage était acceptée sans
      // arbre : la ligne partait orpheline, avec un numéro de lot dégradé et une
      // colonne « Arbre » vide, sans rien signaler à l'opérateur. L'arbre, ou son
      // lot, est la clé de traçabilité de ces deux opérations.
      const refusOrigine = refusOrigineBois(body.type, Boolean(origine))
      if (refusOrigine) return NextResponse.json({ error: refusOrigine, code: CODE_ARBRE_REQUIS }, { status: 422 })

      const dateProd = dateRecolteApi(body.date, 'date', new Date())!
      // Ni dans le futur, ni avant que l'arbre ou le lot soit en terre (revue du 2026-12-31).
      const refusDate = refusProductionBoisFuture(dateProd)
        ?? refusBoisAvantPlantation(dateProd, origine?.datePlantation, cible?.lotArbresId != null ? 'lot' : 'arbre')
      if (refusDate) throw new ErreurVerger(refusDate, 400, 'date')

      // DEV3 #4 — Conversion automatique stère ↔ m³ plein
      // Si l'utilisateur saisit l'un, on calcule l'autre.
      let volumeM3 = quantiteLotApi(body.volumeM3, 'volumeM3')
      let volumeStere = quantiteLotApi(body.volumeStere, 'volumeStere')
      const poidsKg = quantiteLotApi(body.poidsKg, 'poidsKg')
      if (volumeM3 != null && volumeStere == null) volumeStere = m3PleinToStere(volumeM3)
      if (volumeStere != null && volumeM3 == null) volumeM3 = stereToM3Plein(volumeStere)
      // Un lot sans quantité entrait « en stock » puis restait introuvable : la
      // liste du stock ne montre que les lots dont il reste quelque chose
      // (équipe debug, D82). Même exigence que pour une récolte de fruits.
      if (!(quantiteBois({ volumeStere, volumeM3, poidsKg }).quantite > 0)) {
        throw new ErreurVerger('Indiquez un volume ou un poids supérieur à zéro.', 400, 'volumeM3')
      }

      // DEV3 #4 — Parcelle d'origine : par défaut celle de l'arbre ou du lot, surchargeable
      const parcelleId =
        body.parcelleId !== undefined ? body.parcelleId : origine?.parcelleGeoId ?? null
      if (parcelleId != null && typeof parcelleId !== 'string') throw new ErreurVerger('Parcelle invalide.', 400, 'parcelleId')
      const parcelle = parcelleId ? await tx.parcelleGeo.findFirst({ where: { id: parcelleId, userId }, select: { nom: true } }) : null
      if (parcelleId && !parcelle) throw new ErreurVerger('Parcelle non trouvée.', 400, 'parcelleId')

      const numLot = typeof body.numLot === 'string' && body.numLot.trim()
        ? body.numLot.trim()
        : await prochainNumeroLotVerger(tx, userId, { date: dateProd, parcelleNom: parcelle?.nom, espece: origine?.espece ?? body.type })

      const production = await tx.productionBois.create({
        data: {
          userId,
          ...cible,
          effectifConcerne,
          date: dateProd,
          type: body.type,
          volumeM3,
          volumeStere,
          poidsKg,
          statut: "en_stock",
          destination: body.destination || null,
          prixVente: prixVente ?? null,
          notes: body.notes || null,
          // DEV3 #4
          parcelleId,
          numLot,
          qualiteBois: body.qualiteBois || null,
        },
        include: {
          arbre: {
            select: {
              id: true,
              nom: true,
              type: true,
            },
          },
          lotArbres: { select: SELECT_LOT_CIBLE },
          parcelle: { select: { id: true, nom: true } },
        },
      })

      return NextResponse.json(production, { status: 201 })
    })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
    console.error("POST /api/arbres/bois error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la création de la production de bois" },
      { status: 500 }
    )
  }
}
