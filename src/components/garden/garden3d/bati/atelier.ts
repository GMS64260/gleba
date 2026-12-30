import * as THREE from "three"
import { PHOTOS, estPhoto, type NomMatiere, type Teinte } from "./matieres"

export type Point = readonly [number, number, number]
type Uv = readonly [number, number]
interface Lot { pos: number[]; nor: number[]; uv: number[]; ton: number[]; ids: number[] }
export type Lots = { nom: NomMatiere; geo: THREE.BufferGeometry }[]

/** Volume fermé d'un bâtiment, centré : murs de demi-côtés X et Z, hauts de H, sous un toit de pente `tan`. */
export interface Volume { X: number; Z: number; H: number; tan: number; quart: boolean }
/** Le point, donné dans le repère de l'ouvrage, est-il à l'intérieur ? */
export function contient({ X, Z, H, tan, quart }: Volume, p: THREE.Vector3) {
  const x = Math.abs(quart ? p.z : p.x), z = Math.abs(quart ? p.x : p.z)
  return x < X && z < Z && p.y < H + (X - x) * tan + 0.15
}

export const BLANC: Teinte = [1, 1, 1]
export const borner = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
/** Nombre de pas voisins de `pas` dans `longueur`, borné pour les très grands ouvrages. */
export const compter = (longueur: number, pas: number, min: number, max: number) => Math.round(borner(longueur / pas, min, max))
/** Passage doux de 0 (en `a`) à 1 (en `b`), dans un sens ou dans l'autre. */
export function doux(a: number, b: number, v: number) {
  const t = borner((v - a) / (b - a || 1e-9), 0, 1)
  return t * t * (3 - 2 * t)
}

const moins = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const vectoriel = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const scalaire = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const unitaire = (a: Point): Point => {
  // Racine directe : `Math.hypot` coûte dix fois plus, et on passe ici des milliers de fois.
  const n = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2])
  return n > 1e-12 ? [a[0] / n, a[1] / n, a[2] / n] : [0, 1, 0]
}
export const pas = (a: Point, d: Point, k: number): Point => [a[0] + d[0] * k, a[1] + d[1] * k, a[2] + d[2] * k]

/** Repère posé en `o`, d'axes x et y donnés ; z en découle. */
export function repere(o: Point, x: Point, y: Point) {
  const z = vectoriel(x, y)
  return new THREE.Matrix4().set(x[0], y[0], z[0], o[0], x[1], y[1], z[1], o[1], x[2], y[2], z[2], o[2], 0, 0, 0, 1)
}
export const poser = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z)

interface PoseBarre {
  teinte?: Teinte
  /** Direction de l'épaisseur, vers la face vue. */
  vers?: Point
  /** Faces cachées à ne pas produire : dos, bouts, chants. */
  sans?: string
  /** Écart de clarté d'une pièce à l'autre. */
  ecart?: number
}

/**
 * Assemble un ouvrage pièce par pièce, une géométrie par matière. Les UV sont en
 * mètres rapportés à la photo et les teintes sont portées par les sommets, pour
 * qu'une matière ne demande qu'un appel de dessin.
 */
export class Atelier {
  private lots = new Map<NomMatiere, Lot>()
  private m = new THREE.Matrix4()
  private graine: number
  /** Quart de tour final : l'ouvrage est étudié avec sa longueur selon z, puis tourné si besoin. */
  quart = false
  /** Volume clos, transmis avec les géométries. */
  volume?: Omit<Volume, "quart">
  /** Salissures et ombre propre selon la position dans l'ouvrage, avant le quart de tour. */
  patine?: (nom: NomMatiere, x: number, y: number, z: number) => Teinte

  constructor(graine: number) {
    this.graine = Math.imul(Math.floor(Math.abs(graine)) + 1, 0x9e3779b1) >>> 0
  }

  /** Tirage stable : le même ouvrage est toujours construit de la même façon. */
  alea(min = 0, max = 1) {
    this.graine = (this.graine + 0x6d2b79f5) >>> 0
    let t = this.graine
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return min + (max - min) * (((t ^ (t >>> 14)) >>> 0) / 4294967296)
  }

  choix<T>(liste: readonly T[]): T { return liste[Math.floor(this.alea() * liste.length)] }

  /** Exécute `f` dans un repère local. */
  dans(m: THREE.Matrix4, f: () => void) {
    const avant = this.m
    this.m = avant.clone().multiply(m)
    f()
    this.m = avant
  }

