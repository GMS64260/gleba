/**
 * À quelles cultures d'une planche revient un travail fait sur la planche, sans
 * culture nommée ? À celles en place ce jour-là. Planche nue : à la suivante, que
 * le travail prépare ; s'il n'y en a pas, à la dernière partie, qu'il nettoie. Le
 * partager sur l'année chargeait une culture finie en juin d'un travail de juillet.
 */
import { debutOccupation, estVivaceEnPlace, finDeCycle, type CycleCulture } from '@/lib/cultures/fenetre-recolte'

const jourDe = (d: Date) => Math.floor(d.getTime() / 86_400_000)

type Occupant = CycleCulture & { id: number }
const cyclesDe = (occupants: readonly Occupant[]) => occupants.flatMap((c) => {
  const debut = debutOccupation(c), fin = estVivaceEnPlace(c) ? null : finDeCycle(c)
  return debut ? [{ id: c.id, debut: jourDe(debut), fin: fin ? Math.max(jourDe(fin), jourDe(debut)) : null }] : []
})
const ids = (liste: ReadonlyArray<{ id: number }>) => liste.map((c) => c.id)
const enPlaceLe = (cycles: ReturnType<typeof cyclesDe>, jour: number) => cycles.filter((c) => c.debut <= jour && (c.fin === null || jour <= c.fin))

/** Identifiants des seules cultures en place ce jour-là : ni la suivante, ni la dernière partie. */
export const culturesEnPlace = (occupants: readonly Occupant[], date: Date): number[] => ids(enPlaceLe(cyclesDe(occupants), jourDe(date)))

/** Identifiants des cultures concernées ; vide quand aucune n'a de date de mise en place. */
export function culturesDuJour(occupants: readonly Occupant[], date: Date): number[] {
  const jour = jourDe(date), cycles = cyclesDe(occupants)
  const enPlace = enPlaceLe(cycles, jour)
  if (enPlace.length > 0) return ids(enPlace)
  const suivantes = cycles.filter((c) => c.debut > jour), premiere = Math.min(...suivantes.map((c) => c.debut))
  if (suivantes.length > 0) return ids(suivantes.filter((c) => c.debut === premiere))
  const derniere = Math.max(...cycles.map((c) => c.fin ?? 0))
  return ids(cycles.filter((c) => c.fin === derniere))
}
