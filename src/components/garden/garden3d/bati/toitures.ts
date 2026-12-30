import { Atelier, compter, borner, ENTIERE, nuance, repere, type Point } from "./atelier"
import { EST, faitage as FAITAGE, OUEST, versant } from "./coupe"
import { teinter, type Teinte } from "./matieres"

export interface Toiture {
  /** Demi-largeur et demi-longueur au nu des murs ; le faîtage suit z. */
  X: number
  Z: number
  /** Hauteur du dessous de toit au nu des longs murs. */
  H: number
  pente: number
  debord: number
  rive: number
  genre: "tuile" | "bac" | "onde" | "planche"
  teinte: Teinte
  boiserie: Teinte
  gouttiere?: boolean
  /** Triangles accordés aux tuiles. */
  budget?: number
  /** Hauteur où la coupe arrête les murs : le haut d'un rang de leur parement. */
  arase?: number
}

const EPAISSEUR = 0.07
const ZINC = teinter("zinc", "#b3bab9")

// Tuiles de la photo : onze colonnes, six rangs. Joint et bas de tuile mesurés sur la carte de relief.
const COLONNES = 11, RANGS = 6, JOINT = 0.765, BAS = 0.27
const TUILE = [2.3 / COLONNES, 2.3 / RANGS] as const
/** Section d'une tuile, du joint gauche au joint droit : creux puis bourrelet. */
const SECTION = [[0, 0.008], [0.22, 0.001], [0.45, 0.009], [0.68, 0.029], [0.84, 0.044], [0.94, 0.024], [1, 0.008]] as const
const FORMES = { 6: [0, 1, 2, 3, 4, 5, 6], 4: [0, 2, 3, 4, 6], 3: [0, 2, 4, 6], 2: [0, 4, 6] } as const

/** Charpente visible, sous-face, couverture, faîtage et gouttières d'un toit à deux pans. */
export function couvrir(a: Atelier, t: Toiture) {
  const { X, Z, H, pente, debord, rive, genre } = t
  const cos = Math.cos(pente), sin = Math.sin(pente), larg = 2 * (Z + rive), R = (X + debord) / cos
  a.volume = { X, Z, H, tan: Math.tan(pente), debord, toits: [{ x: 0, demi: X }], arase: t.arase ?? 0.35, plein: true }
  if (R < 0.01 || larg < 0.01) return
  const ep = genre === "tuile" ? EPAISSEUR : 0.045
  for (const s of [1, -1]) a.pan(versant(s), () => {
    a.dans(repere([s * (X + debord), H - debord * Math.tan(pente), s * (Z + rive)], [0, 0, -s], [-s * cos, sin, 0]), () => {
      // Voliges vues du dessous : elles ferment aussi le volume pour les ombres.
      a.plan("bois", [[0, 0, 0], [0, R, 0], [larg, R, 0], [larg, 0, 0]], { teinte: nuance(t.boiserie, 0.5) })
      if (genre === "tuile") tuiles(a, larg, R, t)
      else if (genre === "planche") planches(a, larg, R, t)
      else tole(a, larg, R, t)
      chevrons(a, larg, R, debord / cos, rive, t)
      // Planches de rive et d'égout.
      const e = Math.min(0.026, larg * 0.1), bas = genre === "tuile" ? 0.17 : 0.15
      if (genre !== "bac") for (const [x, n] of [[-e / 2, -1], [larg + e / 2, 1]] as const) {
        a.barre("bois", [x, -0.012, ep - bas / 2 + 0.018], [x, R + 0.004, ep - bas / 2 + 0.018], bas, e, { teinte: t.boiserie, vers: [n, 0, 0] })
      }
      a.barre("bois", [0, -0.012, ep / 2 - 0.045], [larg, -0.012, ep / 2 - 0.045], Math.min(0.12, R * 0.4), 0.022, { teinte: [t.boiserie[0] * 0.74, t.boiserie[1] * 0.64, t.boiserie[2] * 0.68], vers: [0, -1, 0] })
    })
  })
  pannes(a, t)
  a.pan(FAITAGE(), () => faitage(a, t, ep))
  if (t.gouttiere) for (const s of [1, -1]) gouttiere(a, t, s)
}