  get triangles() { return [...this.lots.values()].reduce((n, lot) => n + lot.ids.length / 3, 0) }

  /** Polygone convexe, sommets dans le sens direct vu de face. */
  face(nom: NomMatiere, points: readonly Point[], uv: readonly Uv[], tons: Teinte | readonly Teinte[], normales?: Point | readonly Point[], alphas?: readonly number[]) {
    let lot = this.lots.get(nom)
    if (!lot) this.lots.set(nom, lot = { pos: [], nor: [], uv: [], ton: [], ids: [] })
    const base = lot.pos.length / 3, e = this.m.elements
    let commune: Point | undefined
    if (!normales) {
      // Deux arêtes issues du sommet le plus éloigné évitent un sommet doublé.
      commune = vectoriel(moins(points[1], points[0]), moins(points[2], points[0]))
      if (points.length > 3) {
        const autre = vectoriel(moins(points[2], points[0]), moins(points[3], points[0]))
        commune = [commune[0] + autre[0], commune[1] + autre[1], commune[2] + autre[2]]
      }
    } else if (typeof normales[0] === "number") commune = normales as Point
    const uni = typeof tons[0] === "number"
    for (let i = 0; i < points.length; i++) {
      const q = points[i], x = q[0], y = q[1], z = q[2], n = commune ?? (normales as readonly Point[])[i]
      const px = e[0] * x + e[4] * y + e[8] * z + e[12], py = e[1] * x + e[5] * y + e[9] * z + e[13], pz = e[2] * x + e[6] * y + e[10] * z + e[14]
      lot.pos.push(px, py, pz)
      const nx = e[0] * n[0] + e[4] * n[1] + e[8] * n[2], ny = e[1] * n[0] + e[5] * n[1] + e[9] * n[2], nz = e[2] * n[0] + e[6] * n[1] + e[10] * n[2], m = Math.sqrt(nx * nx + ny * ny + nz * nz)
      if (m > 1e-12) lot.nor.push(nx / m, ny / m, nz / m)
      else lot.nor.push(0, 1, 0)
      lot.uv.push(uv[i][0], uv[i][1])
      const t = (uni ? tons : tons[i]) as Teinte, s = this.patine ? this.patine(nom, px, py, pz) : BLANC
      lot.ton.push(t[0] * s[0], t[1] * s[1], t[2] * s[2], alphas ? alphas[i] : 1)
    }
    for (let i = 2; i < points.length; i++) lot.ids.push(base, base + i - 1, base + i)
  }

  /** UV d'une bande de `largeur` : une planche entière du cliché pour le bois, des mètres sinon. */
  bande(nom: NomMatiere, largeur: number) {
    const metres = estPhoto(nom) ? PHOTOS[nom].metres : [1, 1]
    const v0 = this.alea()
    if (nom !== "bois") return { u0: this.alea(), du: largeur / metres[0], v0, dv: 1 / metres[1] }
    const part = Math.min(1, largeur / 0.15) * 0.9
    return { u0: (Math.floor(this.alea() * 8) + 0.05 + this.alea() * (0.9 - part)) / 8, du: part / 8, v0, dv: 0.5 }
  }

