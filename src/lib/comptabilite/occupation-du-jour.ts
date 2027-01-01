/**
 * À quelles cultures d'une planche revient un travail fait sur la planche, sans
 * culture nommée ? À celles en place ce jour-là. Planche nue : à la suivante, que
 * le travail prépare ; s'il n'y en a pas, à la dernière partie, qu'il nettoie. Le
 * partager sur l'année chargeait une culture finie en juin d'un travail de juillet.
 */
import { debutOccupation, estVivaceEnPlace, finDeCycle, type CycleCulture } from '@/lib/cultures/fenetre-recolte'
import { persiste } from '@/lib/fertilisation/sejours'

const jourDe = (d: Date) => Math.floor(d.getTime() / 86_400_000)

type Occupant = CycleCulture & { id: number }
const cyclesDe = (occupants: readonly Occupant[]) => occupants.flatMap((c) => {
  const debut = debutOccupation(c), fin = estVivaceEnPlace(c) ? null : finDeCycle(c)
  return debut ? [{ id: c.id, debut: jourDe(debut), fin: fin ? Math.max(jourDe(fin), jourDe(debut)) : null }] : []
})
const ids = (liste: ReadonlyArray<{ id: number }>) => liste.map((c) => c.id)
const enPlaceLe = (cycles: ReturnType<typeof cyclesDe>, jour: number) => cycles.filter((c) => c.debut <= jour && (c.fin === null || jour <= c.fin))

/**
 * Cultures concernées, plantes restées comprises (`plantes-restees.ts`) : là où il y en a, la planche n'est pas
 * nue, et le travail ne prépare pas la suivante. Elles seules disent quelles vivaces sont là : une ancienne fiche
 * laissée ouverte est la même plante.
 */
export function culturesDuTravail(occupants: readonly Occupant[], restees: readonly number[], date: Date): number[] {
  if (!restees.length) {
    const nue = occupants.filter((c) => !persiste(c) || jourDe(debutOccupation(c) ?? date) > jourDe(date))
    const visees = culturesDuJour(nue, date)
    return visees.length ? visees : culturesDuJour(occupants, date)
  }
  return [...new Set([...restees, ...ids(enPlaceLe(cyclesDe(occupants.filter((c) => !persiste(c))), jourDe(date)))])]
}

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

/**
 * Annuelles en place ce jour-là, dont on connaît la fin : l'ail planté en octobre, désherbé en mars. Sans date de
 * récolte, on ne sait pas ; close avant ce jour, ou « non significative », elle n'y est plus.
 */
export const annuellesEnPlace = (occupants: readonly (Occupant & { termineeLe?: Date | null })[], date: Date): number[] =>
  ids(enPlaceLe(cyclesDe(occupants.filter((c) => !persiste(c) && finDeCycle(c) !== null && c.terminee !== 'NS'
    && !(c.terminee === 'x' && c.termineeLe && jourDe(c.termineeLe) < jourDe(date)))), jourDe(date)))
