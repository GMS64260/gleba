/**
 * Suppression d'un compte en base : une seule séquence, pour le membre
 * (`DELETE /api/account`) comme pour l'administration
 * (`DELETE /api/admin/users/[id]`).
 *
 * Elle est jouée deux fois en base : d'abord à blanc, puis pour de bon. Entre les
 * deux, l'abonnement est arrêté chez Stripe, et cela ne se rattrape pas : quand
 * la base refusait ensuite la suppression, le compte restait vivant, sans son
 * abonnement (revue du 2026-12-22).
 *
 * Fichier SERVEUR uniquement.
 */

import type { Prisma } from '@prisma/client'
import { NextResponse } from 'next/server'

import { arreterAvantSuppression } from '@/lib/abonnement/stripe'
import {
  reprendreReferentielCommunaute, retirerPhotosReferentiel, supprimerDonneesSansCleEtrangere, supprimerFichiersUtilisateur,
} from '@/lib/account-lifecycle'
import { purgerCaisseEntrainementTx } from '@/lib/caisse/conservation'
import prisma from '@/lib/prisma'

/** `photos` : fichiers à effacer une fois la suppression acquise. */
export interface Suppression {
  reprises: number
  photos: string[]
}

async function supprimerTx(tx: Prisma.TransactionClient, userId: string): Promise<Suppression> {
  // Décision produit #2 : les fiches de référentiel PARTAGÉES sont reprises par
  // « Communauté Gleba » avant le delete, et les fiches privées dont un autre
  // membre se sert sont détachées ; le reste part en cascade.
  const { reprises } = await reprendreReferentielCommunaute(tx, userId)
  const photos = await retirerPhotosReferentiel(tx, userId)
  // Seules les données de caisse d'entraînement partent ; un fait réel fait
  // échouer la transaction (fonction SQL et clés RESTRICT).
  await purgerCaisseEntrainementTx(tx, userId)
  await tx.user.delete({ where: { id: userId } })
  await supprimerDonneesSansCleEtrangere(tx, userId)
  // Contrôles différés joués ici : la répétition n'est jamais validée, et Prisma
  // rend pour réussie une transaction que la base refuse à la validation.
  await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`
  return { reprises, photos }
}

/** Panne passagère : aucune connexion libre, ou interblocage avec la saisie d'un équipier. */
const PASSAGERE = /Unable to start a transaction|deadlock detected|write conflict/i
const ESSAIS = 3

async function enTransaction<T>(jouer: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let essai = 1; ; essai++) {
    try {
      // Le cascade emporte toutes les données du compte (cultures, récoltes,
      // animaux…) : délai élargi pour les comptes volumineux.
      return await prisma.$transaction(jouer, { maxWait: 5_000, timeout: 30_000 })
    } catch (err) {
      if (essai === ESSAIS || !(err instanceof Error && PASSAGERE.test(err.message))) throw err
    }
  }
}

/** Ce que la personne peut faire d'un refus, selon qui a demandé la suppression. */
const SUITES = {
  membre: {
    bloquee: 'Écrivez à contact@gleba.fr pour que nous la terminions.',
    aRejouer: 'Recommencez dans un instant ; si cela continue, écrivez à contact@gleba.fr.',
  },
  administration: {
    bloquee: 'La cause est dans le journal du serveur.',
    aRejouer: 'Recommencez dans un instant ; la cause est dans le journal du serveur.',
  },
}
type Demandeur = keyof typeof SUITES

/** Deux onglets, ou le membre et l'administration en même temps : l'autre demande a abouti. */
const dejaSupprime = () => NextResponse.json({ error: 'Ce compte est déjà supprimé.' }, { status: 404 })

function echec(err: unknown, message: string): NextResponse {
  console.error('Suppression de compte :', err)
  return NextResponse.json({ error: message }, { status: 500 })
}

/** Refus d'une des deux transactions : P2025 n'y vient que de `user.delete`. */
const refus = (err: unknown, message: string) =>
  (err as { code?: string } | null)?.code === 'P2025' ? dejaSupprime() : echec(err, message)

class RepetitionTerminee extends Error {}

/**
 * Joue la suppression, puis l'annule. À appeler AVANT d'arrêter les paiements.
 * Rend `null` si elle aboutira, sinon le refus à renvoyer : rien n'a changé.
 */
export async function refusSuppressionImpossible(userId: string, par: Demandeur = 'membre'): Promise<NextResponse | null> {
  try {
    await enTransaction(async (tx) => {
      await supprimerTx(tx, userId)
      throw new RepetitionTerminee()
    })
    return null
  } catch (err) {
    if (err instanceof RepetitionTerminee) return null
    return refus(err, `La suppression n’a pas pu aboutir. Rien n’a été effacé et l’abonnement n’a pas changé. ${SUITES[par].bloquee}`)
  }
}

/** Supprime le compte et ses données, une fois les paiements arrêtés. Rend le refus à renvoyer si la base échoue. */
export async function supprimerCompteEnBase(userId: string, par: Demandeur = 'membre'): Promise<Suppression | NextResponse> {
  try {
    return await enTransaction((tx) => supprimerTx(tx, userId))
  } catch (err) {
    return refus(err, `Le compte n’est pas encore supprimé, mais les prélèvements éventuels sont arrêtés. ${SUITES[par].aRejouer}`)
  }
}

/**
 * Toute la suppression : répétition à blanc, arrêt des paiements, base, puis
 * fichiers. Rend le refus à renvoyer si une étape échoue.
 */
export async function supprimerCompte(
  userId: string,
  par: Demandeur = 'membre'
): Promise<{ reprises: number; dossiersSupprimes: number } | NextResponse> {
  const refusBase = await refusSuppressionImpossible(userId, par)
  if (refusBase) return refusBase
  try {
    await arreterAvantSuppression(userId)
  } catch (err) {
    const compte = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } }).catch(() => ({ id: userId }))
    if (!compte) return dejaSupprime()
    return echec(err, `Le compte n’est pas supprimé : l’arrêt de l’abonnement n’a pas été confirmé. ${SUITES[par].aRejouer}`)
  }
  const suppression = await supprimerCompteEnBase(userId, par)
  if (suppression instanceof NextResponse) return suppression
  // Après la validation seulement : un échec du disque n'annule pas une suppression acquise.
  const { dossiersSupprimes } = await supprimerFichiersUtilisateur(userId, suppression.photos)
  return { reprises: suppression.reprises, dossiersSupprimes }
}