  /** Pièce droite de section `largeur` × `epaisseur`, de `a` à `b`, fil dans la longueur. */
  barre(nom: NomMatiere, a: Point, b: Point, largeur: number, epaisseur: number, { teinte = BLANC, vers = [0, 0, 1], sans = "", ecart = 0.13 }: PoseBarre = {}) {
    const d = unitaire(moins(b, a)), long = Math.hypot(...moins(b, a))
    if (long < 1e-6 || largeur <= 0 || epaisseur <= 0) return
    let n = pas(vers, d, -scalaire(vers, d))
    if (Math.hypot(...n) < 1e-4) n = Math.abs(d[1]) > 0.9 ? [0, 0, 1] : pas([0, 1, 0], d, -d[1])
    n = unitaire(n)
    const c = vectoriel(d, n), k = 1 + (this.alea() - 0.5) * 2 * ecart, w = largeur / 2, e = epaisseur / 2
    const ton: Teinte = [teinte[0] * k, teinte[1] * k, teinte[2] * k]
    const coin = (p: Point, i: number, j: number) => pas(pas(p, c, i * w), n, j * e)
    const cote = (i0: number, j0: number, i1: number, j1: number, large: number, f = 1) => {
      const { u0, du, v0, dv } = this.bande(nom, large)
      this.face(nom, [coin(a, i0, j0), coin(a, i1, j1), coin(b, i1, j1), coin(b, i0, j0)],
        [[u0, v0], [u0 + du, v0], [u0 + du, v0 + long * dv], [u0, v0 + long * dv]], f === 1 ? ton : [ton[0] * f, ton[1] * f, ton[2] * f])
    }
    // c = d × n : vue de face, fil debout, c pointe vers la droite.
    cote(-1, 1, 1, 1, largeur)
    if (!sans.includes("dos")) cote(1, -1, -1, -1, largeur)
    if (!sans.includes("chants")) {
      cote(1, 1, 1, -1, epaisseur, 0.92)
      cote(-1, -1, -1, 1, epaisseur, 0.92)
    }
    if (!sans.includes("bouts")) {
      const { u0, du, v0 } = this.bande(nom, largeur), f: Teinte = [ton[0] * 0.72, ton[1] * 0.68, ton[2] * 0.62]
      const uv: Uv[] = [[u0, v0], [u0 + du, v0], [u0 + du, v0 + 0.02], [u0, v0 + 0.02]]
      this.face(nom, [coin(b, -1, -1), coin(b, -1, 1), coin(b, 1, 1), coin(b, 1, -1)], uv, f)
      this.face(nom, [coin(a, -1, -1), coin(a, 1, -1), coin(a, 1, 1), coin(a, -1, 1)], uv, f)
    }
  }

  /** Bloc droit aux arêtes abattues et aux coins irréguliers : pierre d'angle, linteau, couvertine. */
  bloc(nom: NomMatiere, centre: Point, taille: Point, { teinte = BLANC, biseau = 0.012, gauchi = 0, sans = "" }: { teinte?: Teinte; biseau?: number; gauchi?: number; sans?: string } = {}) {
    const demi = taille.map(v => v / 2) as unknown as Point
    if (Math.min(...demi) <= 0) return
    const b = Math.min(biseau, ...demi.map(v => v * 0.45)), k = 1 + (this.alea() - 0.5) * 0.24, u0 = this.alea(), v0 = this.alea()
    const ton: Teinte = [teinte[0] * k, teinte[1] * k, teinte[2] * k * (1 + (this.alea() - 0.5) * 0.08)]
    const metres = estPhoto(nom) ? PHOTOS[nom].metres : [1, 1]
    // Chaque coin rentre un peu, jamais ne sort : l'emprise demandée est tenue.
    const jeu = Array.from({ length: 8 }, () => [0, 1, 2].map(() => this.alea() * gauchi))
    const sommet = (sx: number, sy: number, sz: number, axe: number): Point => {
      const j = jeu[(sx > 0 ? 1 : 0) + (sy > 0 ? 2 : 0) + (sz > 0 ? 4 : 0)], s = [sx, sy, sz]
      return [0, 1, 2].map(i => centre[i] + s[i] * (demi[i] - j[i] - (i === axe ? 0 : b))) as unknown as Point
    }
    const poserFace = (p: Point[], axe: number, clair = 1) => {
      const [i, j] = axe === 0 ? [2, 1] : axe === 1 ? [0, 2] : [0, 1]
      this.face(nom, p, p.map(q => [u0 + q[i] / metres[0], v0 + q[j] / metres[1]] as const), clair === 1 ? ton : [ton[0] * clair, ton[1] * clair, ton[2] * clair])
    }
    for (const s of [-1, 1]) {
      const retourner = (p: Point[]) => s > 0 ? p : p.reverse()
      if (!sans.includes(s > 0 ? "+x" : "-x")) poserFace(retourner([sommet(s, -1, 1, 0), sommet(s, -1, -1, 0), sommet(s, 1, -1, 0), sommet(s, 1, 1, 0)]), 0)
      if (!sans.includes(s > 0 ? "+y" : "-y")) poserFace(retourner([sommet(-1, s, 1, 1), sommet(1, s, 1, 1), sommet(1, s, -1, 1), sommet(-1, s, -1, 1)]), 1)
      if (!sans.includes(s > 0 ? "+z" : "-z")) poserFace(retourner([sommet(-1, -1, s, 2), sommet(1, -1, s, 2), sommet(1, 1, s, 2), sommet(-1, 1, s, 2)]), 2)
      for (const t of [-1, 1]) {
        // Trois familles d'arêtes, puis les coins.
        const direct = s * t > 0
        const arete = (p: Point[], axe: number) => poserFace(direct ? p : p.reverse(), axe, 1.06)
        arete([sommet(s, t, 1, 0), sommet(s, t, -1, 0), sommet(s, t, -1, 1), sommet(s, t, 1, 1)], 1)
        arete([sommet(-1, s, t, 1), sommet(-1, s, t, 2), sommet(1, s, t, 2), sommet(1, s, t, 1)], 2)
        arete([sommet(s, -1, t, 2), sommet(s, -1, t, 0), sommet(s, 1, t, 0), sommet(s, 1, t, 2)], 0)
        for (const w of [-1, 1]) {
          const p = [sommet(s, t, w, 0), sommet(s, t, w, 1), sommet(s, t, w, 2)]
          poserFace(s * t * w > 0 ? p : p.reverse(), 1, 1.06)
        }
      }
    }
  }

