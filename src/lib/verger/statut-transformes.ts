import type { Prisma } from '@prisma/client'
import { formatNombre } from '@/lib/format-utils'
import { ErreurVerger } from './erreur'
import { statutBioDesSources } from './transformation'
import { formatJourPiece } from '@/lib/facture-regles'
import { indisponibiliteLotVerger } from './disponibilite-lot'
import { NATURE_TRANSFORMATION } from './sortie-stock'

export const CODE_TRANSFORMES_A_RECLASSER = 'TRANSFORMES_A_RECLASSER'
export interface TransformeAReclasser { id: number; description: string }

const libelle = (statut: string | null) => statut ?? 'non précisé'

/** Mouvements d'un produit partis chez un client : une bouteille cassée (perte) n'a prévenu personne. */
const SORTIS_CHEZ_UN_CLIENT = { nature: { not: 'perte' } } satisfies Prisma.MouvementStockCommercialWhereInput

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
      sources: { select: { fruitId: true, fruit: { select: { statutBioSnapshot: true } } } }, _count: { select: { mouvements: { where: SORTIS_CHEZ_UN_CLIENT } } } },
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

/**
 * Une date limite ramenée avant une fabrication déjà faite laissait un produit
 * fait de fruits périmés, sans alerte, et toujours livrable (revue du
 * 2026-12-31). Refus ferme, comme à la fabrication : connue dès le départ, cette
 * date limite aurait empêché la transformation. Le jour de la fabrication reste
 * accepté. À appeler seulement quand la date limite change.
 */
export async function exigerPeremptionApresFabrications(tx: Prisma.TransactionClient, userId: string, fruitId: number, dateRecolte: Date, datePeremption: Date) {
  const fabrications = await tx.mouvementStockCommercial.findMany({
    where: { userId, fruitId, nature: NATURE_TRANSFORMATION, transformationId: { not: null } }, orderBy: [{ date: 'asc' }, { id: 'asc' }],
    select: { date: true, transformation: { select: { produit: true, numLot: true, _count: { select: { mouvements: { where: SORTIS_CHEZ_UN_CLIENT } } } } } },
  })
  const tardives = fabrications.filter((f) => indisponibiliteLotVerger({ date: dateRecolte, datePeremption }, f.date) === 'perime')
  if (!tardives.length) return
  const produits = tardives.slice(0, 3).map((f) => `${f.transformation?.produit ?? 'un produit'}${f.transformation?.numLot ? ` (lot ${f.transformation.numLot})` : ''} le ${formatJourPiece(f.date)}`).join(', ')
  const sortis = tardives.some((f) => (f.transformation?._count.mouvements ?? 0) > 0)
  throw new ErreurVerger(
    `Date limite refusée : ces fruits ont servi à fabriquer ${produits}${tardives.length > 3 ? ` et ${tardives.length - 3} autre${tardives.length > 4 ? 's' : ''}` : ''}, après le ${formatJourPiece(datePeremption)}. `
      + (sortis
        ? 'Une partie de ces produits est déjà livrée ou facturée : gardez la date limite des fruits, et bloquez le lot du produit s’il ne doit plus être vendu.'
        : 'Annulez d’abord la transformation dans Productions > Produits transformés, ou gardez la date limite des fruits.'),
    409, 'datePeremption',
  )
}
