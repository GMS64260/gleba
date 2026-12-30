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

/** Lots à proposer pour une parcelle : ceux qui n'en ont pas, puis ceux qui sont ailleurs. Sans parcelle choisie, les premiers seulement. */
export const lotsAPlacer = (elevage: ElevageDeLaCarte, ici: string | null) =>
  [...lotsSansParcelle(elevage), ...(ici ? elevage.lots.filter((l) => l.parcelleGeoId !== null && l.parcelleGeoId !== ici && l.presentes > 0) : [])]

/** « 71 têtes sur 2 parcelles » ; `null` quand aucune bête n'est placée. */
export function direPlacement(parcelles: readonly ParcelleCarte[]): string | null {
  const habitees = parcelles.filter(aDuCheptel)
  if (habitees.length === 0) return null
  const somme = (lire: (b: NonNullable<ParcelleCarte["betail"]>) => number) => habitees.reduce((n, p) => n + lire(p.betail!), 0)
  const cheptel = direCheptel({ tetes: somme((b) => b.totalTetes), ruches: somme((b) => b.ruches ?? 0) })
  return `${cheptel} sur ${habitees.length} parcelle${habitees.length > 1 ? "s" : ""}`
}

const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`

/** « 3 lots et 16 animaux isolés », « 1 animal » ; vide quand il n'y a rien. */
export const direLotsEtAnimaux = (lots: number, animaux: number) => [
  lots > 0 && pluriel(lots, "lot", "lots"),
  animaux > 0 && (lots > 0 ? pluriel(animaux, "animal isolé", "animaux isolés") : pluriel(animaux, "animal", "animaux")),
].filter(Boolean).join(" et ")

/** Ce qui manque à la carte : « 3 lots et 16 animaux isolés » ; vide si rien ne manque. */
export const direNonPlaces = (elevage: ElevageDeLaCarte) => direLotsEtAnimaux(lotsSansParcelle(elevage).length, elevage.animauxSansParcelle.length)

/** Effectif d'une ligne : des ruches ne sont pas des têtes. */
export const direEffectif = (n: number, rucher: boolean) => (rucher ? direCheptel({ tetes: 0, ruches: n }) || "0 ruche" : direTetes(n))
