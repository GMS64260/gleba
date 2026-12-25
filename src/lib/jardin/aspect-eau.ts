/**
 * Ce que l'œil voit d'un sol et d'un feuillage selon la réserve en eau : trois
 * indices de 0 à 1 pour la vue 3D, sans three.js. Rien de décidé ici : la
 * réserve vient du bilan hydrique du conseil d'irrigation.
 */

/** Réserve du sol du bilan hydrique (mm). */
export interface ReserveSol {
  /** Eau déjà consommée. */
  depletionMm: number
  /** Eau que la plante prend sans peine : au-delà, elle souffre. */
  reserveFacileMm: number
  /** Toute l'eau à portée des racines. */
  reserveUtileMm: number
}

export interface AspectEau {
  /** 0 : terre fraîche ; 0,6 : réserve facile épuisée, premières fissures ; 1 : plus d'eau pour les racines. */
  secheresse: number
  /** 0 : port normal ; 1 : feuillage effondré. Nul tant que la réserve facile suffit. */
  fletrissement: number
  /** 1 : surface trempée du jour ; 0 : surface ressuyée. */
  humidite: number
}

const borner = (v: number) => Math.min(1, Math.max(0, v))

/** Surface encore mouillée après un arrosage, du jour même à l'avant-veille. */
const HUMIDITE_APRES_ARROSAGE = [1, 0.6, 0.25]
/** Pluie de 48 h (mm) qui assombrit la terre autant qu'un arrosage de la veille. */
const PLUIE_TREMPANTE_MM = 10

export function aspectEau(
  { depletionMm, reserveFacileMm, reserveUtileMm }: ReserveSol,
  joursDepuisArrosage: number | null,
  pluie48hMm: number,
): AspectEau {
  // Réserve nulle (sol non décrit) : aucun repère, terre fraîche.
  if (!(reserveUtileMm > 0) || !(reserveFacileMm > 0)) return { secheresse: 0, fletrissement: 0, humidite: 0 }
  const reste = Math.max(1e-6, reserveUtileMm - reserveFacileMm)
  // Mêmes paliers que l'urgence du conseil : 40 %, 75 % et 100 % de la réserve
  // facile, puis la moitié du reste (urgence critique).
  const paliers: [number, number][] = [
    [0, 0],
    [0.4 * reserveFacileMm, 0.2],
    [0.75 * reserveFacileMm, 0.42],
    [reserveFacileMm, 0.6],
    [reserveFacileMm + 0.5 * reste, 0.85],
    [reserveFacileMm + reste, 1],
  ]
  let secheresse = 1
  for (let i = 1; i < paliers.length; i++) {
    const [avant, sAvant] = paliers[i - 1]
    const [apres, sApres] = paliers[i]
    if (depletionMm < apres) {
      secheresse = sAvant + (sApres - sAvant) * borner((depletionMm - avant) / (apres - avant))
      break
    }
  }
  const arrosee = joursDepuisArrosage === null ? 0 : HUMIDITE_APRES_ARROSAGE[joursDepuisArrosage] ?? 0
  const pluie = HUMIDITE_APRES_ARROSAGE[1] * borner(pluie48hMm / PLUIE_TREMPANTE_MM)
  return {
    secheresse,
    fletrissement: borner((depletionMm - reserveFacileMm) / reste),
    // Un petit arrosage mouille la surface sans effacer un sol sec dessous.
    humidite: Math.max(arrosee, pluie) * (1 - 0.6 * secheresse),
  }
}
