import type { Prisma } from '@prisma/client'
import { montantAvoirsEmis } from '@/lib/facture-utils'
import { cleFacture } from './cle-reglement'
import { enCentimes, entierCentimes } from './monnaie'
import { suiviReglementActif } from './suivi-reglement-source'
import { lireVersementsActifs, type VersementActif } from './versement-qui-solde'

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
  return encaissementDesVersements(facture.totalTTC, versements, enCentimes(await montantAvoirsEmis(db, userId, facture.id)))
}

/** Ce que ces versements et ces avoirs laissent à payer ; `null` s'ils ne changent pas ce qui est dû. */
export function encaissementDesVersements(totalTTC: number, versements: readonly VersementActif[], avoirs = 0): EncaissementFacture | null {
  const regle = versements.reduce((n, v) => n + entierCentimes(v.montantCentimes), 0)
  const reste = enCentimes(totalTTC) - avoirs - regle
  if ((regle <= 0 && avoirs <= 0) || reste < 0) return null
  return { regle, avoirs, reste, versement: versements.length === 1 ? versements[0] : null, rembourse: versements.some((v) => entierCentimes(v.montantCentimes) < 0) }
}

/** Paiement imprimé sur une facture acquittée : son jour, et ce qui a été reçu par mode, en centimes de sa devise. */
export type PaiementFacture = { date: Date | null; recus: { mode: string; centimes: number }[]; rembourse: number; /** Avoirs émis sur la facture : avec eux, les sommes reçues font le total. */ avoirs: number }

/** Sommes reçues, réunies par mode dans l'ordre où l'argent est arrivé, et total rendu au client. */
export function paiementParMode(date: Date | null, versements: readonly VersementActif[], avoirs = 0): PaiementFacture {
  const recus: PaiementFacture['recus'] = []
  let rembourse = 0
  for (const v of versements) {
    const centimes = entierCentimes(v.montantCentimes)
    if (centimes <= 0) { rembourse -= centimes; continue }
    const mode = recus.find((r) => r.mode === v.modeReglement)
    if (mode) mode.centimes += centimes
    else recus.push({ mode: v.modeReglement, centimes })
  }
  return { date, recus, rembourse, avoirs }
}

/**
 * Détail du paiement d'une facture soldée. Elle ne retient que le mode du
 * versement qui la solde : 7,25 € de virement puis 16,75 € d'espèces
 * s'imprimaient « Payée le 01/01/2027 — Espèces » (fiche du 2027-01-01).
 * Sans journal, `recus` est vide : la facture, pointée payée, dit seule son
 * mode. `null` si elle n'est pas soldée.
 */
export async function lirePaiementFacture(
  db: Prisma.TransactionClient,
  userId: string,
  facture: { id: number; type: string; statut: string; datePaiement: Date | null },
): Promise<PaiementFacture | null> {
  if (facture.type === 'avoir' || facture.statut !== 'payee') return null
  const suivi = await suiviReglementActif(db, userId, cleFacture(facture.id))
  const versements = suivi ? await lireVersementsActifs(db, userId, suivi.dossierId) : []
  return paiementParMode(facture.datePaiement, versements, enCentimes(await montantAvoirsEmis(db, userId, facture.id)))
}
