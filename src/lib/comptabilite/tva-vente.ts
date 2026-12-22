/**
 * TVA d'une vente écrite automatiquement depuis sa source (récolte, fruits,
 * bois, vente d'élevage, abattage), telle que l'écriture, le FEC et l'aide CA3
 * la comptent.
 *
 * Revue du 2026-12-19 : l'écriture portait un taux fixe. Une
 * ferme en franchise y lisait 5,50 € de TVA que ses exports comptaient à 0 €, et
 * l'exonération d'un client n'était connue que de la facture : la TVA d'une même
 * vente changeait à la seule émission de la pièce.
 *
 * - Régime : celui en vigueur à la DATE de la vente, comme dans les exports.
 * - Client exonéré : figé sur l'écriture (`clientExonere`) quand la vente est
 *   enregistrée ou change de client. Les exports repartent de la source : sans
 *   cette mémoire, cocher la case sur une fiche réécrirait la TVA des ventes et
 *   des déclarations passées. Seule une fiche choisie exonère, jamais un nom
 *   tapé, comme sur la facture (`acheteurPiece`).
 */
import type { Prisma } from '@prisma/client'
import { chargerHistoriqueRegimeTva, collecteTvaAu } from './regime-tva-historique'
import { cleSource } from './suivi-ecriture'

type Db = Prisma.TransactionClient
/** Sources de vente qui désignent leur client par sa fiche. */
type SourceAvecClient = 'recolte' | 'recolte_arbre' | 'production_bois'

/** Taux d'une vente à sa date : 0 quand l'exploitation ne collecte pas la TVA ce jour-là ou que le client est exonéré. */
export async function tauxTvaVente(db: Db, userId: string, vente: { date: Date; taux: number; clientExonere?: boolean | null }): Promise<number> {
  if (vente.clientExonere) return 0
  const exploitation = await db.exploitation.findUnique({ where: { userId }, select: { regimeTva: true } })
  return collecteTvaAu(await chargerHistoriqueRegimeTva(db, userId), vente.date, exploitation?.regimeTva) ? vente.taux : 0
}

/**
 * Exonération à écrire sur l'écriture d'une vente, à lire AVANT de la
 * régénérer : celle déjà figée tant que le client ne change pas (`null` pour une
 * vente enregistrée avant ce suivi), sinon celle de la fiche du client.
 */
export async function clientExonereDeLaVente(db: Db, userId: string, sourceType: SourceAvecClient, sourceId: number, clientId: number | null | undefined): Promise<boolean | null> {
  const ancienne = await db.venteManuelle.findFirst({ where: { userId, auto: true, sourceType, sourceId }, select: { clientId: true, clientExonere: true } })
  if (ancienne && (ancienne.clientId ?? null) === (clientId ?? null)) return ancienne.clientExonere ?? null
  if (clientId == null) return false
  const fiche = await db.client.findFirst({ where: { id: clientId, userId }, select: { exonererTVA: true } })
  return fiche?.exonererTVA ?? false
}

/** Ventes enregistrées pour un client exonéré, par `cleSource` : l'aide CA3 les compte à 0 %, comme le FEC. */
export async function chargerVentesExonerees(db: Pick<Db, 'venteManuelle'>, userId: string, sources: Record<SourceAvecClient, Array<{ id: number }>>): Promise<Set<string>> {
  const cibles = Object.entries(sources).filter(([, ventes]) => ventes.length)
  if (!cibles.length) return new Set()
  const ecritures = await db.venteManuelle.findMany({
    where: {
      userId, auto: true, clientExonere: true,
      OR: cibles.map(([sourceType, ventes]) => ({ sourceType, sourceId: { in: ventes.map((v) => v.id) } })),
    },
    select: { sourceType: true, sourceId: true },
  })
  return new Set(ecritures.flatMap((e) => (e.sourceType && e.sourceId != null ? [cleSource(e.sourceType, e.sourceId)] : [])))
}