  /**
   * Pièce ronde ou refendue le long d'une ligne. `rayon` peut varier ; `bosse`
   * écrase les pans comme un bois fendu ; `lisse` arrondit l'ombrage (tubes).
   */
  tige(nom: NomMatiere, ligne: readonly Point[], rayon: number | readonly number[], pans: number, { teinte = BLANC, bosse = 0, lisse = false, bouts = true, sommet = 0.75 }: { teinte?: Teinte; bosse?: number; lisse?: boolean; bouts?: boolean; sommet?: number } = {}) {
    const n = ligne.length
    if (n < 2) return
    const forme = Array.from({ length: pans }, () => 1 - this.alea() * bosse), tour = this.alea() * Math.PI
    const ton = nuance(teinte, 1 + (this.alea() - 0.5) * 0.24 * (bosse ? 1 : 0.2))
    const metres = nom === "bois" ? [0.9, 2] : estPhoto(nom) ? PHOTOS[nom].metres : [1, 1]
    const colonne = Math.floor(this.alea() * 8), v0 = this.alea()
    let repli: Point = [0, 0, 1], long = 0
    const anneaux = ligne.map((p, i) => {
      if (i) long += Math.hypot(...moins(p, ligne[i - 1]))
      const d = unitaire(moins(ligne[Math.min(n - 1, i + 1)], ligne[Math.max(0, i - 1)]))
      let c = pas(repli, d, -scalaire(repli, d))
      if (Math.hypot(...c) < 0.05) c = pas([1, 0, 0], d, -d[0])
      c = repli = unitaire(c)
      const s = vectoriel(d, c), r = typeof rayon === "number" ? rayon : rayon[i]
      return { p, d, v: v0 + long / metres[1], points: forme.map((f, k) => {
        const a = tour + k * 2 * Math.PI / pans, dir = pas([c[0] * Math.cos(a), c[1] * Math.cos(a), c[2] * Math.cos(a)], s, Math.sin(a))
        return { dir, q: pas(p, dir, r * f) }
      }) }
    })
    for (let i = 1; i < n; i++) {
      for (let k = 0; k < pans; k++) {
        const l = (k + 1) % pans, bas = anneaux[i - 1], haut = anneaux[i]
        // Le fil du bois suit la tige : chaque pan prend une part de la même planche.
        const u = nom === "bois" ? [(colonne + 0.06 + 0.88 * k / pans) / 8, (colonne + 0.06 + 0.88 * (k + 1) / pans) / 8] : [k / pans, (k + 1) / pans]
        this.face(nom, [bas.points[k].q, bas.points[l].q, haut.points[l].q, haut.points[k].q],
          [[u[0], bas.v], [u[1], bas.v], [u[1], haut.v], [u[0], haut.v]], ton,
          lisse ? [bas.points[k].dir, bas.points[l].dir, haut.points[l].dir, haut.points[k].dir] : undefined)
      }
    }
    if (!bouts) return
    const uv = forme.map((_, k) => [(colonne + 0.5 + 0.3 * Math.cos(k * 2 * Math.PI / pans)) / 8, v0 + 0.04 * Math.sin(k * 2 * Math.PI / pans)] as const)
    this.face(nom, anneaux[n - 1].points.map(x => x.q), uv, nuance(ton, sommet))
    this.face(nom, anneaux[0].points.map(x => x.q).reverse(), uv, nuance(ton, sommet))
  }

