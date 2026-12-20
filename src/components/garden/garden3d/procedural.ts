import type { Culture3D } from "./types"

/** Pseudo-aléatoire déterministe 0..1 dérivé d'une graine entière (stable). */
export function rnd(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

/** Mélange une couleur hex vers le blanc (amt > 0) ou le noir (amt < 0). */
export function shade(hex: string, amt: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = parseInt(m[1], 16)
  const target = amt > 0 ? 255 : 0
  const mix = (c: number) => Math.max(0, Math.min(255, Math.round(c + (target - c) * Math.abs(amt))))
  const r = mix((n >> 16) & 255)
  const g = mix((n >> 8) & 255)
  const b = mix(n & 255)
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`
}

export interface PlantInstance {
  /** Position locale dans le repère de la planche (x droite, z bas), mètres. */
  x: number
  z: number
  /** Rayon du feuillage en mètres à la date affichée. */
  r: number
  /** Rotation aléatoire autour de l'axe vertical (rad). */
  rotY: number
}

/**
 * Répartit des plants sur une planche (repère local centré : x ∈ [-L/2, L/2]).
 * Grille alignée sur l'espacement, plafonnée pour la performance, jitter léger.
 */
export function placerPlants(
  largeur: number,
  longueur: number,
  footprint: number,
  croissance: number,
  seed: number,
  maxTotal = 160,
  rangs?: Pick<Culture3D, "nbRangs" | "espacement" | "itp">
): PlantInstance[] {
  const L = Math.max(0.01, largeur)
  const P = Math.max(0.01, longueur)
  const budget = Math.max(1, Math.floor(maxTotal))
  const pas = (cm?: number | null) => cm && cm > 0 ? cm / 100 : Math.max(0.1, footprint)
  const ecartRangs = pas(rangs?.itp?.espacementRangs)
  const ecartPieds = pas(rangs?.espacement || rangs?.itp?.espacement)
  // Préserver en priorité le nombre de rangs, même sur les planches longues.
  const cols = Math.min(budget, Math.max(1, Math.floor(rangs?.nbRangs || L / ecartRangs)))
  const piedsParRang = Math.max(1, Math.floor(P / ecartPieds))
  const rows = Math.min(piedsParRang, Math.floor(budget / cols))
  const stepX = rangs?.itp?.espacementRangs ? Math.min(L / cols, ecartRangs) : L / cols
  const stepZ = rows < piedsParRang ? P / rows : Math.min(P, ecartPieds)
  const diametre = Math.min(footprint, L, P) * (0.12 + 0.88 * croissance)
  const out: PlantInstance[] = []
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const s = seed + i * 997 + j * 7
      out.push({
        x: stepX * (i - (cols - 1) / 2 + (rnd(s) - 0.5) * 0.12),
        z: stepZ * (j - (rows - 1) / 2 + (rnd(s + 1) - 0.5) * 0.16),
        r: diametre * (0.43 + rnd(s + 3) * 0.07),
        rotY: rnd(s + 2) * Math.PI * 2,
      })
    }
  }
  return out
}

/**
 * Couleurs par défaut des objets, palette 3D du catalogue partagé.
 *
 * La 3D garde des teintes propres (plus sourdes que la 2D, l'éclairage de la
 * scène les éclaircit), mais les deux jeux vivent désormais côte à côte dans
 * @/lib/jardin/objets-plan : un type ajouté ne peut plus manquer d'un côté.
 */
export { OBJET_COLORS_3D as OBJET_COLORS } from "@/lib/jardin/objets-plan"
