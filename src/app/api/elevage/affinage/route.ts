/**
 * API Cave / affinage (PROMPT 27).
 * GET  → inventaire : par lot fromage, stock restant (fabrication − sorties),
 *        état, DLC/DLUO et jours restants, valorisation (règles :
 *        `src/lib/elevage/cave-fromage.ts`).
 * PATCH → met à jour l'état, la DLC et/ou la DLUO d'un lot.
 */

import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAuthApi } from '@/lib/auth-utils'
import { porteeDeCreation } from '@/lib/api/portee-creation'
import { messagesBlocages } from '@/lib/blocage/blocage.server'
import prisma from '@/lib/prisma'
import { commandesARevoirDesLots } from '@/lib/boutique/fromages-a-revoir'
import { dlcDepassee, etatChoisiLotFromage, resumerLaitEcarte, stockDuLotFromage } from '@/lib/elevage/stock-fromage'
import { formatLaitEcarte } from '@/lib/commercial/refus-fromage'
import { joursAvantEcheanceCave, valoriserStockFromage } from '@/lib/elevage/cave-fromage'
import { refusDateLimiteFromage } from '@/lib/elevage/date-limite-fromage'
import { sortiesDesLotsFromage } from '@/lib/elevage/fromages-lait-ecarte'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const userId = session.user.id
  const { searchParams } = new URL(request.url)
  const inclureEcoules = searchParams.get('inclureEcoules') === '1'

  const lots = await prisma.lotFromage.findMany({
    where: { userId },
    orderBy: { dateFabrication: 'desc' },
    include: {
      mouvements: { select: { nbPieces: true, poidsKg: true, type: true } },
      ventesProduit: { where: { annule: false }, select: { quantite: true, unite: true, prixTotal: true } },
      collectes: { where: { userId, ecarteAttente: true }, select: { quantiteLitres: true } },
    },
  })

  const sortiesLaitEcarte = await sortiesDesLotsFromage(prisma, userId, lots.filter((l) => l.collectes.length).map((l) => l.id))
  const blocages = await messagesBlocages(prisma, userId, 'fromage', lots.map((l) => l.id))
  const maintenant = new Date()
  const data = lots.map((l) => {
    // Stock et valorisation : règle unique de `cave-fromage.ts`. Une vente à la
    // pièce sans pesée retire le poids moyen d'une pièce, et le prix constaté
    // garde l'unité des ventes (QA 2026-10-19 : 2 pièces à 2 €/pièce étaient
    // valorisées 0,3 kg × 2 € = 0,60 €).
    const stock = stockDuLotFromage(l)
    const { valorisation, prix } = valoriserStockFromage(
      { nbPieces: l.nbPieces, poidsTotalKg: Number(l.poidsTotalKg) || 0 },
      stock,
      l.ventesProduit.map((v) => ({ quantite: Number(v.quantite), unite: v.unite, prixTotal: Number(v.prixTotal) })),
    )
    const echeance = l.dlc ?? l.dluo
    const joursRestants = echeance ? joursAvantEcheanceCave(echeance, maintenant) : null
    const laitEcarte = resumerLaitEcarte(l.collectes)

    return {
      id: l.id,
      numeroLot: l.numeroLot,
      typeFromage: l.typeFromage,
      dateFabrication: l.dateFabrication,
      etat: l.etat,
      dluo: l.dluo,
      dlc: l.dlc,
      echeanceType: l.dlc ? 'DLC' : l.dluo ? 'DLUO' : null,
      joursRestants,
      nbPiecesInitial: l.nbPieces,
      poidsTotalKg: Number(l.poidsTotalKg),
      stockPieces: stock.restantPieces,
      stockKg: stock.restantKg,
      // Lot sorti en partie au poids : pièces encore entières, estimées d'après le poids.
      piecesEntieres: stock.entame ? stock.piecesEntieres : null,
      blocage: stock.restantPieces > 0 ? blocages.get(l.id) ?? null : null,
      // Traite écartée après la fabrication (soin saisi ensuite, écartement à la
      // main) : dit dans la cave, pas seulement au moment de vendre.
      avertissementLait: laitEcarte ? `Fabriqué avec ${formatLaitEcarte(laitEcarte)}${stock.restantPieces > 0 ? ' : vérifiez ce lot avant de le vendre' : ''}.` : null,
      // Où est parti ce fromage, pour retrouver les acheteurs (FB-2IIGEK).
      sortiesLaitEcarte: sortiesLaitEcarte.get(l.id) ?? [],
      // Prix moyen constaté des ventes du lot, dans leur unité (€/pièce ou €/kg).
      prixConstate: prix?.montant ?? null,
      unitePrixConstate: prix?.unite ?? null,
      valorisation,
      traitementThermique: l.traitementThermique,
    }
  })

  const visibles = inclureEcoules ? data : data.filter((l) => l.etat !== 'ecoule' && l.stockPieces > 0)

  // Les tuiles décrivent le stock : un lot écoulé ou épuisé, montré par le filtre
  // « Inclure les lots écoulés », n'y compte pas (équipe debug, D177).
  const enStock = data.filter((l) => l.etat !== 'ecoule' && l.stockPieces > 0)

  const stats = {
    nbLots: enStock.length,
    // Lots écartés par la vue par défaut (écoulés, ou épuisés par le calcul
    // alors qu'ils sont encore « prêts » en base) : l'écran les nomme.
    nbLotsMasques: data.length - visibles.length,
    nbLotsMasquesLaitEcarte: data.filter((l) => l.avertissementLait && !visibles.includes(l)).length,
    stockPiecesTotal: enStock.reduce((s, l) => s + l.stockPieces, 0),
    stockKgTotal: Math.round(enStock.reduce((s, l) => s + l.stockKg, 0) * 100) / 100,
    valorisationTotale: Math.round(
      enStock.reduce((s, l) => s + (l.valorisation ?? 0), 0) * 100
    ) / 100,
    nbAlerteDlc: enStock.filter((l) => l.joursRestants != null && l.joursRestants <= 7).length,
  }

  // `porteeVente` : la cave vend aussi (`POST /api/elevage/ventes`) ; sous elle, la clé d'une vente envoyée est gardée jusqu'à sa réponse.
  return NextResponse.json({ data: visibles, stats, porteeVente: porteeDeCreation('vente-elevage', session) })
}