  /**
   * Section ouverte `[s, h]` tirée de `a` à `b` : gouttière, tôle, faîtière.
   * La face vue est du côté `haut` quand `s` croît.
   */
  profil(nom: NomMatiere, section: readonly Uv[], a: Point, b: Point, haut: Point, { teinte = BLANC, lisse = false, ton }: { teinte?: Teinte; lisse?: boolean; ton?: (i: number) => Teinte } = {}) {
    const d = unitaire(moins(b, a)), h = unitaire(pas(haut, d, -scalaire(haut, d))), s = vectoriel(d, h), long = Math.hypot(...moins(b, a))
    if (long < 1e-6) return
    const metres = estPhoto(nom) ? PHOTOS[nom].metres : [1, 1], u0 = this.alea(), v0 = this.alea()
    const en = (p: Point, [x, y]: Uv) => pas(pas(p, s, x), h, y)
    const normale = (i: number): Point => {
      const dx = section[i + 1][0] - section[i][0], dy = section[i + 1][1] - section[i][1]
      return unitaire(pas([-dy * s[0], -dy * s[1], -dy * s[2]], h, dx))
    }
    const normales = section.slice(1).map((_, i) => normale(i))
    const moyenne = (i: number, j: number) => {
      const p = normales[Math.max(0, i)], q = normales[Math.min(normales.length - 1, j)]
      return unitaire([p[0] + q[0], p[1] + q[1], p[2] + q[2]])
    }
    let u = u0
    for (let i = 0; i + 1 < section.length; i++) {
      const du = Math.hypot(section[i + 1][0] - section[i][0], section[i + 1][1] - section[i][1]) / metres[0]
      const n1 = lisse ? moyenne(i - 1, i) : normales[i], n2 = lisse ? moyenne(i, i + 1) : normales[i]
      const t1 = ton ? ton(i) : teinte, t2 = ton && lisse ? ton(i + 1) : t1
      this.face(nom, [en(a, section[i]), en(a, section[i + 1]), en(b, section[i + 1]), en(b, section[i])],
        [[u, v0], [u + du, v0], [u + du, v0 + long / metres[1]], [u, v0 + long / metres[1]]], [t1, t2, t2, t1], [n1, n2, n2, n1])
      u += du
    }
  }

  /** Panneau plan : `x` et `y` donnent les mètres de la photo dans le plan local. */
  plan(nom: NomMatiere, points: readonly Point[], { teinte = BLANC, u0 = this.alea(), v0 = this.alea(), couche = false, tons, alphas, normale }: { teinte?: Teinte; u0?: number; v0?: number; couche?: boolean; tons?: readonly Teinte[]; alphas?: readonly number[]; normale?: Point } = {}) {
    const metres = estPhoto(nom) ? PHOTOS[nom].metres : [1, 1]
    const n = unitaire(vectoriel(moins(points[1], points[0]), moins(points[2], points[0]))), x = unitaire(moins(points[1], points[0])), y = vectoriel(n, x)
    this.face(nom, points, points.map(p => {
      const q = moins(p, points[0]), a = scalaire(q, x), b = scalaire(q, y)
      return couche ? [u0 + b / metres[0], v0 + a / metres[1]] as const : [u0 + a / metres[0], v0 + b / metres[1]] as const
    }), tons ?? teinte, normale, alphas)
  }

  /** Géométries prêtes à dessiner, une par matière employée. */
  livrer(): Lots {
    return [...this.lots].map(([nom, lot]) => {
      if (this.quart) for (const v of [lot.pos, lot.nor]) for (let i = 0; i < v.length; i += 3) [v[i], v[i + 2]] = [v[i + 2], -v[i]]
      const geo = new THREE.BufferGeometry()
      geo.setAttribute("position", new THREE.Float32BufferAttribute(lot.pos, 3))
      geo.setAttribute("normal", new THREE.Float32BufferAttribute(lot.nor, 3))
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(lot.uv, 2))
      geo.setAttribute("color", new THREE.Float32BufferAttribute(lot.ton, 4))
      geo.setIndex(lot.ids)
      if (this.volume) geo.userData.volume = { ...this.volume, quart: this.quart } satisfies Volume
      return { nom, geo }
    })
  }
}

export const nuance = (t: Teinte, k: number): Teinte => [t[0] * k, t[1] * k, t[2] * k]