/** Tuile par tuile tant que le budget le permet, par rangs ensuite. Chaque tuile tire sa photo au hasard. */
function tuiles(a: Atelier, larg: number, R: number, { teinte, budget = 11_500 }: Toiture) {
  const naturel = (larg / TUILE[0]) * (R / TUILE[1]), par = budget / 2
  const k = borner(Math.sqrt(naturel * 8 / par), 1, 1.35)
  const nx = Math.max(1, Math.round(larg / TUILE[0] / k)), ny = Math.max(1, Math.round(R / TUILE[1] / k)), l = larg / nx, h = R / ny
  const nb = nx * ny, forme = nb * 24 <= par * 0.55 ? 6 : nb * 16 <= par ? 4 : nb * 12 <= par ? 3 : 2, detail = nb * 8 <= par * 1.12
  const fleche = larg > 5 ? Math.min(0.045, larg * 0.004) : 0, creux = (x: number, y: number) => fleche * Math.sin(Math.PI * borner(x / larg, 0, 1)) * y / R
  const ech = Math.min(1, l / TUILE[0]) * Math.min(1, k * 1.1)
  // Dessous des tuiles : bouche les jours entre deux tuiles déréglées.
  a.plan("bois", [[0, 0, EPAISSEUR - 0.055], [larg, 0, EPAISSEUR - 0.055], [larg, R, EPAISSEUR - 0.055], [0, R, EPAISSEUR - 0.055]], { teinte: [0.09, 0.075, 0.06] })
  const u = (c: number, s: number) => (c + JOINT + s) / COLONNES, v = (r: number, q: number) => 1 - (r + BAS) / RANGS + q / RANGS
  const pose = (x0: number, x1: number, y0: number, points: readonly (readonly [number, number])[], uvs: (s: number) => number, r: number, ton: Teinte, dn: number, dy: number) => {
    const z0 = EPAISSEUR + 0.021 + dn, z1 = EPAISSEUR - 0.004 + dn * 0.3, ya = y0 + dy, yb = Math.min(R, y0 + h + 0.012)
    const bas = nuance(ton, 0.4)
    for (let i = 1; i < points.length; i++) {
      const [s0, h0] = points[i - 1], [s1, h1] = points[i], xa = x0 + (x1 - x0) * s0, xb = x0 + (x1 - x0) * s1
      const za = h0 * ech - creux(xa, y0), zb = h1 * ech - creux(xb, y0)
      a.face("tuile", [[xa, ya, z0 + za], [xb, ya, z0 + zb], [xb, yb, z1 + zb], [xa, yb, z1 + za]],
        [[uvs(s0), v(r, 0.006)], [uvs(s1), v(r, 0.006)], [uvs(s1), v(r, 0.985)], [uvs(s0), v(r, 0.985)]], ton, [0, 0, 1])
      a.face("tuile", [[xa, ya, z0 + za - 0.028], [xb, ya, z0 + zb - 0.028], [xb, ya, z0 + zb], [xa, ya, z0 + za]],
        [[uvs(s0), v(r, 0.02)], [uvs(s1), v(r, 0.02)], [uvs(s1), v(r, 0.06)], [uvs(s0), v(r, 0.06)]], [bas, bas, nuance(ton, 0.72), nuance(ton, 0.72)], [0, -1, 0.25])
    }
  }
  if (detail) {
    const points = FORMES[forme].map(i => SECTION[i])
    for (let j = 0; j < ny; j++) {
      const rang = a.alea(-0.004, 0.004)
      for (let i = 0; i < nx; i++) {
        const c = Math.floor(a.alea() * COLONNES), r = Math.floor(a.alea() * RANGS), q = a.alea(0.86, 1.12)
        const ton: Teinte = [teinte[0] * q, teinte[1] * q * a.alea(0.97, 1.03), teinte[2] * q * a.alea(0.95, 1.05)]
        const jeu = a.alea(-0.004, 0.004) * k
        pose(i * l + jeu, (i + 1) * l + jeu, j * h, points, s => u(c, s), r, ton, a.alea(-0.003, 0.004), rang + a.alea(-0.007, 0.007))
      }
    }
    return
  }
  // Très grand toit : des rangs de onze tuiles, dont la photo porte le galbe.
  const m = Math.max(1, Math.ceil(larg / (2.3 * k))), n = borner(ny, 1, 160), pasY = R / n
  for (let j = 0; j < n; j++) {
    const r = j % RANGS, decale = Math.floor(a.alea() * COLONNES)
    for (let i = 0; i < m; i++) {
      const x0 = i * larg / m, x1 = (i + 1) * larg / m, q = a.alea(0.93, 1.07), nb = Math.max(1, Math.round((x1 - x0) / l))
      const ton = nuance(teinte, q), z = EPAISSEUR + 0.02 - creux(x0, j * pasY), z2 = EPAISSEUR + 0.02 - creux(x1, j * pasY)
      const uv = (s: number) => u(decale, 0) + s * nb / COLONNES
      a.face("tuile", [[x0, j * pasY, z + 0.024], [x1, j * pasY, z2 + 0.024], [x1, (j + 1) * pasY, z2], [x0, (j + 1) * pasY, z]], [[uv(0), v(-r, 0)], [uv(1), v(-r, 0)], [uv(1), v(-r, 1)], [uv(0), v(-r, 1)]], ton, [0, 0, 1])
      a.face("tuile", [[x0, j * pasY, z - 0.012], [x1, j * pasY, z2 - 0.012], [x1, j * pasY, z2 + 0.024], [x0, j * pasY, z + 0.024]], [[uv(0), v(-r, 0.02)], [uv(1), v(-r, 0.02)], [uv(1), v(-r, 0.06)], [uv(0), v(-r, 0.06)]], nuance(ton, 0.5), [0, -1, 0.25])
    }
  }
}

