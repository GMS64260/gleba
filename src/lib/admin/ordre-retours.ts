import type { BugStatus } from "@prisma/client"

/**
 * Liste des retours de `/admin/bugs` : la base choisit les PLUS RÉCENTS (le tri
 * SQL qui précède la limite), puis l'écran les range par statut, ouverts en
 * tête. Trier par statut avant de couper faisait passer d'anciens retours
 * ouverts devant les retours résolus récents, absents de « les 500 plus
 * récents » (D313).
 */
export const TRI_RETOURS_RECENTS = [{ createdAt: "desc" as const }, { id: "desc" as const }]

const RANG_STATUT: Record<BugStatus, number> = {
  OPEN: 0,
  IN_PROGRESS: 1,
  RESOLVED: 2,
  EVOLUTION_PRODUIT: 3,
  HORS_PERIMETRE: 4,
}

export function rangerRetoursParStatut<T extends { status: BugStatus; createdAt: Date }>(retours: T[]): T[] {
  return [...retours].sort(
    (a, b) => RANG_STATUT[a.status] - RANG_STATUT[b.status] || b.createdAt.getTime() - a.createdAt.getTime(),
  )
}
