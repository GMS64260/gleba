import type { Prisma, PrismaClient } from "@prisma/client"
import { jourCivilStocke } from "@/lib/jour-civil"
import { ErreurVerger } from "./erreur"

type ObservationReprise = { id: number; date: Date; tauxReprise: number | null }

/** Le jour prime ; le même jour, le plus grand identifiant fait foi (les anciens relevés portent aussi une heure). */
export function calculerResumeReprise(observations: readonly ObservationReprise[]) {
  let derniere: ObservationReprise | null = null
  let dernierJour = ""
  for (const observation of observations) {
    if (observation.tauxReprise === null) continue
    const jour = jourCivilStocke(observation.date) ?? ""
    if (!derniere || jour > dernierJour || (jour === dernierJour && observation.id > derniere.id)) {
      derniere = observation
      dernierJour = jour
    }
  }
  return {
    tauxReprise: derniere?.tauxReprise ?? null,
    dateDernObservation: derniere?.date ?? null,
  }
}

/**
 * Nombre de plants corrigé : les taux déjà calculés suivent, et un effectif plus
 * petit qu'un comptage enregistré est refusé. Sous le verrou de la transaction.
 */
export async function recalerReprise(tx: Prisma.TransactionClient, userId: string, campagneId: number, plants: number | null) {
  const observations = await tx.observationCampagne.findMany({
    where: { campagneId, userId },
    select: { id: true, date: true, tauxReprise: true, nbVivants: true, nbMorts: true, nbManquants: true },
  })
  const compte = (o: (typeof observations)[number]) => (o.nbVivants ?? 0) + (o.nbMorts ?? 0) + (o.nbManquants ?? 0)
  const plusGrand = Math.max(0, ...observations.map(compte))
  if (plants !== null && plusGrand > plants) {
    throw new ErreurVerger(`Un suivi de reprise compte déjà ${plusGrand} plants : indiquez au moins ce nombre.`, 409, "nombrePlants")
  }
  const recalees = observations.map((o) => {
    const total = plants ?? compte(o)
    return o.nbVivants === null ? o : { ...o, tauxReprise: total > 0 ? Math.round((o.nbVivants / total) * 1000) / 10 : null }
  })
  for (const [i, o] of recalees.entries()) {
    if (o.tauxReprise !== observations[i].tauxReprise) await tx.observationCampagne.update({ where: { id: o.id, userId }, data: { tauxReprise: o.tauxReprise } })
  }
  return calculerResumeReprise(recalees)
}

export async function enregistrerObservationReprise(
  db: PrismaClient,
  data: Prisma.ObservationCampagneUncheckedCreateInput,
) {
  return db.$transaction(async (tx) => {
    // Verrou avant toute création : deux saisies du même propriétaire sont
    // sérialisées. ReadCommitted relit les observations validées après attente.
    const campagnes = await tx.$queryRaw<{ id: number }[]>`
      SELECT id FROM campagnes_plantation
      WHERE id = ${data.campagneId} AND user_id = ${data.userId}
      FOR UPDATE
    `
    if (campagnes.length === 0) throw new ErreurVerger("Campagne non trouvée", 404)

    const observation = await tx.observationCampagne.create({ data })
    const observations = await tx.observationCampagne.findMany({
      where: { campagneId: data.campagneId, userId: data.userId },
      select: { id: true, date: true, tauxReprise: true },
    })
    await tx.campagnePlantation.update({
      where: { id: data.campagneId, userId: data.userId },
      data: calculerResumeReprise(observations),
    })
    return observation
  }, { isolationLevel: "ReadCommitted" })
}
