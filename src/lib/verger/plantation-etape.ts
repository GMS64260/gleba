import type { Prisma } from "@prisma/client"
import { jourCivilStocke } from "@/lib/jour-civil"
import { ErreurVerger } from "./erreur"

interface EtatEtape {
  type: string
  dateRealisation: Date | null
  /** Étape déjà réalisée : la redater sans répéter « fait » la laisse réalisée. */
  fait?: boolean
}

interface EtatCampagne {
  statut: string
  datePlantationReelle: Date | null
}

/** À calculer sur l'étape et la campagne relues sous verrou. */
export function resoudrePlantationEtape(
  etape: EtatEtape,
  campagne: EtatCampagne,
  changement: { type?: string; fait?: boolean; dateRealisation?: Date | null },
  maintenant = new Date(),
): { dateRealisation: Date | null | undefined; campagne: EtatCampagne | null } {
  // Plantation déjà réalisée que l'on redate seule : la campagne et sa dépense
  // suivent, sinon l'étape et la campagne portaient deux dates (revue du 2026-12-31).
  const fait = changement.fait ?? (etape.fait && changement.dateRealisation !== undefined ? true : undefined)
  if ((changement.type ?? etape.type) !== "plantation" || fait === undefined) {
    return { dateRealisation: changement.dateRealisation, campagne: null }
  }

  // Une seule date pour les deux lignes ; un rejeu réutilise la date persistée.
  const dateRealisation = fait
    ? changement.dateRealisation ?? etape.dateRealisation ?? maintenant
    : null
  let suivante: EtatCampagne | null = null
  if (fait) {
    suivante = {
      datePlantationReelle: dateRealisation,
      statut: ["planifiee", "prep_sol"].includes(campagne.statut) ? "plantation" : campagne.statut,
    }
  } else if (etape.dateRealisation && campagne.datePlantationReelle
    && etape.dateRealisation.getTime() === campagne.datePlantationReelle.getTime()) {
    // Convention existante : seules des dates identiques rattachent la date
    // de campagne à cette étape. Une autre date saisie reste indépendante.
    suivante = {
      datePlantationReelle: null,
      statut: ["terminee", "echec"].includes(campagne.statut) ? campagne.statut : "planifiee",
    }
  }
  if (suivante?.statut === campagne.statut
    && suivante.datePlantationReelle?.getTime() === campagne.datePlantationReelle?.getTime()) {
    suivante = null
  }
  return { dateRealisation, campagne: suivante }
}

/**
 * FB-BA8KU8 : l'étape de plantation donne la date réelle, qui ouvre le suivi
 * de reprise. La dernière d'une campagne ne se retire pas. Reconnue par son
 * type, jamais par son libellé. À appeler campagne verrouillée.
 */
export async function exigerAutreEtapePlantation(
  tx: Pick<Prisma.TransactionClient, "etapeCampagne">,
  etape: { id: number; type: string; campagneId: number; userId: string },
) {
  if (etape.type !== "plantation") return
  const autres = await tx.etapeCampagne.count({
    where: { campagneId: etape.campagneId, userId: etape.userId, type: "plantation", id: { not: etape.id } },
  })
  if (autres === 0) {
    throw new ErreurVerger(
      "L'étape de plantation est nécessaire au suivi de reprise : elle ne peut pas être retirée. Cochez-la une fois la plantation réalisée.",
      409,
    )
  }
}

/** Refuse une date réelle illisible ou à venir (un jour de marge pour les fuseaux). */
export function controlerDatePlantation(date: Date | null | undefined, maintenant = new Date(), champ?: string) {
  if (!date) return
  const jour = jourCivilStocke(date)
  if (!jour || date.getUTCFullYear() < 1000) {
    throw new ErreurVerger("La date réelle de plantation est illisible : choisissez un jour du calendrier.", 400, champ)
  }
  if (date.getTime() > maintenant.getTime() + 86_400_000) {
    throw new ErreurVerger("La date réelle de plantation ne peut pas être dans le futur : indiquez le jour où les plants ont été mis en terre.", 400, champ)
  }
}
