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

/**
 * Plantes qui restent d'une année sur l'autre et tiennent la planche ce jour-là : espèce vivace, ou fiche marquée
 * « vivace (continue) », jusqu'à sa clôture. Une vivace a souvent une fiche par campagne, l'ancienne laissée
 * ouverte : c'est la même plante, et la plus récente des fiches présentes la porte seule. Une annuelle n'en est
 * jamais : sans date de récolte, une salade d'il y a deux ans paraissait encore là et prenait sa part.
 */
export function plantesRestees(occupants: readonly (Occupant & { annee?: number | null; especeId?: string; termineeLe?: Date | null })[], date: Date): number[] {
  const jour = jourDe(date)
  const presentes = occupants.flatMap((c) => {
    const debut = debutOccupation(c)
    if (!(c.espece?.vivace === true || c.terminee === 'v') || !debut || jourDe(debut) > jour) return []
    const partie = c.terminee === 'NS' || (c.terminee === 'x' && !(c.termineeLe && jourDe(c.termineeLe) >= jour))
    return partie ? [] : [{ id: c.id, espece: c.especeId ?? String(c.id), campagne: c.annee ?? debut.getFullYear() }]
  })
  const derniere = new Map<string, number>()
  for (const c of presentes) derniere.set(c.espece, Math.max(derniere.get(c.espece) ?? -Infinity, c.campagne))
  return ids(presentes.filter((c) => c.campagne === derniere.get(c.espece)))
}

/**
 * Cultures concernées, plantes restées comprises : là où il y en a, la planche n'est pas nue, et le travail ne
 * prépare pas la suivante.
 */
export function culturesDuTravail(occupants: Parameters<typeof plantesRestees>[0], date: Date): number[] {
  const restees = plantesRestees(occupants, date)
  return restees.length ? [...new Set([...restees, ...ids(enPlaceLe(cyclesDe(occupants), jourDe(date)))])] : culturesDuJour(occupants, date)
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
