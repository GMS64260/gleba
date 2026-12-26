/**
 * FB-06KCK4 — une tâche de tournée ne garde que l'identifiant de l'animal ou du
 * lot visé. La même tâche créée pour deux animaux donnait deux lignes identiques,
 * dans la tournée, le calendrier et l'accueil : impossible de savoir laquelle
 * valider. Toute lecture des tâches passe par ici.
 */
import prisma from '@/lib/prisma'
import { nomAnimal, nomLot } from './cible'

export async function nommerCibles<T extends { animalId: number | null; lotId: number | null }>(
  userId: string,
  taches: T[],
): Promise<Array<T & { cible: string | null }>> {
  const animalIds = [...new Set(taches.flatMap((t) => t.animalId ?? []))]
  const lotIds = [...new Set(taches.flatMap((t) => t.lotId ?? []))]
  const [animaux, lots] = await Promise.all([
    animalIds.length ? prisma.animal.findMany({ where: { userId, id: { in: animalIds } }, select: { id: true, nom: true, identifiant: true } }) : [],
    lotIds.length ? prisma.lotAnimaux.findMany({ where: { userId, id: { in: lotIds } }, select: { id: true, nom: true } }) : [],
  ])
  const parAnimal = new Map(animaux.map((a) => [a.id, nomAnimal(a)]))
  const parLot = new Map(lots.map((l) => [l.id, nomLot(l)]))
  return taches.map((t) => ({
    ...t,
    cible: (t.animalId ? parAnimal.get(t.animalId) : t.lotId ? parLot.get(t.lotId) : null) ?? null,
  }))
}
