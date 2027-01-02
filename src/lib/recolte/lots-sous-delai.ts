/**
 * Récoltes déjà faites pendant le délai avant récolte d'un traitement que l'on vient de noter ou de redater.
 *
 * Dans l'ordre habituel, Gleba refuse de vendre un lot cueilli trop tôt. Noté après coup, le traitement ne disait rien
 * des lots déjà partis : 2 kg livrés le 24, cueillis le 19, pour un traitement du 17 à trois jours de délai (fiche du
 * 2027-01-01). La saisie reste possible, c'est la réalité du travail : les lots et leurs sorties sont nommés, rien
 * n'est changé sur eux.
 */
import type { Prisma } from '@prisma/client'
import { jourAffiche } from '@/lib/jour-civil'
import { formatQuantite } from './quantites'
import { uniteConnue } from '@/lib/commandes/stock-promis'
import { verdictDarLot, type TraitementDar } from './dar'
import { jugerTraitementsFruits } from '@/lib/verger/dar'
import { NATURE_TRANSFORMATION } from '@/lib/verger/sortie-stock'
import { DAR_DEFAUT_LEGAL_JOURS } from '@/lib/phyto/delai-avant-recolte'

type Db = Pick<Prisma.TransactionClient, 'intervention' | 'recolte' | 'recolteArbre' | 'observationSante' | 'operationArbre'>
const MS_JOUR = 86_400_000
/** Ce qui a quitté la ferme, ou peut encore la quitter. Une perte ou un écart d'inventaire n'a nourri personne. */
const STATUTS = ['en_stock', 'vendu', 'don', 'consomme']
/** Parts sorties d'un lot suivi par le journal : il reste « en stock » même quand tout est parti. */
const SORTIES: Record<string, string> = {
  livraison: 'livrés', don: 'donnés', caisse_don: 'donnés', consomme: 'consommés à la ferme', caisse_personnel: 'consommés à la ferme',
  [NATURE_TRANSFORMATION]: 'transformés', caisse_transformation: 'transformés',
}
function partsSorties(mouvements: { nature: string; quantite: number }[], texte: (n: number) => string): string {
  return [...new Set(Object.values(SORTIES))].flatMap((verbe) => {
    const total = mouvements.reduce((n, m) => n + (SORTIES[m.nature] === verbe ? m.quantite : 0), 0)
    return total > 0 ? [`${texte(total)} ${verbe}`] : []
  }).join(' et ')
}

export interface LotSousDelai { type: 'recolte' | 'fruit'; id: number; texte: string; sorti: boolean }

