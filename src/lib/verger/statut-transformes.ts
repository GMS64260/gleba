import type { Prisma } from '@prisma/client'
import { formatNombre } from '@/lib/format-utils'
import { ErreurVerger } from './erreur'
import { statutBioDesSources } from './transformation'

export const CODE_TRANSFORMES_A_RECLASSER = 'TRANSFORMES_A_RECLASSER'
export interface TransformeAReclasser { id: number; description: string }

const libelle = (statut: string | null) => statut ?? 'non précisé'

/** Refus confirmable : corriger ces fruits change le statut de produits déjà fabriqués. */
export class TransformesAReclasser extends ErreurVerger {
  readonly code = CODE_TRANSFORMES_A_RECLASSER
  constructor(public produits: TransformeAReclasser[]) {
    super('Ces fruits ont servi à des produits transformés dont le statut bio changerait aussi. Confirmez la correction de ces produits.', 409, 'statutBioSnapshot')
  }
}

/**
 * Le statut d'un produit transformé vient de ses fruits (`statutBioDesSources`).
 * Corriger une récolte le laissait à son ancienne valeur : un jus restait
 * proposé « AB » après le passage de ses fruits en conventionnel (fiche du
 * 2026-12-27). À appeler sous le verrou du stock, avant la première écriture.
 * Les documents déjà émis gardent la mention qu'ils portaient.
 */
export async function reclasserTransformes(tx: Prisma.TransactionClient, userId: string, fruitId: number, nouveau: string | null, confirme: boolean) {
  const lots = await tx.lotTransforme.findMany({
    where: { userId, sources: { some: { userId, fruitId } } }, orderBy: { id: 'asc' },
    select: { id: true, produit: true, numLot: true, unite: true, stockDisponibleCommercial: true, statutBioSnapshot: true,
      sources: { select: { fruitId: true, fruit: { select: { statutBioSnapshot: true } } } }, _count: { select: { mouvements: true } } },
  })
  const changes = lots.flatMap((lot) => {
    const statut = statutBioDesSources(lot.sources.map((s) => (s.fruitId === fruitId ? nouveau : s.fruit?.statutBioSnapshot)))
    return statut === lot.statutBioSnapshot ? [] : [{ lot, statut }]
  })
  if (changes.length && !confirme) {
    throw new TransformesAReclasser(changes.map(({ lot, statut }) => ({
      id: lot.id,
      description: `${lot.produit}, lot ${lot.numLot} : ${libelle(lot.statutBioSnapshot)} devient ${libelle(statut)}, ${formatNombre(lot.stockDisponibleCommercial, 3)} ${lot.unite} en stock.`
        + (lot._count.mouvements ? ` Une partie est déjà livrée ou facturée : ces documents gardent la mention ${libelle(lot.statutBioSnapshot)}, prévenez les clients concernés.` : ''),
    })))
  }
  for (const { lot, statut } of changes) await tx.lotTransforme.update({ where: { id: lot.id, userId }, data: { statutBioSnapshot: statut } })
}
