import { Atelier, compter, type Point } from "./atelier"
import type { Teinte } from "./matieres"
import { LIBRE, type Raccord } from "./raccords"

/** Points du pourtour d'un rectangle et direction du dehors, angles arrondis. */
function pourtour(X: number, Z: number, pas: number) {
  // `bout` : 1 autour du bord z positif, -1 autour du bord z négatif, 0 le long des grands côtés.
  const r: { b: [number, number]; d: [number, number]; bout: number }[] = []
  const coins = [[X, -Z, 1, 0], [X, Z, 0, 1], [-X, Z, -1, 0], [-X, -Z, 0, -1]] as const
  coins.forEach(([x, z, dx, dz], i) => {
    const [x2, z2, ex, ez] = coins[(i + 1) % 4], n = compter(Math.hypot(x2 - x, z2 - z), pas, 1, 90)
    for (let k = 0; k <= n; k++) r.push({ b: [x + (x2 - x) * k / n, z + (z2 - z) * k / n], d: [dx, dz], bout: dz })
    r.push({ b: [x2, z2], d: [(dx + ex) * 0.72, (dz + ez) * 0.72], bout: dz + ez })
  })
  return r
}

/** Terre nue et gravats qui fondent dans l'herbe : l'ouvrage n'est plus posé sur le pré comme un jouet. */
export function terreBattue(a: Atelier, X: number, Z: number, large = 0.45, force = 0.9, { debut, fin }: Raccord = LIBRE) {
  const rayons = pourtour(X, Z, 0.45).map(({ b, d, bout }) => ({ b, d, bout, r: large * a.alea(0.55, 1.25), f: a.alea(0.75, 1) }))
  const ton: Teinte = [0.62, 0.58, 0.55]
  for (let i = 0; i < rayons.length; i++) {
    const p = rayons[i], q = rayons[(i + 1) % rayons.length]
    if (fin !== "libre" && Math.max(p.bout, q.bout) > 0 || debut !== "libre" && Math.min(p.bout, q.bout) < 0) continue
    const en = ({ b, d, r }: typeof p, k: number): Point => [b[0] + d[0] * r * k, 0.02, b[1] + d[1] * r * k]
    for (const [k0, k1, f0, f1] of [[0, 0.4, 1, 0.62], [0.4, 1, 0.62, 0]]) {
      const points = [en(p, k0), en(q, k0), en(q, k1), en(p, k1)]
      a.face("sol", points, points.map(([x, , z]) => [x, z] as const), ton, [0, 1, 0], [f0 * p.f, f0 * q.f, f1 * q.f, f1 * p.f].map(v => v * force))
    }
  }
}

/** Terre usée par le passage devant une porte de largeur `l`, dans le repère du mur : z vers le dehors. */
export function passage(a: Atelier, l: number, long: number) {
  const xs = [-0.5 * l - 0.45, -0.5 * l, -0.17 * l, 0.17 * l, 0.5 * l, 0.5 * l + 0.45], fondu = [0, 0.8, 1, 1, 0.8, 0], ks = [0, 0.35, 0.7, 1], force = [1, 0.8, 0.42, 0]
  const grille = xs.map((x, i) => ks.map((k, j) => ({ p: [x + a.alea(-0.06, 0.06) * Math.min(1, l), 0.02, k * long * a.alea(0.88, 1.15)] as Point, f: fondu[i] * force[j] * a.alea(0.7, 1) })))
  for (let i = 1; i < xs.length; i++) for (let j = 1; j < ks.length; j++) {
    const q = [grille[i - 1][j - 1], grille[i - 1][j], grille[i][j], grille[i][j - 1]]
    a.face("sol", q.map(c => c.p), q.map(({ p }) => [p[0], p[2]] as const), [1, 0.94, 0.88], [0, 1, 0], q.map(c => c.f))
  }
}