/** Bac acier nervuré ou petite onde, par tôles d'un mètre légèrement dissemblables. */
function tole(a: Atelier, larg: number, R: number, { teinte, genre, X }: Toiture) {
  const bac = genre === "bac", p = Math.max(bac ? 0.333 : 0.076, larg / (bac ? 112 : 110)), n = Math.max(1, Math.round(larg / p)), l = larg / n
  const z = 0.045, h = bac ? 0.036 * Math.min(1, l / 0.12) : 0.0095 * Math.min(1, l / 0.05), parTole = Math.max(1, Math.round((bac ? 1 : 0.84) / l))
  const nuances = Array.from({ length: Math.ceil(n / parTole) }, () => a.alea(0.92, 1.06))
  // Quelques plaques translucides éclairent les grands volumes.
  const clair = (i: number) => bac && X > 3.5 && i % 5 === 2
  for (let i = 0; i < nuances.length; i++) {
    const de = i * parTole, a1 = Math.min(n, de + parTole), section: [number, number][] = []
    for (let k = de; k < a1; k++) {
      const x = k * l
      if (bac) section.push([x, 0], [x + l * 0.42, 0], [x + l * 0.48, h], [x + l * 0.62, h], [x + l * 0.68, 0])
      else for (let q = 0; q < 6; q++) section.push([x + l * q / 6, h * (1 - Math.cos(q * Math.PI / 3))])
    }
    section.push([a1 * l, 0])
    const ton = nuance(teinte, nuances[i]), pose = (y0: number, y1: number, t: Teinte, dz = 0) => a.profil("tole", section, [0, y0, z + dz], [0, y1, z + dz], [0, 0, 1], { teinte: t, lisse: !bac })
    if (clair(i)) {
      pose(-0.05, R * 0.34, ton)
      // Polyester armé, jauni et encrassé : plus clair que le toit, jamais blanc.
      pose(R * 0.34, R * 0.74, nuance([0.6, 0.64, 0.55], a.alea(0.85, 1.1)), 0.002)
      pose(R * 0.74, R, ton, 0.004)
    } else if (R > 6.5) {
      pose(-0.05, R * 0.52, ton)
      pose(R * 0.515, R, nuance(ton, a.alea(0.96, 1.05)), 0.004)
    } else pose(-0.05, R, ton)
  }
  // Tranche à l'égout : ferme le dessous des ondes.
  a.barre("tole", [0, -0.045, z - 0.004], [larg, -0.045, z - 0.004], 0.012, 0.004, { teinte: nuance(teinte, 0.5), vers: [0, -1, 0] })
  if (bac) for (const [x, s] of [[-0.012, -1], [larg + 0.012, 1]] as const) {
    a.barre("tole", [x, -0.06, -0.01], [x, R + 0.01, -0.01], 0.2, 0.004, { teinte, vers: [s, 0, 0] })
    a.barre("tole", [x - s * 0.07, -0.06, z + h + 0.004], [x - s * 0.07, R + 0.01, z + h + 0.004], 0.15, 0.004, { teinte })
  }
}

