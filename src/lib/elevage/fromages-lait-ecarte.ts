import type { Prisma } from '@prisma/client'
import { libelleJourCivil } from '@/lib/jour-civil'
import { arrondirKg } from './cave-fromage'
import { messageFromagesTouches, type SignalementFromages, type SortieFromageFaite } from './message-fromages-ecartes'
import { resumerLaitEcarte, stockDuLotFromage } from './stock-fromage'

export type { SignalementFromages } from './message-fromages-ecartes'

/**
 * Fromages déjà faits avec un lait qui vient d'être écarté (revue du
 * 2026-12-19).
 *
 * Un soin saisi après coup, une injection redatée ou un changement de lot
 * peuvent écarter une traite déjà transformée. La vente suivante du fromage
 * demande bien une confirmation, mais rien ne nommait le lot concerné ni ce qui
 * en était déjà sorti. Chaque écriture qui écarte des traites rend donc ce
 * signalement, dans le champ `fromagesEcartes` de sa réponse. Il informe : il
 * ne bloque rien et ne change aucun montant.
 */

type Db = Pick<Prisma.TransactionClient, 'collecteLait' | 'lotFromage'>
const ORDRE_SORTIES: Prisma.MouvementFromageOrderByWithRelationInput[] = [{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }]

const CHAMPS_SORTIE = {
  date: true, type: true, nbPieces: true, poidsKg: true, venteProduitId: true,
  mouvementsCommerciaux: {
    take: 1,
    select: {
      document: { select: { id: true, numero: true } },
      facture: { select: { id: true, numero: true } },
      commandeBoutique: { select: { id: true, numero: true, statut: true } },
    },
  },
} satisfies Prisma.MouvementFromageSelect

type Sortie = Prisma.MouvementFromageGetPayload<{ select: typeof CHAMPS_SORTIE }>

const jourFr = (d: Date) => libelleJourCivil(d, { day: '2-digit', month: '2-digit', year: 'numeric' }) ?? ''

const SORTIES_SANS_VENTE: Record<string, string> = {
  sortie_don: 'don',
  sortie_autoconsommation: 'consommation à la ferme',
  sortie_transformation: 'transformation',
}

/** Pièce à laquelle rattacher une sortie : identifiant pour regrouper, libellé pour l'écran. */
function origineSortie(m: Sortie): { origine: string; libelle: string } {
  const jour = `du ${jourFr(m.date)}`
  const sansVente = SORTIES_SANS_VENTE[m.type]
  if (sansVente) return { origine: `${m.type}:${jour}`, libelle: `${sansVente} ${jour}` }
  if (m.venteProduitId != null) return { origine: `vente:${m.venteProduitId}`, libelle: `vente ${jour}` }
  const lien = m.mouvementsCommerciaux[0]
  if (lien?.document) return { origine: `bon:${lien.document.id}`, libelle: `bon ${lien.document.numero}` }
  if (lien?.facture) return { origine: `facture:${lien.facture.id}`, libelle: `facture ${lien.facture.numero}` }
  if (lien?.commandeBoutique) {
    const { id, numero, statut } = lien.commandeBoutique
    const remise = ['livree', 'annulee'].includes(statut)
    return { origine: `boutique:${id}`, libelle: `commande ${numero} de la boutique${remise ? '' : ', pas encore remise'}` }
  }
  // Une vente de caisse n'a ni bon ni facture : ses sorties se cumulent.
  if (lien) return { origine: 'marche', libelle: `ventes au marché, la dernière le ${jourFr(m.date)}` }
  return { origine: `vente:${jour}`, libelle: `vente ${jour}` }
}

/**
 * Sorties encore dehors, par pièce d'origine. Un retour porte des quantités
 * négatives et recopie les liens de sa sortie : il s'en déduit. Une perte ou un
 * ajustement n'a servi personne.
 */
function sortiesFaites(mouvements: Sortie[]): SortieFromageFaite[] {
  const groupes = new Map<string, SortieFromageFaite>()
  for (const m of mouvements) {
    if (m.type === 'sortie_perte' || m.type === 'ajustement') continue
    const { origine, libelle } = origineSortie(m)
    const s = groupes.get(origine) ?? { origine, libelle, pieces: 0, kg: 0 }
    s.pieces += m.nbPieces
    s.kg = arrondirKg(s.kg + Number(m.poidsKg))
    if (m.type !== 'retour_commercial') s.libelle = libelle
    groupes.set(origine, s)
  }
  return [...groupes.values()].filter((s) => s.pieces > 0 || (s.pieces === 0 && s.kg > 0))
}

/**
 * Lots de fromage faits avec les traites qui viennent d'être écartées, `null`
 * s'il n'y en a pas. À appeler dans la transaction qui les écarte, avec les
 * seules traites nouvellement écartées. Aucune requête sans traite.
 */
export async function fromagesTouchesParEcartement(db: Db, userId: string, collecteIds: string[]): Promise<SignalementFromages | null> {
  if (collecteIds.length === 0) return null
  const touchees = await db.collecteLait.findMany({
    where: { userId, id: { in: collecteIds }, lotFromageId: { not: null } },
    select: { lotFromageId: true },
    distinct: ['lotFromageId'],
  })
  const ids = touchees.flatMap((c) => c.lotFromageId ?? [])
  if (ids.length === 0) return null
  const lots = (await db.lotFromage.findMany({
    where: { userId, id: { in: ids } },
    orderBy: [{ dateFabrication: 'asc' }, { id: 'asc' }],
    select: {
      id: true, typeFromage: true, numeroLot: true, nbPieces: true, poidsTotalKg: true,
      collectes: { where: { userId, ecarteAttente: true }, select: { quantiteLitres: true } },
      mouvements: { where: { userId }, orderBy: ORDRE_SORTIES, select: CHAMPS_SORTIE },
    },
  })).flatMap((l) => {
    const laitEcarte = resumerLaitEcarte(l.collectes)
    return laitEcarte
      ? [{
          lotFromageId: l.id,
          nom: `${l.typeFromage} · ${l.numeroLot}`,
          laitEcarte,
          piecesRestantes: stockDuLotFromage(l).restantPieces,
          sorties: sortiesFaites(l.mouvements),
        }]
      : []
  })
  return lots.length ? { message: messageFromagesTouches(lots), lots } : null
}

/**
 * Ce qui est déjà parti de ces lots, par lot. La cave garde ainsi la liste
 * complète une fois l'alerte fermée, lot épuisé compris (FB-2IIGEK).
 */
export async function sortiesDesLotsFromage(
  db: Pick<Prisma.TransactionClient, 'mouvementFromage'>, userId: string, lotIds: readonly string[],
): Promise<Map<string, SortieFromageFaite[]>> {
  if (!lotIds.length) return new Map()
  const mouvements = await db.mouvementFromage.findMany({
    where: { userId, lotFromageId: { in: [...lotIds] } }, orderBy: ORDRE_SORTIES, select: { ...CHAMPS_SORTIE, lotFromageId: true },
  })
  return new Map(lotIds.map((id) => [id, sortiesFaites(mouvements.filter((m) => m.lotFromageId === id))]))
}

/** Champ additif d'une réponse : absent quand aucun fromage n'est concerné. */
export const champFromagesEcartes = (s: SignalementFromages | null | undefined): { fromagesEcartes?: SignalementFromages } =>
  s ? { fromagesEcartes: s } : {}
