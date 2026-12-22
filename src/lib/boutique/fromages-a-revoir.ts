/**
 * Commandes en cours de la boutique dont le fromage, déjà sorti de la cave au
 * paiement, ne peut plus partir tel quel.
 *
 * Revue du 2026-12-19 : la livraison relit ces lots (DLC dépassée : refus ;
 * lait écarté par un soin saisi après coup : confirmation), mais rien ne le
 * signalait avant. L'éleveur découvrait le refus client devant lui, ou après
 * lui avoir annoncé que sa commande était prête.
 */
import type { Prisma } from '@prisma/client'
import { formatLaitEcarte } from '@/lib/commercial/refus-fromage'
import { verdictsLotsFromage, type VerdictLotFromage } from '@/lib/elevage/stock-fromage'

/** Lot à revoir ; `bloque` : aucune confirmation ne permet de le livrer. */
export interface FromageARevoir { lotFromageId: string; nom: string; motif: string; bloque: boolean }

type Db = Pick<Prisma.TransactionClient, 'mouvementStockCommercial' | 'lotFromage' | 'collecteLait'>

function aRevoir(v: VerdictLotFromage | undefined): FromageARevoir | null {
  if (!v) return null
  if (v.dlcDepassee) return { lotFromageId: v.lotFromageId, nom: v.nom, bloque: true, motif: `date limite de consommation dépassée (${v.dlcDepassee.split('-').reverse().join('/')})` }
  if (v.laitEcarte) return { lotFromageId: v.lotFromageId, nom: v.nom, bloque: false, motif: `fabriqué avec ${formatLaitEcarte(v.laitEcarte)}` }
  return null
}

const sortiesEnCours = (db: Db, userId: string, filtre: Prisma.MouvementStockCommercialWhereInput) =>
  db.mouvementStockCommercial.findMany({
    where: { userId, fromageId: { not: null }, origineRetourId: null, retour: null, commandeBoutique: { statut: { notIn: ['annulee', 'livree'] } }, ...filtre },
    select: { fromageId: true, commandeBoutiqueId: true, commandeBoutique: { select: { numero: true } } },
    orderBy: { id: 'asc' },
  })

/** Lots à revoir de chaque commande en cours, par identifiant de commande. */
export async function fromagesARevoirParCommande(db: Db, userId: string, commandeIds: number[], date = new Date()): Promise<Map<number, FromageARevoir[]>> {
  const resultat = new Map<number, FromageARevoir[]>()
  if (!commandeIds.length) return resultat
  const sorties = await sortiesEnCours(db, userId, { commandeBoutiqueId: { in: commandeIds } })
  const verdicts = await verdictsLotsFromage(db, userId, sorties.flatMap((s) => s.fromageId ?? []), date)
  for (const s of sorties) {
    const fromage = aRevoir(verdicts.get(s.fromageId!))
    if (!fromage || s.commandeBoutiqueId == null) continue
    const liste = resultat.get(s.commandeBoutiqueId) ?? []
    if (!liste.some((f) => f.lotFromageId === fromage.lotFromageId)) liste.push(fromage)
    resultat.set(s.commandeBoutiqueId, liste)
  }
  return resultat
}

/** Numéros des commandes en cours servies avec ces lots et à revoir, dans l'ordre de leur sortie. */
export async function commandesARevoirDesLots(db: Db, userId: string, lotIds: readonly string[], date = new Date()): Promise<string[]> {
  if (!lotIds.length) return []
  const sorties = await sortiesEnCours(db, userId, { fromageId: { in: [...lotIds] } })
  const verdicts = await verdictsLotsFromage(db, userId, sorties.flatMap((s) => s.fromageId ?? []), date)
  return [...new Set(sorties.filter((s) => aRevoir(verdicts.get(s.fromageId!))).flatMap((s) => s.commandeBoutique?.numero ?? []))]
}