/** Planches à recouvrement, posées dans le sens de la longueur. */
function planches(a: Atelier, larg: number, R: number, { teinte }: Toiture) {
  const n = compter(R, 0.17, 1, 60), h = R / n, m = compter(larg, 1.9, 1, 30)
  for (let j = 0; j < n; j++) {
    const decale = j % 2 ? 0.5 : 0
    for (let i = 0; i < m + (decale ? 1 : 0); i++) {
      const x0 = Math.max(0, (i - decale) * larg / m) + 0.002, x1 = Math.min(larg, (i + 1 - decale) * larg / m) - 0.002, y0 = j * h
      if (x1 - x0 < 0.02) continue
      const { u0, du, v0, dv } = a.bande("bois", h), ton = nuance(teinte, a.alea(0.8, 1.14)), z = 0.045, e = 0.026 + a.alea(0, 0.004)
      a.face("bois", [[x0, y0 - 0.02, z + e], [x1, y0 - 0.02, z + e], [x1, y0 + h, z], [x0, y0 + h, z]], [[u0, v0], [u0, v0 + (x1 - x0) * dv], [u0 + du, v0 + (x1 - x0) * dv], [u0 + du, v0]], ton, [0, -0.1, 1])
      a.face("bois", [[x0, y0 - 0.02, z + e - 0.024], [x1, y0 - 0.02, z + e - 0.024], [x1, y0 - 0.02, z + e], [x0, y0 - 0.02, z + e]], [[u0, v0], [u0, v0 + (x1 - x0) * dv], [u0 + 0.018, v0 + (x1 - x0) * dv], [u0 + 0.018, v0]], nuance(ton, 0.55))
    }
  }
}

function chevrons(a: Atelier, larg: number, R: number, avance: number, rive: number, { boiserie }: Toiture) {
  if (avance < 0.04 || larg < 0.4) return
  const n = compter(larg - 2 * rive, 0.55, 1, 56), fin = Math.min(R, avance + 0.14), s = Math.min(0.065, avance * 0.4)
  for (let i = 0; i <= n; i++) {
    const x = rive + 0.04 + (larg - 2 * rive - 0.08) * i / n
    a.barre("bois", [x, 0.025, -0.045], [x, fin, -0.045], s, 0.09, { teinte: nuance(boiserie, 0.62), vers: [0, 0, -1], sans: "dos" })
  }
}

/** Pannes d'un toit : axe et milieu de chacune sous les voliges, et leur section. */
export function charpente({ X, H, pente }: Pick<Toiture, "X" | "H" | "pente">) {
  const n = X < 0.7 ? 0 : X < 2.4 ? 1 : X < 5 ? 2 : 3, tan = Math.tan(pente), xs = [0]
  for (let i = 1; i <= n; i++) xs.push(X * i / n - (i === n ? 0.07 : 0), -X * i / n + (i === n ? 0.07 : 0))
  const l = Math.min(0.11, X * 0.12), h = Math.min(0.16, X * 0.16)
  return { l, h, pannes: xs.map(x => ({ x, y: H + (X - Math.abs(x)) * tan - h / 2 - (x ? 0.03 : 0.07), pan: x ? versant(Math.sign(x)) : FAITAGE() })) }
}

/** Abouts de pannes sous le débord des pignons. */
function pannes(a: Atelier, t: Toiture) {
  const { Z, rive, boiserie } = t, { l, h, pannes } = charpente(t)
  if (rive < 0.06) return
  for (const { x, y, pan } of pannes) a.pan(pan, () => {
    for (const s of [1, -1]) a.barre("bois", [x, y, s * (Z - 0.05)], [x, y, s * (Z + rive - 0.045)], l, h, { teinte: nuance(boiserie, 0.68), vers: [0, 1, 0] })
  }, ENTIERE)
}

