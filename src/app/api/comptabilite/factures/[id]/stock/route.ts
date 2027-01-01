import { NextRequest, NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { requireAuthApi } from '@/lib/auth-utils'
import { retournerStockCommercial } from '@/lib/commercial/stock'
import { dateCivile, dateCivileSchema, ErreurCommerciale } from '@/lib/commercial/regles'
import { dateIsoFacture, formatJourPiece } from '@/lib/facture-regles'
import { erreurCommerciale } from '@/lib/commercial/http'
import { invalidateKpi } from '@/lib/kpi'
import { ajusterStatut, lireSuivi, verrouillerCommande } from '@/lib/commandes/livraisons'
import { recalerCommandeRouverte, verrouillerAffectations } from '@/lib/commandes/service'
import { toutLivre } from '@/lib/commandes/regles'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  try {
    const id = Number((await params).id)
    if (!Number.isSafeInteger(id) || id <= 0) throw new ErreurCommerciale('Facture introuvable', 404)
    const body = await request.json()
    if (body.action !== 'retourner') throw new ErreurCommerciale('Action inconnue', 400)
    // Jour réel du retour, s'il n'est pas d'aujourd'hui : daté du jour de la
    // saisie, il interdisait de refaire la vente à sa vraie date (revue du 2026-12-31).
    // Même schéma que le retour d'un bon : un jour inexistant (31 février) est refusé, pas décalé.
    const lue = body.dateRetour == null || body.dateRetour === '' ? null : dateCivileSchema.safeParse(body.dateRetour)
    if (lue && !lue.success) throw new ErreurCommerciale('Date du retour invalide', 400)
    const jourRetour = lue?.success ? lue.data : null
    const aujourdhui = dateIsoFacture(new Date())
    if (jourRetour && jourRetour > aujourdhui) throw new ErreurCommerciale('Indiquez la date réelle du retour, aujourd’hui ou avant', 400)
    await prisma.$transaction(async (tx) => {
      // Même ordre que la facturation d'un BL : documents puis facture.
      await tx.$queryRaw`SELECT id FROM documents_commerciaux WHERE user_id = ${session.user.id} AND facture_id = ${id} ORDER BY id FOR UPDATE`
      await tx.$queryRaw`SELECT id FROM factures WHERE user_id = ${session.user.id} AND id = ${id} FOR UPDATE`
      const facture = await tx.facture.findFirst({ where: { id, userId: session.user.id } })
      if (!facture || facture.type !== 'facture') throw new ErreurCommerciale('Facture de vente introuvable', 404)
      // Une facture regroupe les bons de plusieurs commandes : chacune se verrouille
      // avant le stock, comme au retour d'un seul bon, puis retrouve son reste.
      const livres = { userId: session.user.id, factureId: id, type: 'livraison', statut: 'livre' }
      const bons = await tx.documentCommercial.findMany({ where: { ...livres, commandeId: { not: null } }, select: { commandeId: true } })
      const commandes = new Map<string, boolean>()
      // Ce retour rend du reste à chaque commande et recale ses caisses, rouverte ou non : le verrou de la feuille de préparation d'abord.
      if (bons.length) await verrouillerAffectations(tx, session.user.id)
      for (const commandeId of [...new Set(bons.map((b) => b.commandeId!))].sort()) {
        const commande = await verrouillerCommande(tx, session.user.id, commandeId)
        if (commande) commandes.set(commandeId, toutLivre(await lireSuivi(tx, session.user.id, commande)))
      }
      const livraison = facture.dateLivraison ?? facture.date
      if (jourRetour && jourRetour < dateIsoFacture(livraison)) throw new ErreurCommerciale(`Cette vente date du ${formatJourPiece(livraison)} : son retour ne peut pas la précéder.`, 400)
      const avantRetour = new Date()
      await retournerStockCommercial(tx, session.user.id, { factureId: id })
      if (jourRetour && jourRetour !== aujourdhui) {
        await tx.mouvementStockCommercial.updateMany({ where: { userId: session.user.id, factureId: id, origineRetourId: { not: null }, createdAt: { gte: avantRetour } }, data: { date: dateCivile(jourRetour) } })
      }
      await tx.documentCommercial.updateMany({ where: livres, data: { statut: 'retourne' } })
      for (const [commandeId, complete] of commandes) {
        if (await ajusterStatut(tx, session.user.id, commandeId, complete, true)) await recalerCommandeRouverte(tx, session.user.id, commandeId)
      }
    }, { timeout: 30_000 })
    invalidateKpi(session.user.id)
    return NextResponse.json({ success: true })
  } catch (cause) { return erreurCommerciale(cause) }
}
