/**
 * Un emprunt dans le journal des règlements (E66) : le capital versé par le
 * prêteur, et celui que chaque échéance lui rend. Ces sommes passent en banque
 * sans être une recette ni une dépense ; les intérêts et l'assurance, eux, ont
 * leur dépense (`emprunts.server.ts`).
 */
import type { Prisma } from '@prisma/client'
import type { CibleResolue } from './cibles-reglement'
import { jourCivilStocke } from '@/lib/jour-civil'
import { cleEcheanceEmprunt, cleEmprunt } from './cle-reglement'
import { entierCentimes, ErreurReglement } from './monnaie'

const jour = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/')
export const pieceEmprunt = (id: number) => 'EMP-' + id

export async function resoudreCibleEmprunt(db: Prisma.TransactionClient, userId: string, demande: { type: 'Emprunt' | 'EcheanceEmprunt'; id: number }): Promise<CibleResolue> {
  const echeance = demande.type === 'EcheanceEmprunt' ? await db.echeanceEmprunt.findFirst({ where: { id: demande.id, userId }, include: { emprunt: true } }) : null
  const emprunt = echeance?.emprunt ?? (demande.type === 'Emprunt' ? await db.emprunt.findFirst({ where: { id: demande.id, userId } }) : null)
  if (!emprunt) throw new ErreurReglement(demande.type === 'Emprunt' ? 'Emprunt introuvable. Rechargez la page.' : 'Échéance introuvable. Rechargez la page.', 404)
  if (!echeance && emprunt.repriseAu) throw new ErreurReglement('Ce prêt a été repris en cours : son versement date d’avant le suivi dans Gleba.')
  const total = entierCentimes(echeance ? echeance.capitalCentimes : emprunt.capitalCentimes)
  const cle = echeance ? cleEcheanceEmprunt(echeance.id) : cleEmprunt(emprunt.id), date = echeance ? echeance.date : emprunt.dateDeblocage
  // Avant ce jour, le bilan ne connaît pas encore la dette : un mouvement de capital daté plus tôt
  // ferait sortir de l'argent pour un prêt qui n'existe pas, ou en ferait entrer sans rien devoir
  // (fiches du 2027-01-02).
  const debut = emprunt.repriseAu ?? emprunt.dateDeblocage
  const refus = !echeance
    ? `Le prêt « ${emprunt.libelle} » est noté versé le ${jour(debut)} : il ne peut pas être reçu avant. Première date possible : le ${jour(debut)}. Vérifiez la date du mouvement, ou corrigez d’abord « Versé le » dans le prêt.`
    : emprunt.repriseAu
      ? `Le prêt « ${emprunt.libelle} » est repris dans Gleba au ${jour(debut)} : ce qui a été remboursé avant est déjà déduit. Première date possible : le ${jour(debut)}. Vérifiez la date du paiement, ou corrigez d’abord la reprise du prêt.`
      : `Le prêt « ${emprunt.libelle} » est versé le ${jour(debut)} : il ne se rembourse pas avant. Première date possible : le ${jour(debut)}. Vérifiez la date du paiement, ou corrigez d’abord « Versé le » dans le prêt.`
  return {
    type: demande.type, id: demande.id, cle, cles: [cle], sens: echeance ? 'decaissement' : 'encaissement',
    total, brut: total, devise: emprunt.devise,
    libelle: echeance ? `${emprunt.libelle}, capital de l’échéance du ${jour(echeance.date)}` : `${emprunt.libelle}, versement du prêt`,
    tiers: emprunt.preteur, piece: pieceEmprunt(emprunt.id), date, historiquePaye: false, pointage: { date, mode: null }, pasAvant: { jour: jourCivilStocke(debut)!, refus },
  }
}
