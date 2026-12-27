/**
 * Chronologie d'une récolte réalisée sur un arbre : jamais datée dans le futur
 * (FB-EFZIYD) ni avant la plantation connue de l'arbre (FB-LSBHGO). Règle
 * commune à la création, à la correction, à l'assistant et au déplacement de la
 * date de plantation.
 */
import type { Prisma } from '@prisma/client'
import { dateIsoFacture, formatJourPiece } from '@/lib/facture-regles'
import { apresDemain } from '@/lib/interventions/date-realisee'
import { cibleDe, SELECT_LOT_CIBLE } from './cible'
import { ErreurVerger } from './erreur'

/**
 * Un jour de marge, comme au maraîchage : en Nouvelle-Calédonie, la récolte du
 * matin est déjà datée du lendemain de Paris. L'écran, lui, compare au jour du
 * navigateur, sans marge.
 */
export function refusRecolteArbreFuture(date: Date | string, maintenant: Date = new Date()): string | null {
  if (!apresDemain(new Date(date), maintenant)) return null
  return `Une récolte se date au plus tard aujourd’hui (${formatJourPiece(maintenant)}) : elle entre au stock dès son enregistrement. Datez-la du jour où elle a été faite.`
}

/** Même règle pour le bois : le lot se vend dès son enregistrement. */
export function refusProductionBoisFuture(date: Date | string, maintenant: Date = new Date()): string | null {
  if (!apresDemain(new Date(date), maintenant)) return null
  return `Une production de bois se date au plus tard aujourd’hui (${formatJourPiece(maintenant)}) : elle entre au stock dès son enregistrement. Datez-la du jour où elle a été faite.`
}

/** Sans date de plantation connue, rien n'est refusé. */
export function refusRecolteAvantPlantation(date: Date | string, datePlantation: Date | string | null | undefined, genre: 'arbre' | 'lot' = 'arbre'): string | null {
  if (!datePlantation || dateIsoFacture(date) >= dateIsoFacture(datePlantation)) return null
  if (genre === 'lot') return `Date de récolte refusée : ce lot d’arbres a pour date de plantation le ${formatJourPiece(datePlantation)}, après la récolte du ${formatJourPiece(date)}. Corrigez la date de la récolte ou, si elle est fausse, la date de plantation du lot.`
  return `Date de récolte refusée : cet arbre a pour date de plantation le ${formatJourPiece(datePlantation)}, après la récolte du ${formatJourPiece(date)}. Corrigez la date de la récolte ou, si elle est fausse, la date de plantation sur la fiche de l’arbre.`
}

export function exigerDateRecolteArbre(date: Date, datePlantation: Date | null | undefined, genre: 'arbre' | 'lot' = 'arbre') {
  const refus = refusRecolteArbreFuture(date) ?? refusRecolteAvantPlantation(date, datePlantation, genre)
  if (refus) throw new ErreurVerger(refus, 400, 'date')
}

/**
 * Repousser la plantation après une récolte déjà enregistrée rendrait celle-ci
 * impossible. Avancer la date, l'effacer ou la garder reste toujours permis.
 * À appeler dans la transaction, avant l'écriture de l'arbre.
 */
export async function exigerPlantationAvantRecoltes(
  tx: Prisma.TransactionClient, userId: string,
  arbres: readonly { id: number; datePlantation: Date | null }[], nouvelle: Date | null | undefined, genre: 'arbre' | 'lot' = 'arbre',
) {
  if (!nouvelle) return
  const jour = dateIsoFacture(nouvelle)
  const repousses = arbres.filter(a => !a.datePlantation || dateIsoFacture(a.datePlantation) < jour).map(a => a.id)
  if (!repousses.length) return
  const premiere = await tx.recolteArbre.findFirst({
    where: { userId, ...(genre === 'lot' ? { lotArbresId: { in: repousses } } : { arbreId: { in: repousses } }) }, orderBy: { date: 'asc' },
    select: { date: true, arbre: { select: { id: true, nom: true } }, lotArbres: { select: SELECT_LOT_CIBLE } },
  })
  if (!premiere || dateIsoFacture(premiere.date) >= jour) return
  throw new ErreurVerger(
    `Date de plantation refusée : « ${cibleDe(premiere).nom} » a déjà une récolte du ${formatJourPiece(premiere.date)}, avant le ${formatJourPiece(nouvelle)}. Corrigez d’abord cette récolte dans Verger > Productions, ou choisissez une date de plantation antérieure.`,
    409, 'datePlantation',
  )
}
