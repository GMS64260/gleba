// ---- Rendu « organique » : helpers déterministes (stables entre renders) ----

/** Pseudo-aléatoire déterministe 0..1 dérivé d'une graine entière. */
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

/** Id d'élément SVG sûr dérivé d'une couleur (#22c55e → 22c55e). */
export const colorId = (hex: string) => hex.replace(/[^0-9a-zA-Z]/g, "")

/**
 * Contour de couronne organique : cercle de rayon r déformé par un bruit
 * déterministe (seed) puis lissé en courbes de Bézier (Catmull-Rom).
 */
export function blobPath(r: number, seed: number): string {
  const n = 9
  const pts: { x: number; y: number }[] = []
  for (let i = 0; i < n; i++) {
    const angle = (i / n) * Math.PI * 2
    const rr = r * (0.88 + 0.22 * rnd(seed * 13 + i))
    pts.push({ x: Math.cos(angle) * rr, y: Math.sin(angle) * rr })
  }
  let d = `M ${pts[0].x.toFixed(3)} ${pts[0].y.toFixed(3)}`
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n]
    const p1 = pts[i]
    const p2 = pts[(i + 1) % n]
    const p3 = pts[(i + 2) % n]
    const c1x = p1.x + (p2.x - p0.x) / 6
    const c1y = p1.y + (p2.y - p0.y) / 6
    const c2x = p2.x - (p3.x - p1.x) / 6
    const c2y = p2.y - (p3.y - p1.y) / 6
    d += ` C ${c1x.toFixed(3)} ${c1y.toFixed(3)}, ${c2x.toFixed(3)} ${c2y.toFixed(3)}, ${p2.x.toFixed(3)} ${p2.y.toFixed(3)}`
  }
  return d + " Z"
}
