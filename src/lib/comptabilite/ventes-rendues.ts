import type { Prisma } from '@prisma/client'
import { ventilationEcritureFec, ventilationSourceBruteFec } from './fec'
import type { PieceATaxer } from './tva-encaissement'

/**
 * Ventes d'élevage payées, remboursées en entier puis annulées (FB-0GSK8S), pour la TVA à
 * l'encaissement. Leur écriture a disparu, mais la TVA du paiement a été déclarée à son
 * trimestre : l'effacer changeait une déclaration déposée. Elle y reste, et l'annulation la
 * reprend à sa date. Une vente facturée est lue par sa facture et son avoir.
 */
export async function chargerVentesRendues(
  db: Pick<Prisma.TransactionClient, 'cibleReglement' | 'venteProduit'>,
  userId: string,
  libelle: string,
  aLEncaissementAu: (date: Date) => boolean,
): Promise<PieceATaxer[]> {
  const cibles = await db.cibleReglement.findMany({
    where: {
      userId, type: 'VenteProduit',
      dossier: { cibles: { none: { type: 'Facture' } }, reglements: { some: { OR: [{ annuleLe: null }, { natureAnnulation: 'rejet' }] } } },
    },
    select: { cle: true, reference: true },
  })
  if (cibles.length === 0) return []
  const cles = new Map(cibles.map((c) => [Number(c.reference), c.cle]))
  const ventes = await db.venteProduit.findMany({
    where: { userId, id: { in: [...cles.keys()] }, annule: true, factureId: null, prixTotal: { gt: 0 } },
    select: { id: true, date: true, dateAnnulation: true, prixTotal: true, tauxTVA: true },
  })
  return ventes.filter((v) => aLEncaissementAu(v.date)).flatMap((v): PieceATaxer[] => {
    const { htCentimes: ht, tvaCentimes: tva } = ventilationEcritureFec({ montant: v.prixTotal, ...ventilationSourceBruteFec(v.prixTotal, v.tauxTVA) }, 'vente')
    const commun = { cle: cles.get(v.id)!, payeLe: null, libelle }, taux = String(v.tauxTVA)
    return [
      { ...commun, date: v.date, lignes: [{ taux, ht, tva }] },
      { ...commun, date: v.dateAnnulation ?? v.date, corrige: true, lignes: [{ taux, ht: -ht, tva: -tva }] },
    ]
  })
}
