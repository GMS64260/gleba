import type { Prisma } from '@prisma/client'
import { ErreurCommerciale } from '@/lib/commercial/regles'
import { CODE_RECOLTE_PERIMEE, jourPeremptionFr, peremptionDepassee } from './peremption'

/** Produit de boutique dont la récolte source est périmée ; `peremption` : « AAAA-MM-JJ ». */
export type RecoltePerimee = { produitId: number; nom: string; peremption: string }

/**
 * Commande dont une récolte a passé sa date de péremption depuis l'achat. Refus
 * confirmable (422) : le producteur seul sait si le client a été servi à temps
 * ou si le lot a été remplacé.
 */
export class ErreurRecoltePerimee extends ErreurCommerciale {
  readonly code = CODE_RECOLTE_PERIMEE
  constructor(readonly produits: RecoltePerimee[], ctx: { refus: string; condition: string }) {
    const noms = produits.map((p) => `${p.nom} (${jourPeremptionFr(p.peremption)})`).join(', ')
    super(`${ctx.refus} : date de péremption dépassée pour ${noms}. ${ctx.condition}`, 422)
  }
}

/** Corps JSON du refus, ou `null` si l'erreur n'en est pas un. */
export function corpsRefusPeremption(cause: unknown): { status: number; corps: { error: string; code: string; details: { produits: RecoltePerimee[] } } } | null {
  return cause instanceof ErreurRecoltePerimee
    ? { status: cause.status, corps: { error: cause.message, code: cause.code, details: { produits: cause.produits } } }
    : null
}

/**
 * Produits de boutique dont la récolte source est périmée à `date`, par
 * identifiant de produit. Lecture bornée à l'exploitation (`userId`) ; un
 * produit sans récolte source, ou sans date de péremption, n'y figure pas.
 */
export async function chargerProduitsPerimes(
  db: Pick<Prisma.TransactionClient, 'produitBoutique'>,
  userId: string,
  produitIds: number[],
  date: Date = new Date(),
): Promise<Map<number, RecoltePerimee>> {
  const resultat = new Map<number, RecoltePerimee>()
  if (!produitIds.length) return resultat
  const produits = await db.produitBoutique.findMany({
    where: { id: { in: produitIds }, userId, recolte: { userId, datePeremption: { not: null } } },
    select: { id: true, nom: true, recolte: { select: { datePeremption: true } } },
  })
  for (const p of produits) {
    const peremption = peremptionDepassee(p.recolte?.datePeremption, date)
    if (peremption) resultat.set(p.id, { produitId: p.id, nom: p.nom, peremption })
  }
  return resultat
}