function faitage(a: Atelier, { X, Z, H, pente, rive, genre, teinte }: Toiture, ep: number) {
  const long = 2 * (Z + rive), tan = Math.tan(pente), y = H + X * tan + ep / Math.cos(pente), cos = Math.cos(pente), sin = Math.sin(pente)
  if (genre !== "tuile") {
    const l = Math.min(genre === "bac" ? 0.21 : 0.13, X * 0.5), nom = genre === "planche" ? "bois" : "tole", d = genre === "bac" ? 0.044 : genre === "onde" ? 0.022 : 0.034
    const n = compter(long, 2.4, 1, 40)
    for (let i = 0; i < n; i++) {
      const z0 = Z + rive + 0.015 - i * (long + 0.03) / n, z1 = z0 - (long + 0.03) / n - (i < n - 1 ? 0.02 : 0), t = nuance(teinte, a.alea(0.92, 1.04))
      for (const s of [1, -1]) {
        const c: Point = [s * l * cos / 2, y + d + 0.004 * (i % 2) - l * sin / 2, 0]
        a.barre(nom, [c[0], c[1], z0], [c[0], c[1], z1], l, genre === "planche" ? 0.022 : 0.005, { teinte: t, vers: [s * sin, cos, 0] })
      }
    }
    return
  }
  const fleche = long > 5 ? Math.min(0.045, long * 0.004) : 0
  const demi = Math.min(0.125, X * 0.4), n = compter(long, 0.4, 1, 90), leve = Math.min(0.03, X * 0.1), l = long / n, pans = n > 45 ? 4 : 6
  const angle = (i: number) => (-12 + 204 * i / pans) * Math.PI / 180
  // Mortier aux deux bouts du faîtage.
  for (const s of [1, -1]) {
    const p = Array.from({ length: pans + 1 }, (_, i) => [Math.cos(angle(i)) * demi * 0.86, y - 0.045 + leve + Math.sin(angle(i)) * demi * 0.86, s * (Z + rive - 0.02)] as Point)
    a.plan("enduit", s > 0 ? p : p.reverse(), { teinte: [2.1, 2.05, 2], normale: [0, 0, s] })
  }
  // Embarrure : le mortier qui rattrape les bourrelets des tuiles sous le faîtage.
  if (X > 0.6) for (const s of [1, -1]) {
    const m = compter(long, 0.21, 2, 170), bord = Array.from({ length: m + 1 }, (_, i) => ({ z: Z + rive - 0.012 - (long - 0.024) * i / m, d: demi + a.alea(0.03, 0.07), k: a.alea(1.05, 1.4) }))
    const en = (d: number, h: number, z: number): Point => [s * d, y - d * tan + h - fleche * Math.sin(Math.PI * borner((Z + rive - z) / long, 0, 1)), z]
    for (let i = 0; i < m; i++) {
      const [p, q] = [bord[i], bord[i + 1]]
      // Dessus du solin, puis sa lèvre qui descend entre les bourrelets.
      for (const [d0, h0, d1, h1, k0, k1] of [[-1, 0.108, 0, 0.082, 1, 0.92], [0, 0.082, 0.045, 0.01, 0.92, 0.6]]) {
        const x = (b: typeof p, d: number) => d < 0 ? demi * 0.8 : b.d + d
        const points = [en(x(p, d0), h0, p.z), en(x(p, d1), h1, p.z), en(x(q, d1), h1, q.z), en(x(q, d0), h0, q.z)], tons = [p.k * k0, p.k * k1, q.k * k1, q.k * k0].map(k => [1.42 * k, 1.36 * k, 1.28 * k] as const)
        a.face("enduit", s > 0 ? points : points.reverse(), points.map(([x, , z]) => [z / 2.2, x / 2.2] as const), s > 0 ? tons : tons.reverse())
      }
    }
  }
  for (let i = 0; i < n; i++) {
    const z0 = Z + rive + 0.01 - i * l, z1 = z0 - l - 0.03, r0 = demi, r1 = demi * 0.88, c = Math.floor(a.alea() * COLONNES), r = Math.floor(a.alea() * RANGS)
    const base = y - 0.045 + leve + a.alea(-0.004, 0.004), ton = nuance(teinte, a.alea(0.86, 1.1))
    const bas = (z: number) => base - fleche * Math.sin(Math.PI * borner((Z + rive - z) / long, 0, 1))
    const u = (k: number) => (c + JOINT + 0.1 + 0.75 * k / pans) / COLONNES, v = (q: number) => 1 - (r + BAS) / RANGS + q / RANGS
    for (let k = 0; k < pans; k++) {
      const p = [angle(k), angle(k + 1)], en = (t: number, q: number, z: number): Point => [Math.cos(t) * q, bas(z) + Math.sin(t) * q, z]
      const nor = p.map(t => [Math.cos(t), Math.sin(t), 0] as const)
      a.face("tuile", [en(p[0], r0, z0), en(p[0], r1, z1), en(p[1], r1, z1), en(p[1], r0, z0)], [[u(k), v(0.04)], [u(k), v(0.92)], [u(k + 1), v(0.92)], [u(k + 1), v(0.04)]], ton, [nor[0], nor[0], nor[1], nor[1]])
      a.face("tuile", [en(p[0], r0 - 0.018, z0), en(p[0], r0, z0), en(p[1], r0, z0), en(p[1], r0 - 0.018, z0)], [[u(k), v(0.03)], [u(k), v(0.07)], [u(k + 1), v(0.07)], [u(k + 1), v(0.03)]], nuance(ton, 0.55), [0, 0, 1])
    }
  }
}

