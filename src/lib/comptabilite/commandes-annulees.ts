import type { Prisma } from '@prisma/client'
import { refAnnulationVente, refIndemnite } from './cle-reglement'
import { enCentimes } from './monnaie'

type LigneVente = { auto: boolean; sourceType: string | null; sourceId: number | null; sourceRef?: string | null; montant: number }
/** Écriture qui annulerait cette vente (commande de boutique, réservation d'élevage) : elle la désigne dans les résultats. */
const refDe = (l: Omit<LigneVente, 'montant'>) => (l.auto ? refAnnulationVente(l) : null)

/**
 * Montant net, en centimes, des ventes annulées au plus tard à `borne` (toutes
 * sans borne). Une vente absente du résultat n'est pas annulée à cette date :
 * elle garde son montant. La somme gardée en indemnité en fait partie : elle
 * n'est ni à rendre, ni à encaisser.
 */
export async function chargerNetsVentesAnnulees(
  db: Pick<Prisma.TransactionClient, 'venteManuelle'>, userId: string, lignes: readonly LigneVente[], borne?: Date,
): Promise<Map<string, number>> {
  const bruts = new Map<string, number>()
  const refs: string[] = []
  for (const l of lignes) {
    const ref = refDe(l)
    if (!ref) continue
    bruts.set(ref, enCentimes(l.montant))
    refs.push(ref, ...(l.sourceType === 'reservation_elevage' ? [refIndemnite(ref)] : []))
  }
  const nets = new Map<string, number>()
  if (!bruts.size) return nets
  const annulations = await db.venteManuelle.findMany({
    where: { userId, auto: true, sourceType: { in: ['commande_boutique', 'reservation_elevage'] }, sourceRef: { in: refs }, ...(borne ? { date: { lte: borne } } : {}) },
    select: { sourceRef: true, montant: true },
  })
  const montants = new Map(annulations.map((a) => [a.sourceRef, enCentimes(a.montant)]))
  for (const [ref, brut] of bruts) {
    const annulation = montants.get(ref)
    if (annulation !== undefined) nets.set(ref, Math.max(0, brut + annulation + (montants.get(refIndemnite(ref)) ?? 0)))
  }
  return nets
}

/** Net de cette ligne si c'est une vente annulée ; sinon `undefined`. */
export function netVenteAnnulee(nets: ReadonlyMap<string, number>, l: Omit<LigneVente, 'montant'>): number | undefined {
  const ref = refDe(l)
  return ref ? nets.get(ref) : undefined
}