/** Sol piétiné à l'intérieur d'un abri : terre nue, reste d'herbe par endroits. */
export function solAbri(a: Atelier, X: number, Z: number, force: number) {
  const nx = compter(2 * X, 0.7, 1, 24), nz = compter(2 * Z, 0.7, 1, 60)
  const grille = Array.from({ length: nx + 1 }, () => Array.from({ length: nz + 1 }, () => [a.alea(0.62, 1), a.alea(0.86, 1.14)] as const))
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
    const q = [[i, k], [i, k + 1], [i + 1, k + 1], [i + 1, k]], points = q.map(([u, v]) => [-X + 2 * X * u / nx, 0.018, -Z + 2 * Z * v / nz] as Point)
    a.face("sol", points, points.map(([x, , z]) => [x, z] as const), q.map(([u, v]) => { const t = grille[u][v][1]; return [0.86 * t, 0.86 * t, 0.7 * t] as const }), [0, 1, 0], q.map(([u, v]) => Math.min(1, grille[u][v][0] * force)))
  }
}

/** Herbes hautes que la tondeuse laisse au pied des murs et des poteaux. */
export function herbes(a: Atelier, X: number, Z: number, { parMetre = 6, max = 170, hauteur = 1 } = {}) {
  const tour = 4 * (X + Z), n = Math.ceil(Math.min(max, tour * parMetre))
  for (let i = 0; i < n; i++) {
    let s = a.alea() * tour, x: number, z: number
    const e = a.alea() ** 2 * 0.11 - 0.005
    if (s < 4 * Z) { const c = s < 2 * Z ? 1 : -1; x = c * (X + e); z = (s % (2 * Z)) - Z }
    else { s -= 4 * Z; const c = s < 2 * X ? 1 : -1; z = c * (Z + e); x = (s % (2 * X)) - X }
    touffe(a, x, z, a.alea(0.05, 0.15) * hauteur * (a.alea() < 0.12 ? 1.7 : 1))
  }
}

export function touffe(a: Atelier, x: number, z: number, h: number, brins = 11) {
  const sec = a.alea() < 0.2 ? 0.9 : a.alea(0, 0.3), v = a.alea(0.75, 1.15)
  const pointe: Teinte = [(0.15 + 0.2 * sec) * v, (0.24 + 0.06 * sec) * v, (0.035 + 0.06 * sec) * v], base: Teinte = [0.05, 0.085, 0.014]
  for (let k = 0; k < brins; k++) {
    const t = a.alea() * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), r = 0.045 * Math.sqrt(a.alea()), hb = h * a.alea(0.35, 1.1), w = 0.0014 + h * 0.008, couche = a.alea(0.1, 0.7)
    a.face("herbe", [[x + c * r - s * w, -0.004, z + s * r + c * w], [x + c * r + s * w, -0.004, z + s * r - c * w], [x + c * (r + hb * couche), hb, z + s * (r + hb * couche)]],
      [[0, 0], [1, 0], [0.5, 1]], [base, base, pointe], [0, 1, 0])
  }
}

/** Bourrelet de terre qui tient le bas d'un film ou d'un grillage. */
export function bourrelet(a: Atelier, x: number, z0: number, z1: number, dehors: number, large = 0.2, haut = 0.07) {
  const n = compter(z1 - z0, 0.4, 1, 120), coupe = [-0.35, 0.1, 0.5, 1]
  const profils = Array.from({ length: n + 1 }, (_, i) => {
    const h = haut * a.alea(0.55, 1.25), l = large * a.alea(0.75, 1.15), z = z0 + (z1 - z0) * i / n
    return coupe.map((c, k) => [x + dehors * l * c, [h * 0.35, h, h * 0.72, -0.01][k], z] as Point)
  })
  const ton = [0.62, 0.95, 0.9, 0.5].map(v => [v * 0.82, v * 0.74, v * 0.68] as const)
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    const p = [profils[i][k], profils[i][k + 1], profils[i + 1][k + 1], profils[i + 1][k]], t = [ton[k], ton[k + 1], ton[k + 1], ton[k]]
    if (dehors > 0) { p.reverse(); t.reverse() }
    a.face("terre", p, p.map(q => [q[0], q[2]] as const), t)
  }
}