/** Gouttière demi-ronde en zinc, crochets et descente ramenée contre le mur. */
function gouttiere(a: Atelier, t: Toiture, s: number) {
  a.pan(versant(s), () => cheneau(a, t, s))
  a.pan(s > 0 ? EST : OUEST, () => descente(a, t, s), ENTIERE)
}

const RAYON = 0.062

function cheneau(a: Atelier, { X, Z, H, pente, debord, rive }: Toiture, s: number) {
  const r = RAYON, x = s * (X + debord + r * 0.85), y = H - debord * Math.tan(pente) + 0.012, z0 = Z + rive - 0.01, long = 2 * z0
  const arc = (k: number): [number, number] => [-r * Math.cos(k * Math.PI / 8), -r * Math.sin(k * Math.PI / 8)], section = Array.from({ length: 9 }, (_, k) => arc(k))
  const a0: Point = [x, y, z0], a1: Point = [x, y - 0.012, -z0]
  a.profil("zinc", section, a1, a0, [0, 1, 0], { teinte: nuance(ZINC, 0.62), lisse: true })
  a.profil("zinc", section.map(([u, v]) => [u * 1.05, v * 1.05] as const).reverse(), a1, a0, [0, 1, 0], { teinte: ZINC, lisse: true })
  a.tige("zinc", [[x + s * r, y + 0.002, z0], [x + s * r, y - 0.01, -z0]], 0.009, 5, { teinte: ZINC, lisse: true })
  for (const [z, sens] of [[z0, 1], [-z0, -1]] as const) {
    const p = section.map(([u, v]) => [x + u * 1.05, y + v * 1.05, z] as Point)
    a.face("zinc", sens > 0 ? p : p.reverse(), p.map(q => [q[0], q[1]] as const), nuance(ZINC, 0.9), [0, 0, sens])
  }
  const n = compter(long, 0.75, 1, 26)
  for (let i = 0; i <= n; i++) {
    const z = z0 - 0.04 - (long - 0.08) * i / n
    a.barre("zinc", [x - s * r, y + 0.015, z], [x + s * r, y + 0.004, z], 0.022, 0.004, { teinte: nuance(ZINC, 0.8), vers: [0, 1, 0] })
  }
}

/** Descente à l'angle, avec ses coudes, ses colliers et son dauphin. */
function descente(a: Atelier, { X, Z, H, pente, debord }: Toiture, s: number) {
  const r = RAYON, x = s * (X + debord + r * 0.85), y = H - debord * Math.tan(pente) + 0.012
  const mur = s * (X + 0.05), z = Z - Math.min(0.16, Z * 0.3), pied = Math.min(0.1, H * 0.1), haut = y - r
  const ligne: Point[] = [[x, haut + 0.02, z], [x, haut - 0.07, z], [x - s * 0.02, haut - 0.12, z], [mur + s * 0.02, haut - 0.12 - Math.abs(x - mur) * 0.75, z], [mur, haut - 0.18 - Math.abs(x - mur) * 0.75, z], [mur, pied + 0.12, z], [mur + s * 0.015, pied + 0.04, z], [mur + s * 0.05, pied, z]]
  if (ligne[4][1] > pied + 0.3) {
    a.tige("zinc", ligne, 0.04, 8, { teinte: nuance(ZINC, 0.94), lisse: true, sommet: 0.3 })
    for (const k of [0.12, 0.5, 0.86]) {
      const h = pied + 0.12 + (ligne[4][1] - pied - 0.12) * k
      a.tige("zinc", [[mur, h - 0.014, z], [mur, h + 0.014, z]], 0.047, 8, { teinte: nuance(ZINC, 0.78), lisse: true })
    }
  }
}
