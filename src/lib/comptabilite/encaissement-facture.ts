import type { Prisma } from '@prisma/client'
import { montantAvoirsEmis } from '@/lib/facture-utils'
import { cleFacture } from './cle-reglement'
import { enCentimes, entierCentimes } from './monnaie'
import { suiviReglementActif } from './suivi-reglement-source'
import { lireVersementsActifs } from './versement-qui-solde'

/** Ce qu'une facture émise a déjà reçu, en centimes de sa devise. */
export type EncaissementFacture = {
  regle: number
  avoirs: number
  reste: number
  /** Jour et mode du paiement, quand il est unique. */
  versement: { date: Date; modeReglement: string } | null
  /** Une partie a été rendue au client : `regle` en est net. */
  rembourse: boolean
}

/**
 * Acompte reçu ou avoir émis sur une facture : son PDF réclamait toujours la
 * totalité. Un avoir compte même sans aucun versement, et celui du montant
 * total laisse zéro à payer (revue du 2026-12-27). `null` quand il n'y a rien à
 * dire : brouillon, avoir, facture annulée, ni versement ni avoir, ou facture
 * soldée par ses versements (« Payée le » le dit déjà).
 *
 * Réservé au PDF et à sa copie envoyée au client. Le Factur-X et l'UBL gardent
 * la facture telle qu'émise : leur contenu ne change pas après coup.
 */
export async function lireEncaissementFacture(
  db: Prisma.TransactionClient,
  userId: string,
  facture: { id: number; type: string; statut: string; totalTTC: number },
): Promise<EncaissementFacture | null> {
  if (facture.type === 'avoir' || facture.statut !== 'emise') return null
  const suivi = await suiviReglementActif(db, userId, cleFacture(facture.id))
  const versements = suivi ? await lireVersementsActifs(db, userId, suivi.dossierId) : []
  const regle = versements.reduce((n, v) => n + entierCentimes(v.montantCentimes), 0)
  const avoirs = enCentimes(await montantAvoirsEmis(db, userId, facture.id))
  const reste = enCentimes(facture.totalTTC) - avoirs - regle
  if ((regle <= 0 && avoirs <= 0) || reste < 0) return null
  return { regle, avoirs, reste, versement: versements.length === 1 ? versements[0] : null, rembourse: versements.some((v) => entierCentimes(v.montantCentimes) < 0) }
}