const patchSchema = z.object({
  id: z.string().min(1),
  etat: z.enum(['affinage', 'pret', 'ecoule']).optional(),
  dlc: z.coerce.date().nullable().optional(),
  dluo: z.coerce.date().nullable().optional(),
})

export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  try {
    const parsed = patchSchema.safeParse(await request.json())
    if (!parsed.success) {
      return NextResponse.json({ error: 'Données invalides', details: parsed.error.flatten() }, { status: 400 })
    }
    const { id, ...updates } = parsed.data
    const existing = await prisma.lotFromage.findFirst({ where: { id, userId: session.user.id } })
    if (!existing) return NextResponse.json({ error: 'Lot introuvable' }, { status: 404 })
    const refusDate = refusDateLimiteFromage(existing, updates)
    if (refusDate) return NextResponse.json(refusDate, { status: 422 })
    const lot = await prisma.lotFromage.update({ where: { id }, data: { ...updates, ...etatChoisiLotFromage(existing.etat, updates.etat) } })
    // Commandes déjà servies avec ce lot et pas encore remises : une DLC
    // corrigée et déjà passée les rend impossibles à livrer. La date est déjà
    // enregistrée : une lecture en échec ne doit pas faire croire le contraire.
    const commandesARevoir = updates.dlc && dlcDepassee(updates.dlc, new Date())
      ? await commandesARevoirDesLots(prisma, session.user.id, [id]).catch((err) => { console.error('PATCH /api/elevage/affinage commandes à revoir:', err); return [] })
      : []
    return NextResponse.json({ data: lot, commandesARevoir })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    console.error('PATCH /api/elevage/affinage error:', err)
    return NextResponse.json({ error: 'Erreur interne du serveur' }, { status: 500 })
  }
}