export async function lotsRecoltesPendantLeDelai(db: Db, userId: string, interventionId: number): Promise<{ lots: LotSousDelai[]; message: string } | null> {
  const t = await db.intervention.findFirst({
    where: { id: interventionId, userId, fait: true, type: 'traitement_phyto' },
    select: {
      cultureId: true, plancheId: true, parcelleId: true, arbreId: true, date: true, dar: true, darIndicatif: true, produitPhyto: true, geste: true, natureProduit: true, numAMM: true,
      produitPhytoRef: { select: { id: true, darJours: true, nomCommercial: true, classification: true } },
    },
  })
  if (!t || (t.cultureId == null && !t.plancheId && !t.parcelleId && t.arbreId == null)) return null
  // Bornes de lecture seulement : le verdict, lui, dit si le jour de récolte tombe dans le délai (trois jours sans délai connu).
  const delai = Math.max(t.dar ?? 0, t.produitPhytoRef?.darJours ?? 0, DAR_DEFAUT_LEGAL_JOURS)
  const periode = { gte: new Date(t.date.getTime() - MS_JOUR), lt: new Date(t.date.getTime() + (delai + 2) * MS_JOUR) }
  const recoltes = t.cultureId == null && !t.plancheId && !t.parcelleId ? [] : await db.recolte.findMany({
    where: {
      userId, statut: { in: STATUTS }, date: periode,
      ...(t.cultureId != null ? { cultureId: t.cultureId } : t.plancheId ? { culture: { plancheId: t.plancheId } } : { culture: { planche: { parcelleGeoId: t.parcelleId } } }),
    },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    select: {
      id: true, date: true, quantite: true, unite: true, statut: true, cultureId: true, dateVente: true, dateSortie: true, clientNom: true,
      culture: { select: { plancheId: true, planche: { select: { parcelleGeoId: true } } } },
      mouvementsCommerciaux: { where: { nature: { in: Object.keys(SORTIES) } }, select: { nature: true, quantite: true } },
    },
  })
  const lots = recoltes.flatMap((r): LotSousDelai[] => {
    const verdict = verdictDarLot({ id: r.id, cultureId: r.cultureId, plancheId: r.culture?.plancheId ?? null, parcelleId: r.culture?.planche?.parcelleGeoId ?? null, date: r.date }, [t as TraitementDar])
    if (!verdict.blocages.length) return []
    const q = (n: number) => formatQuantite(n, uniteConnue(r.unite)), parts = partsSorties(r.mouvementsCommerciaux, q)
    const suite = r.statut === 'vendu' ? `vendus${r.dateVente ? ` le ${jourAffiche(r.dateVente)}` : ''}${r.clientNom ? ` à ${r.clientNom}` : ''}`
      : r.statut === 'don' ? `donnés${r.dateSortie ? ` le ${jourAffiche(r.dateSortie)}` : ''}`
        : r.statut === 'consomme' ? `consommés à la ferme${r.dateSortie ? ` le ${jourAffiche(r.dateSortie)}` : ''}`
          : parts ? `dont ${parts}` : 'encore en stock'
    return [{ type: 'recolte', id: r.id, sorti: r.statut !== 'en_stock' || !!parts, texte: `${q(r.quantite)} récoltés le ${jourAffiche(r.date)}, ${suite}` }]
  })
  // Arbre ou parcelle traités : les fruits cueillis trop tôt, même règle (`src/lib/verger/dar.ts`).
  const fruits = t.cultureId != null || t.plancheId ? [] : await db.recolteArbre.findMany({
    where: { userId, statut: { in: STATUTS }, date: periode, ...(t.arbreId != null ? { arbreId: t.arbreId } : { parcelleId: t.parcelleId }) },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    select: {
      id: true, arbreId: true, lotArbresId: true, parcelleId: true, date: true, quantite: true, statut: true, dateVente: true, clientNom: true,
      mouvementsCommerciaux: { where: { nature: { in: Object.keys(SORTIES) } }, select: { nature: true, quantite: true } },
    },
  })
  const juges = await jugerTraitementsFruits(db, userId, fruits)
  for (const f of fruits) {
    if (!(juges.get(f.id) ?? []).some((j) => j.source === 'intervention' && j.date.getTime() === t.date.getTime() && j.verdict.niveau === 'bloquant')) continue
    const q = (n: number) => formatQuantite(n, 'kg'), parts = partsSorties(f.mouvementsCommerciaux, q)
    const suite = f.statut === 'vendu' ? `vendus${f.dateVente ? ` le ${jourAffiche(f.dateVente)}` : ''}${f.clientNom ? ` à ${f.clientNom}` : ''}`
      : f.statut === 'consomme' && !parts ? 'consommés à la ferme' : parts ? `dont ${parts}` : 'encore en stock'
    lots.push({ type: 'fruit', id: f.id, sorti: f.statut !== 'en_stock' || !!parts, texte: `${q(f.quantite)} de fruits récoltés le ${jourAffiche(f.date)}, ${suite}` })
  }
  if (!lots.length) return null
  const sortis = lots.filter((l) => l.sorti).length
  return {
    lots,
    message: `${lots.length > 1 ? `${lots.length} récoltes ont été cueillies` : 'Une récolte a été cueillie'} pendant le délai de ce traitement : ${lots.map((l) => l.texte).join(' ; ')}. ${
      sortis ? `${sortis > 1 ? 'Des lots sont déjà sortis' : 'Un lot est déjà sorti'} : vérifiez la date du traitement, puis qui les a reçus, par le suivi de chaque lot dans Récoltes.` : 'Vérifiez la date du traitement avant de vendre.'
    } Rien n’a été changé sur ces récoltes.`,
  }
}
