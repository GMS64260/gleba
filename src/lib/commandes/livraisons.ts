/** Bons de livraison d'une commande (#14) : ce qui est parti, ce qui attend, et la clôture quand tout est livré. */
import type { Prisma } from '@prisma/client'
import { INCREMENT_VERSION } from '@/lib/api/version-fiche'
import { estAHonorer, suivreLivraison, toutLivre, type SuiviLivraison } from './regles'

type Db = Pick<Prisma.TransactionClient, 'recolte'>

export const RELATIONS_LIVRAISON = {
  lignes: { orderBy: { ordre: 'asc' }, include: { espece: { select: { nom: true } } } },
  bons: {
    where: { statut: { notIn: ['annule', 'retourne'] } },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true, numero: true, statut: true, dateLivraison: true,
      lignes: { orderBy: { ordre: 'asc' }, select: { description: true, quantite: true, unite: true, articleStockType: true, articleStockId: true } },
    },
  },
} satisfies Prisma.CommandeClientInclude
export type CommandeAvecBons = Prisma.CommandeClientGetPayload<{ include: typeof RELATIONS_LIVRAISON }>
type LigneDeBon = CommandeAvecBons['bons'][number]['lignes'][number]

/** Récolte que sort une ligne de bon, ou `null`. */
export const recolteDeLigne = (l: Pick<LigneDeBon, 'articleStockType' | 'articleStockId'>): number | null =>
  l.articleStockType === 'recolte' && Number.isInteger(Number(l.articleStockId)) ? Number(l.articleStockId) : null

/** Le nom du moment suit la fiche ; celui de la commande reste si elle a disparu. */
export const nomDeLigne = (l: { especeId: string | null; produit: string; espece?: { nom: string | null } | null }): string =>
  l.especeId ? l.espece?.nom ?? (l.produit || l.especeId) : l.produit

/** Espèce de chaque lot sorti par ces bons : une ligne de bon se rapproche d'abord par son lot. */
export async function especesDesLots(db: Db, userId: string, commandes: readonly CommandeAvecBons[]): Promise<Map<number, string>> {
  const ids = [...new Set(commandes.flatMap((c) => c.bons.flatMap((b) => b.lignes.flatMap((l) => recolteDeLigne(l) ?? []))))]
  if (!ids.length) return new Map()
  return new Map((await db.recolte.findMany({ where: { userId, id: { in: ids } }, select: { id: true, especeId: true } })).map((r) => [r.id, r.especeId]))
}

export function suiviDe(commande: CommandeAvecBons, especes: Map<number, string>): SuiviLivraison {
  const lignes = (livre: boolean) =>
    commande.bons.filter((b) => (b.statut === 'livre') === livre).flatMap((b) =>
      b.lignes.map((l) => ({ quantite: l.quantite, unite: l.unite, produit: l.description, especeId: especes.get(recolteDeLigne(l) ?? NaN) ?? null })))
  return suivreLivraison(commande.lignes.map((l) => ({ ...l, produit: nomDeLigne(l) })), lignes(true), lignes(false))
}

export async function verrouillerCommande(tx: Prisma.TransactionClient, userId: string, id: string): Promise<CommandeAvecBons | null> {
  await tx.$queryRaw`SELECT id FROM commandes_clients WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`
  return tx.commandeClient.findFirst({ where: { id, userId }, include: RELATIONS_LIVRAISON })
}

export async function lireSuivi(tx: Db, userId: string, commande: CommandeAvecBons): Promise<SuiviLivraison> {
  return suiviDe(commande, await especesDesLots(tx, userId, [commande]))
}

/**
 * Après la livraison ou le retour d'un bon. Livrée en entier, la commande se
 * clôt ; un retour la rouvre, sauf si l'exploitant l'avait close lui-même :
 * `completeAvant` dit si elle l'était par ses seuls bons. Le reste d'une
 * livraison partielle est à préparer de nouveau.
 * Rend vrai quand des caisses mises de côté redeviennent actives et sont donc à recaler
 * (`recalerCommandeRouverte`, sous le verrou des affectations pris avant celui de la commande) :
 * le retour a rouvert la commande, ou (`apresRetour`) il lui rend du reste alors qu'elle n'avait
 * jamais été close. Un produit livré en entier avec un autre lot rendait sa caisse inactive sans
 * clore la commande ; le lot, réservé depuis à un autre client, en portait 16 kg pour 10 au retour
 * du bon (contre-relecture du 2027-01-01).
 */
export async function ajusterStatut(tx: Prisma.TransactionClient, userId: string, commandeId: string, completeAvant = false, apresRetour = false): Promise<boolean> {
  const commande = await verrouillerCommande(tx, userId, commandeId)
  if (!commande) return false
  const complete = toutLivre(await lireSuivi(tx, userId, commande))
  const statut = complete && estAHonorer(commande.statut) ? 'livree'
    : !complete && completeAvant && commande.statut === 'livree' && !commande.soldeMotif ? 'confirmee' : null
  // Un bon livré ou rendu change les quantités : un écran resté ouvert doit relire.
  await tx.commandeClient.update({ where: { id: commandeId }, data: { ...(statut && { statut }), ...(!complete && { preparation: 'a_preparer' }), ...INCREMENT_VERSION } })
  return statut === 'confirmee' || (apresRetour && !complete && estAHonorer(commande.statut))
}
