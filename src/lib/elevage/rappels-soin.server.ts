/**
 * Rappels nés d'un soin fait (« Rappel du soin du 27/12/2026 »).
 *
 * Un rappel est un soin à part entière, sans lien enregistré vers le soin
 * d'origine : effacer ce soin, saisi sur le mauvais animal, laissait le rappel à
 * faire sur ce même animal, au tableau de bord, au calendrier et au registre
 * (signalement du 2026-12-27). On le reconnaît à sa cible, son produit et sa note.
 */
import type { Prisma, SoinAnimal } from '@prisma/client'

const DEBUT_NOTE = 'Rappel du soin du '
const jourNote = (date: Date) => date.toLocaleDateString('fr-FR', { timeZone: 'UTC' })

export interface RappelAFaire { id: number; datePrevue: string | null; type: string; produit: string | null }

type SoinOrigine = Pick<SoinAnimal, 'id' | 'animalId' | 'lotId' | 'type' | 'produit' | 'produitId' | 'date' | 'fait'>

/**
 * Soin dont ce rappel est né : le dernier enregistré avant lui, à la date que
 * porte sa note. Deux vaccins identiques le même jour ont chacun leur rappel :
 * effacer le doublon emportait celui de l'autre (revue du 2026-12-28). Un soin
 * redaté depuis garde son rappel, un soin rouvert aussi.
 */
function origineDuRappel(rappel: { id: number; notes: string | null }, soins: readonly Pick<SoinOrigine, 'id' | 'date' | 'fait'>[]): number | null {
  const jour = (rappel.notes ?? '').slice(DEBUT_NOTE.length, DEBUT_NOTE.length + 10)
  const avant = soins.filter((s) => s.id < rappel.id)
  const duJour = avant.filter((s) => jourNote(s.date) === jour)
  const faits = (duJour.length > 0 ? duJour : avant).filter((s) => s.fait)
  const possibles = faits.length > 0 ? faits : duJour
  return possibles.length > 0 ? Math.max(...possibles.map((s) => s.id)) : null
}

/** Rappels de ce soin encore à faire, sans injection réalisée ni dose prélevée. */
export async function rappelsDuSoin(tx: Prisma.TransactionClient, userId: string, soin: SoinOrigine): Promise<RappelAFaire[]> {
  const memeSoin = { userId, id: { not: soin.id }, animalId: soin.animalId, lotId: soin.lotId, type: soin.type, produit: soin.produit, produitId: soin.produitId }
  const candidats = await tx.soinAnimal.findMany({
    where: { ...memeSoin, fait: false, quantitePreleveeStock: 0, notes: { startsWith: DEBUT_NOTE } },
    select: { id: true, datePrevue: true, date: true, type: true, produit: true, notes: true },
    orderBy: { date: 'asc' },
  })
  if (candidats.length === 0) return []
  const [commences, autres] = await Promise.all([
    tx.injectionSoin.findMany({ where: { userId, soinId: { in: candidats.map((c) => c.id) }, statut: 'realisee' }, select: { soinId: true } }),
    tx.soinAnimal.findMany({ where: { ...memeSoin, fait: true }, select: { id: true, date: true, fait: true } }),
  ])
  const dejaCommences = new Set(commences.map((i) => i.soinId))
  return candidats
    .filter((c) => !dejaCommences.has(c.id) && origineDuRappel(c, [soin, ...autres]) === soin.id)
    .map((c) => ({ id: c.id, datePrevue: (c.datePrevue ?? c.date)?.toISOString() ?? null, type: c.type, produit: c.produit }))
}

export const phraseRappels = (rappels: RappelAFaire[]): string =>
  rappels.map((r) => `${r.produit || r.type}${r.datePrevue ? ` le ${jourNote(new Date(r.datePrevue))}` : ''}`).join(', ')
