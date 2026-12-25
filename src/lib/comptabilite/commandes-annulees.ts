import type { Prisma } from '@prisma/client'
import { commandeAnnuleePar, refAnnulationCommande } from './cle-reglement'
import { enCentimes } from './monnaie'

type LigneVente = { auto: boolean; sourceType: string | null; sourceId: number | null; montant: number }
const venteDeCommande = (l: Omit<LigneVente, 'montant'>) => (l.auto && l.sourceType === 'commande_boutique' ? l.sourceId : null)

/**
 * Montant net, en centimes, des ventes de commandes annulées au plus tard à
 * `borne` (toutes sans borne), par commande. Une commande absente du résultat
 * n'est pas annulée à cette date : sa vente garde son montant.
 */
export async function chargerNetsCommandesAnnulees(
  db: Pick<Prisma.TransactionClient, 'venteManuelle'>, userId: string, lignes: readonly LigneVente[], borne?: Date,
): Promise<Map<number, number>> {
  const bruts = new Map<number, number>()
  for (const l of lignes) {
    const commandeId = venteDeCommande(l)
    if (commandeId != null) bruts.set(commandeId, enCentimes(l.montant))
  }
  const nets = new Map<number, number>()
  if (!bruts.size) return nets
  const annulations = await db.venteManuelle.findMany({
    where: { userId, auto: true, sourceType: 'commande_boutique', sourceRef: { in: [...bruts.keys()].map(refAnnulationCommande) }, ...(borne ? { date: { lte: borne } } : {}) },
    select: { sourceType: true, sourceRef: true, montant: true },
  })
  for (const a of annulations) {
    const commandeId = commandeAnnuleePar(a)
    if (commandeId != null && bruts.has(commandeId)) nets.set(commandeId, Math.max(0, bruts.get(commandeId)! + enCentimes(a.montant)))
  }
  return nets
}

/** Net de cette ligne si c'est la vente d'une commande annulée ; sinon `undefined`. */
export function netCommandeAnnulee(nets: ReadonlyMap<number, number>, l: Omit<LigneVente, 'montant'>): number | undefined {
  const commandeId = venteDeCommande(l)
  return commandeId != null ? nets.get(commandeId) : undefined
}
