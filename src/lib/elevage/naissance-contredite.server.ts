/**
 * Corriger la date de naissance d'un animal ne le rend pas plus jeune que ce
 * qu'il a déjà vécu : ses parents, ses petits, ses mises bas, ses saillies et
 * ses pesées (signalement du 2026-12-27 : une mère née après sa fille), ni que
 * les soins qu'il a reçus (fiche du 2027-01-02).
 *
 * La création d'un lien et celle d'un événement contrôlaient déjà ces dates ;
 * la correction de la fiche, elle, ne regardait que l'arrivée et la sortie.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { jourCivilStocke } from '@/lib/jour-civil'
import { motifMiseBasAvantNaissanceMere, motifPeseeAvantNaissance, motifSaillieAvantNaissance } from './chronologie'

type Db = Prisma.TransactionClient | PrismaClient

const jourFr = (date: Date) => (jourCivilStocke(date) ?? '').split('-').reverse().join('/')
const nomDe = (a: { id: number; nom: string | null; identifiant: string | null }) => a.nom || a.identifiant || `animal n° ${a.id}`

/** Un soin à faire se redate en le faisant : seuls comptent les soins donnés. */
function soinContredit(dates: (Date | null | undefined)[], naissance: string): string | null {
  const premier = dates.flatMap((d) => jourCivilStocke(d) ?? []).sort()[0]
  return premier && premier < naissance
    ? `Un soin est noté fait le ${premier.split('-').reverse().join('/')} sur cet animal : il était déjà né. Choisissez une naissance plus ancienne, ou corrigez d'abord ce soin.`
    : null
}

/** Message de refus nommant l'événement que la nouvelle date contredit, sinon `null`. */
export async function motifNaissanceContredite(db: Db, userId: string, animalId: number, naissance: Date): Promise<string | null> {
  const nouvelle = { dateNaissance: naissance }
  const select = { id: true, nom: true, identifiant: true, dateNaissance: true } as const
  const [fiche, enfant, miseBas, saillieFemelle, saillieMale, pesee, soin, injection] = await Promise.all([
    db.animal.findFirst({ where: { id: animalId, userId }, select: { mere: { select }, pere: { select } } }),
    db.animal.findFirst({ where: { userId, dateNaissance: { not: null }, OR: [{ mereId: animalId }, { pereId: animalId }] }, orderBy: { dateNaissance: 'asc' }, select }),
    db.naissanceAnimale.findFirst({ where: { userId, mereId: animalId }, orderBy: { date: 'asc' }, select: { date: true } }),
    db.saillie.findFirst({ where: { userId, femelleId: animalId }, orderBy: { date: 'asc' }, select: { date: true } }),
    db.saillie.findFirst({ where: { userId, maleId: animalId }, orderBy: { date: 'asc' }, select: { date: true } }),
    db.pesee.findFirst({ where: { userId, animalId }, orderBy: { date: 'asc' }, select: { date: true } }),
    db.soinAnimal.findFirst({ where: { userId, animalId, fait: true }, orderBy: { date: 'asc' }, select: { date: true } }),
    db.injectionSoin.findFirst({ where: { userId, soin: { animalId }, statut: 'realisee', dateRealisee: { not: null } }, orderBy: { dateRealisee: 'asc' }, select: { dateRealisee: true } }),
  ])
  const jour = jourCivilStocke(naissance) ?? ''
  for (const [parent, role] of [[fiche?.mere, 'sa mère'], [fiche?.pere, 'son père']] as const) {
    if (parent?.dateNaissance && (jourCivilStocke(parent.dateNaissance) ?? '') > jour) {
      return `Naissance du ${jourFr(naissance)} : ${role} (${nomDe(parent)}) est né${role === 'sa mère' ? 'e' : ''} le ${jourFr(parent.dateNaissance)}. Corrigez l'une des deux dates.`
    }
  }
  if (enfant?.dateNaissance && (jourCivilStocke(enfant.dateNaissance) ?? '') < jour) {
    return `Naissance du ${jourFr(naissance)} : son petit ${nomDe(enfant)} est né le ${jourFr(enfant.dateNaissance)}, avant lui. Corrigez l'une des deux dates.`
  }
  return (miseBas ? motifMiseBasAvantNaissanceMere(miseBas.date, nouvelle) : null)
    ?? (saillieFemelle ? motifSaillieAvantNaissance(saillieFemelle.date, nouvelle, 'femelle') : null)
    ?? (saillieMale ? motifSaillieAvantNaissance(saillieMale.date, nouvelle, 'mâle') : null)
    ?? (pesee ? motifPeseeAvantNaissance(pesee.date, nouvelle) : null)
    ?? soinContredit([soin?.date, injection?.dateRealisee], jour)
}
