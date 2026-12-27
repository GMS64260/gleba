/**
 * Quelle saillie une mise bas vient-elle clore ? Celle de la mère, encore
 * ouverte, dont le terme tombe près du jour noté : proposée d'office par le
 * formulaire et par la connexion d'une application. Sans ce lien, la femelle
 * resterait gestante et sa mise bas réclamée.
 */
const ECART_MAX_MS = 15 * 86_400_000

export const STATUTS_SAILLIE_OUVERTE = ["En attente", "Gestante"] as const

type AvecTerme = { dateMiseBasAttendue: Date | string }

/** Le terme le plus proche du jour noté d'abord. */
export function sailliesParTerme<S extends AvecTerme>(saillies: readonly S[], jour: Date): S[] {
  const ecart = (s: S) => Math.abs(new Date(s.dateMiseBasAttendue).getTime() - jour.getTime())
  return [...saillies].sort((a, b) => ecart(a) - ecart(b))
}

/** La saillie à clore sans rien demander ; `null` quand aucun terme n'est assez proche. */
export function saillieDeLaMiseBas<S extends AvecTerme>(saillies: readonly S[], jour: Date): S | null {
  const [proche] = sailliesParTerme(saillies, jour)
  return proche && Math.abs(new Date(proche.dateMiseBasAttendue).getTime() - jour.getTime()) <= ECART_MAX_MS ? proche : null
}
