import { filtreCiblesVivantes, filtreObservationsActuelles } from "@/lib/verger/arbres-vivants"
import { cibleDe, SELECT_LOT_CIBLE } from "@/lib/verger/cible"
import { controlesVerger } from "@/lib/verger/greffes.server"
/**
 * Tâches du verger sur une période — source unique de vérité de l'écran
 * Verger (dashboard) et de GET /api/arbres/taches.
 *
 * Extrait de la route (lot assistant 2026-08-11) pour être partagé avec
 * l'outil assistant `get_taches_verger`. Rappels d'invariants :
 * - une fenêtre saisonnière refermée n'est PAS un retard (cf.
 *   src/lib/operation-arbre-statut.ts) : le retard n'existe que si la
 *   fenêtre est encore ouverte (dateLimite null ou >= début de période) ;
 * - une opération abandonnée est masquée, jamais requalifiée en retard.
 */

import prisma from '@/lib/prisma'

export async function getTachesVerger(
  userId: string,
  { start, end }: { start: Date; end: Date },
) {
  // Opérations planifiées dans la période
  const operations = await prisma.operationArbre.findMany({
    where: {
      userId,
      // Les réalisations restent visibles dans la période historique. Les
      // abandons d'un arbre mort se consultent dans l'historique Opérations,
      // sans redevenir des tâches prévues si leur échéance est encore future.
      // Soldée, elle ne sera pas faite cette saison : ce n'est plus une tâche.
      // Ni une proposition du référentiel que personne n'a encore décidée.
      OR: [{ fait: true }, { AND: [filtreCiblesVivantes(userId)], abandonneeLe: null, aConfirmer: false }],
      datePrevue: { gte: start, lte: end },
    },
    include: {
      arbre: {
        select: { id: true, nom: true, type: true, espece: true, couleur: true },
      },
      lotArbres: { select: SELECT_LOT_CIBLE },
    },
    orderBy: { datePrevue: "asc" },
  })

  // Opérations réellement en attente avant la période : fenêtre saisonnière
  // encore ouverte, ou échéance ferme dépassée. Une fenêtre refermée n'est pas
  // du retard, c'est un rendez-vous manqué pour la saison (cf.
  // `src/lib/operation-arbre-statut.ts`).
  const operationsRetard = await prisma.operationArbre.findMany({
    where: {
      userId,
      AND: [filtreCiblesVivantes(userId)],
      fait: false,
      abandonneeLe: null,
      aConfirmer: false,
      datePrevue: { lt: start },
      OR: [{ dateLimite: null }, { dateLimite: { gte: start } }],
    },
    include: {
      arbre: {
        select: { id: true, nom: true, type: true, espece: true },
      },
      lotArbres: { select: SELECT_LOT_CIBLE },
    },
    orderBy: { datePrevue: "asc" },
    take: 10,
  })

  // Observations santé non résolues (gravité >= moyenne)
  const alertesSante = await prisma.observationSante.findMany({
    where: {
      userId,
      resolu: false,
      gravite: { in: ["moyenne", "grave", "critique"] },
      AND: [filtreObservationsActuelles],
    },
    include: {
      arbre: {
        select: { id: true, nom: true, type: true },
      },
      lotArbres: { select: SELECT_LOT_CIBLE },
    },
    orderBy: { date: "desc" },
    take: 10,
  })

  // Greffes et lots en pépinière à contrôler, retards compris.
  const controles = await controlesVerger(userId, end)

  // Stats de la période
  const tailles = operations.filter((o) => o.type === "taille")
  const traitements = operations.filter((o) => o.type === "traitement")
  const greffes = operations.filter((o) => o.type === "greffe")
  const fertilisations = operations.filter((o) => o.type === "fertilisation")

  return {
    operations: operations.map((o) => ({
      id: o.id,
      type: o.type,
      arbreId: o.arbreId,
      lotArbresId: o.lotArbresId,
      arbreNom: cibleDe(o).libelle,
      arbreType: cibleDe(o).type,
      arbreCouleur: o.arbre?.couleur ?? null,
      datePrevue: o.datePrevue,
      fait: o.fait,
      description: o.description,
      cout: o.cout,
    })),
    operationsRetard: operationsRetard.map((o) => ({
      id: o.id,
      type: o.type,
      arbreId: o.arbreId,
      lotArbresId: o.lotArbresId,
      arbreNom: cibleDe(o).libelle,
      datePrevue: o.datePrevue,
      description: o.description,
    })),
    controles,
    alertesSante: alertesSante.map((o) => ({
      id: o.id,
      arbreId: o.arbreId,
      lotArbresId: o.lotArbresId,
      arbreNom: cibleDe(o).libelle,
      type: o.type,
      diagnostic: o.diagnostic,
      gravite: o.gravite,
      date: o.date,
    })),
    stats: {
      taillesPrevues: tailles.length,
      taillesFaites: tailles.filter((t) => t.fait).length,
      traitementsPrevus: traitements.length,
      traitementsFaits: traitements.filter((t) => t.fait).length,
      greffesPrevues: greffes.length,
      greffesFaites: greffes.filter((g) => g.fait).length,
      fertilisationsPrevues: fertilisations.length,
      fertilisationsFaites: fertilisations.filter((f) => f.fait).length,
      operationsRetard: operationsRetard.length,
      alertesSante: alertesSante.length,
    },
  }
}
