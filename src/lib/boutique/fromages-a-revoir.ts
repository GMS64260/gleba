/**
 * Fromages sortis de la cave pour les commandes de la boutique : le lot servi
 * sur chaque ligne, et les commandes dont le fromage ne peut plus partir tel
 * quel, ou est parti avant que son lait soit écarté.
 *
 * Revue du 2026-12-19 : la livraison relit ces lots (DLC dépassée : refus ;
 * lait écarté par un soin saisi après coup : confirmation), mais rien ne le
 * signalait avant. L'éleveur découvrait le refus client devant lui, ou après
 * lui avoir annoncé que sa commande était prête. FB-2IIGEK et FB-E10SZ7
 * (2026-12-24) : une commande remise ne portait ni son lot ni l'alerte.
 */
import type { Prisma } from '@prisma/client'
import { formatLaitEcarte } from '@/lib/commercial/refus-fromage'
import { verdictsLotsFromage, type VerdictLotFromage } from '@/lib/elevage/stock-fromage'

/** Lot à revoir ; `bloque` : aucune confirmation ne permet de le livrer ; `remis` : le client l'a déjà. */
export interface FromageARevoir { lotFromageId: string; nom: string; motif: string; bloque: boolean; remis?: boolean }
/** Pièces d'un lot sorties de la cave pour une ligne de commande. */
export interface LotFromageServi { lotFromageId: string; numeroLot: string; quantite: number }

type Db = Pick<Prisma.TransactionClient, 'mouvementStockCommercial' | 'lotFromage' | 'collecteLait' | 'blocageLot'>

function aRevoir(v: VerdictLotFromage | undefined): FromageARevoir | null {
  if (!v) return null
  if (v.retrait) return { lotFromageId: v.lotFromageId, nom: v.nom, bloque: true, motif: v.retrait }
  if (v.dlcDepassee) return { lotFromageId: v.lotFromageId, nom: v.nom, bloque: true, motif: `date limite de consommation dépassée (${v.dlcDepassee.split('-').reverse().join('/')})` }
  if (v.laitEcarte) return { lotFromageId: v.lotFromageId, nom: v.nom, bloque: false, motif: `fabriqué avec ${formatLaitEcarte(v.laitEcarte)}` }
  return null
}

const sortiesEnCours = (db: Db, userId: string, terminees: string[], filtre: Prisma.MouvementStockCommercialWhereInput) =>
  db.mouvementStockCommercial.findMany({
    where: { userId, fromageId: { not: null }, origineRetourId: null, retour: null, commandeBoutique: { statut: { notIn: terminees } }, ...filtre },
    select: { fromageId: true, commandeBoutiqueId: true, commandeBoutique: { select: { numero: true, statut: true } } },
    orderBy: { id: 'asc' },
  })

/** Lots servis sur chaque ligne de ces commandes, par identifiant de ligne ; retours déduits. */
export async function lotsServisParLigne(db: Pick<Db, 'mouvementStockCommercial'>, userId: string, commandeIds: number[]): Promise<Map<number, LotFromageServi[]>> {
  const resultat = new Map<number, LotFromageServi[]>()
  if (!commandeIds.length) return resultat
  const sorties = await db.mouvementStockCommercial.findMany({
    where: { userId, commandeBoutiqueId: { in: commandeIds }, ligneCommandeBoutiqueId: { not: null }, fromageId: { not: null }, origineRetourId: null, retour: null },
    select: { ligneCommandeBoutiqueId: true, quantite: true, fromage: { select: { id: true, numeroLot: true } } },
    orderBy: [{ fromage: { dateFabrication: 'asc' } }, { id: 'asc' }],
  })
  for (const { ligneCommandeBoutiqueId: ligneId, quantite, fromage } of sorties) {
    const liste = resultat.get(ligneId!) ?? []
    const deja = liste.find((l) => l.lotFromageId === fromage!.id)
    if (deja) deja.quantite += quantite
    else liste.push({ lotFromageId: fromage!.id, numeroLot: fromage!.numeroLot, quantite })
    resultat.set(ligneId!, liste)
  }
  return resultat
}

/**
 * Lots à revoir de chaque commande, par identifiant de commande. Remise, elle
 * ne signale que le lait écarté : une date passée depuis n'apprend rien.
 */
export async function fromagesARevoirParCommande(db: Db, userId: string, commandeIds: number[], date = new Date()): Promise<Map<number, FromageARevoir[]>> {
  const resultat = new Map<number, FromageARevoir[]>()
  if (!commandeIds.length) return resultat
  const sorties = await sortiesEnCours(db, userId, ['annulee'], { commandeBoutiqueId: { in: commandeIds } })
  const verdicts = await verdictsLotsFromage(db, userId, sorties.flatMap((s) => s.fromageId ?? []), date)
  for (const s of sorties) {
    const remis = s.commandeBoutique?.statut === 'livree'
    const verdict = verdicts.get(s.fromageId!)
    const lot = aRevoir(remis && verdict ? { ...verdict, dlcDepassee: null } : verdict)
    if (!lot || s.commandeBoutiqueId == null) continue
    const fromage = remis ? { ...lot, remis } : lot
    const liste = resultat.get(s.commandeBoutiqueId) ?? []
    if (!liste.some((f) => f.lotFromageId === fromage.lotFromageId)) liste.push(fromage)
    resultat.set(s.commandeBoutiqueId, liste)
  }
  return resultat
}

/** Numéros des commandes en cours servies avec ces lots et à revoir, dans l'ordre de leur sortie. */
export async function commandesARevoirDesLots(db: Db, userId: string, lotIds: readonly string[], date = new Date()): Promise<string[]> {
  if (!lotIds.length) return []
  const sorties = await sortiesEnCours(db, userId, ['annulee', 'livree'], { fromageId: { in: [...lotIds] } })
  const verdicts = await verdictsLotsFromage(db, userId, sorties.flatMap((s) => s.fromageId ?? []), date)
  return [...new Set(sorties.filter((s) => aRevoir(verdicts.get(s.fromageId!))).flatMap((s) => s.commandeBoutique?.numero ?? []))]
}
