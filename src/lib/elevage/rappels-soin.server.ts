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

type SoinOrigine = Pick<SoinAnimal, 'id' | 'animalId' | 'lotId' | 'type' | 'produit' | 'produitId' | 'date'>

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
    tx.soinAnimal.findMany({ where: { ...memeSoin, fait: true }, select: { date: true } }),
  ])
  const dejaCommences = new Set(commences.map((i) => i.soinId))
  // La note garde la date du soin à la création du rappel : si le soin a été redaté
  // depuis, le rappel lui revient tant qu'aucun autre soin fait ne porte cette date.
  const datesAutres = new Set(autres.map((a) => jourNote(a.date)))
  return candidats
    .filter((c) => !dejaCommences.has(c.id))
    .filter((c) => {
      const jour = (c.notes ?? '').slice(DEBUT_NOTE.length, DEBUT_NOTE.length + 10)
      return jour === jourNote(soin.date) || !datesAutres.has(jour)
    })
    .map((c) => ({ id: c.id, datePrevue: (c.datePrevue ?? c.date)?.toISOString() ?? null, type: c.type, produit: c.produit }))
}

export const phraseRappels = (rappels: RappelAFaire[]): string =>
  rappels.map((r) => `${r.produit || r.type}${r.datePrevue ? ` le ${jourNote(new Date(r.datePrevue))}` : ''}`).join(', ')
