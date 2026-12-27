/**
 * Conseil d'arrosage du plan du jardin, tel que `GET /api/cultures/irriguer` le
 * rend, le 14 juillet 2027. La tournée sort du module des Tâches : simuler
 * `@/lib/irrigation-conseil`, réservé au serveur, dans le test qui l'emploie.
 */
import { tourneeDuJour, type CultureConseil } from "@/lib/irrigation/a-arroser"
import type { ConseilPlan, CultureConseilPlan, PlancheDuPlan } from "@/lib/jardin/arrosage-plan"

export const JOUR = "2027-07-14"
type Reserve = NonNullable<CultureConseilPlan["reserve"]>

/** Réserve facile de 20 mm sur 50 : urgente à partir de 35 mm consommés. */
export function reserve(depletionMm: number, champs: Partial<Reserve> = {}): Reserve {
  const doseMm = depletionMm >= 15 ? Math.min(depletionMm, 20) : 0
  return {
    depletionMm, reserveFacileMm: 20, reserveUtileMm: 50, doseMm, litresParM2: doseMm / 0.8,
    passages: doseMm ? 2 : 0, joursAvantSeuil: depletionMm >= 20 ? 0 : 4, ...champs,
  }
}

function urgence({ depletionMm: d }: Reserve): string {
  return d >= 35 ? "critique" : d >= 20 ? "haute" : d >= 15 ? "moyenne" : d >= 8 ? "faible" : "aucune"
}

let suivant = 1
/** Tomate plantée sur une planche de 0,8 × 10 m. `r` nul : besoin non calculé. */
export function culture(planche: string | null, r: Reserve | null, champs: Partial<CultureConseilPlan> = {}): CultureConseilPlan {
  return {
    id: suivant++,
    aIrriguer: true,
    urgence: r ? urgence(r) : "moyenne",
    raisonUrgence: r ? `Réserve consommée : ${r.depletionMm} mm.` : "Jamais arrosé.",
    joursSansEau: 9,
    sansMeteo: null,
    sousAbri: false,
    dateSemis: null, datePlantation: "2027-05-10T00:00:00.000Z", semisFait: false, plantationFaite: true,
    espece: { nom: "Tomate" },
    planche: planche === null ? null : {
      id: planche, nom: planche.toUpperCase(), type: "Plein champ",
      surface: null, largeur: 0.8, longueur: 10, parcelleGeo: { centroidLat: 44.1, centroidLng: 0.2 },
    },
    meteo: r && { pluie48h: 0, pluie7j: 1.2, pluiePrevue48h: 0, pluiePrevue5j: 3, joursAvantPluie: null },
    reserve: r,
    ...champs,
  }
}

export function conseil(data: CultureConseilPlan[]): ConseilPlan {
  const cultures = data.map(c => ({ ...c, planche: c.planche && { ...c.planche, ilot: null } })) as CultureConseil[]
  return { data, tournee: tourneeDuJour(cultures, 2027, new Date(2027, 6, 14)) }
}

/** Planche du plan avec les cultures données, celles du conseil le plus souvent. */
export function plan(id: string, cultures: { id: number; espece: { nom: string | null } | null }[] = []): PlancheDuPlan {
  return { id, nom: id.toUpperCase(), cultures: cultures.map(c => ({ id: c.id, espece: { nom: c.espece?.nom ?? null } })) }
}
