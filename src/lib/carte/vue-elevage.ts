/** La carte des parcelles vue par l'éleveur : où la cadrer, dans quel ordre lister, quoi résumer. Module pur. */
import { direCheptel, direTetes, type ElevageDeLaCarte } from "@/lib/elevage/batiments"

interface ParcelleCarte {
  geometry: string
  usage?: string | null
  couches?: string[] | null
  betail?: { totalTetes: number; ruches?: number } | null
}

/** Onglet Carte d'Élevage, ouvert au besoin sur la fiche d'une parcelle. */
export const lienCarteElevage = (parcelleId?: string | null) =>
  `/elevage?tab=carte${parcelleId ? `&parcelle=${encodeURIComponent(parcelleId)}` : ""}`

/** Tous les sommets extérieurs d'une parcelle, en [latitude, longitude] ; aucun si son tracé est illisible. */
export function sommets(geometry: string): Array<[number, number]> {
  try {
    const { type, coordinates } = JSON.parse(geometry)
    const contours: Array<Array<[number, number]>> = type === "MultiPolygon" ? coordinates.map((p: unknown[]) => p[0]) : [coordinates[0]]
    return contours.flat().map(([lng, lat]) => [lat, lng])
  } catch {
    return []
  }
}

export const aDuCheptel = (p: Pick<ParcelleCarte, "betail">) => !!p.betail && p.betail.totalTetes + (p.betail.ruches ?? 0) > 0

const estPature = ({ usage, couches }: ParcelleCarte) =>
  !!couches?.some((c) => c === "PATURAGE" || c === "ELEVAGE") || !!usage?.split(",").some((u) => u.trim() === "prairie")

/** Ce que l'éleveur vient voir : ses bêtes ; à défaut ses pâtures ; à défaut toute la ferme. */
export function parcellesACadrer<P extends ParcelleCarte>(parcelles: readonly P[]): P[] {
  for (const retenue of [aDuCheptel, estPature]) {
    const trouvees = parcelles.filter(retenue)
    if (trouvees.length > 0) return trouvees
  }
  return [...parcelles]
}

/** Les parcelles habitées d'abord ; l'ordre reçu ensuite. */
export const parcellesHabiteesDAbord = <P extends ParcelleCarte>(parcelles: readonly P[]): P[] =>
  [...parcelles].sort((a, b) => Number(aDuCheptel(b)) - Number(aDuCheptel(a)))

/** Lots présents que la carte ne montre pas encore, faute de parcelle. */
export const lotsSansParcelle = (elevage: ElevageDeLaCarte) => elevage.lots.filter((l) => l.parcelleGeoId === null && l.presentes > 0)

/** « 71 têtes sur 2 parcelles » ; `null` quand aucune bête n'est placée. */
export function direPlacement(parcelles: readonly ParcelleCarte[]): string | null {
  const habitees = parcelles.filter(aDuCheptel)
  if (habitees.length === 0) return null
  const somme = (lire: (b: NonNullable<ParcelleCarte["betail"]>) => number) => habitees.reduce((n, p) => n + lire(p.betail!), 0)
  const cheptel = direCheptel({ tetes: somme((b) => b.totalTetes), ruches: somme((b) => b.ruches ?? 0) })
  return `${cheptel} sur ${habitees.length} parcelle${habitees.length > 1 ? "s" : ""}`
}

/** Ce qui manque à la carte : « 3 lots et 16 animaux sans parcelle » ; `null` si rien ne manque. */
export function direSansParcelle(elevage: ElevageDeLaCarte): string | null {
  const lots = lotsSansParcelle(elevage).length, animaux = elevage.animauxSansParcelle
  const parts = [lots > 0 && `${lots} lot${lots > 1 ? "s" : ""}`, animaux > 0 && `${animaux} ${animaux > 1 ? "animaux" : "animal"}${lots > 0 ? " isolé" + (animaux > 1 ? "s" : "") : ""}`].filter(Boolean)
  return parts.length > 0 ? `${parts.join(" et ")} sans parcelle` : null
}

/** Effectif d'une ligne : des ruches ne sont pas des têtes. */
export const direEffectif = (n: number, rucher: boolean) => (rucher ? direCheptel({ tetes: 0, ruches: n }) || "0 ruche" : direTetes(n))
