import { Atelier, borner, compter, nuance, type Point } from "./atelier"
import { estPhoto, PHOTOS, type NomMatiere, type Teinte } from "./matieres"

/** Ouverture dans une paroi, en mètres dans le plan du mur. */
export interface Baie { x0: number; x1: number; y0: number; y1: number }

/** Paroi vue de l'extérieur : x vers la droite, y vers le haut, z vers le dehors. */
export interface Paroi {
  x0: number
  x1: number
  bas: number
  /** Ligne de toit, affine entre les `cassures`. */
  haut: (x: number) => number
  cassures: number[]
  baies: readonly Baie[]
}

/** Coupes triées et sans doublon entre deux bornes. */
function coupes(min: number, max: number, valeurs: readonly number[]) {
  const r = [min]
  for (const v of [...valeurs].sort((a, b) => a - b)) if (v > r[r.length - 1] + 1e-4 && v < max - 1e-4) r.push(v)
  r.push(max)
  return r
}

const dansBaie = (baies: readonly Baie[], x: number, y: number) => baies.some(b => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1)

/** Carreaux d'une paroi, baies ôtées et sommet rogné sous le toit. */
export function carreaux({ x0, x1, bas, haut, cassures, baies }: Paroi, colonnes: readonly number[], lignes: readonly number[]) {
  const xs = coupes(x0, x1, [...cassures, ...colonnes, ...baies.flatMap(b => [b.x0, b.x1])])
  const sommet = Math.max(...xs.map(haut))
  const ys = coupes(bas, Math.max(bas + 1e-3, sommet), [...lignes, ...baies.flatMap(b => [b.y0, b.y1])])
  const r: [number, number][][] = []
  for (let i = 1; i < xs.length; i++) {
    const a = xs[i - 1], b = xs[i], ha = haut(a), hb = haut(b)
    for (let j = 1; j < ys.length; j++) {
      const c = ys[j - 1], d = ys[j]
      if (c >= Math.max(ha, hb) || dansBaie(baies, (a + b) / 2, (c + d) / 2)) continue
      const p = rogner([[a, c], [b, c], [b, d], [a, d]], a, ha, b, hb)
      if (p.length > 2) r.push(p)
    }
  }
  return r
}

/** Partie d'un polygone convexe sous la droite passant par deux points. */
function rogner(p: [number, number][], xa: number, ya: number, xb: number, yb: number) {
  const pente = (yb - ya) / (xb - xa || 1e-9)
  const marge = ([x, y]: [number, number]) => ya + pente * (x - xa) - y
  const r: [number, number][] = []
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], da = marge(a), db = marge(b)
    if (da >= -1e-9) r.push(a)
    if ((da > 1e-9 && db < -1e-9) || (da < -1e-9 && db > 1e-9)) {
      const t = da / (da - db)
      r.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
    }
  }
  return r.filter((q, i) => i === 0 || Math.hypot(q[0] - r[i - 1][0], q[1] - r[i - 1][1]) > 1e-6)
}

/** Hauteurs où la patine a besoin de sommets : pied sali, ombre sous le toit. */
const LIGNES = [0.12, 0.35, 0.8, 1.6, 2.6, 3.8, 5.2, 7]

/** Maçonnerie ou enduit, au nu extérieur `z`. `cale` impose la place de la photo, au lieu d'un tirage. */
export function maconner(a: Atelier, nom: NomMatiere, paroi: Paroi, teinte: Teinte, z = 0, cale?: readonly [number, number]) {
  const large = paroi.x1 - paroi.x0, n = compter(large, 1.3, 1, 40), [u0, v0] = cale ?? [a.alea(), a.alea()]
  const haut = paroi.haut((paroi.x0 + paroi.x1) / 2), egout = Math.min(paroi.haut(paroi.x0), paroi.haut(paroi.x1))
  const lignes = [...LIGNES.map(y => paroi.bas + y), egout - 0.5, egout - 0.14, haut - 0.6]
  const metres = estPhoto(nom) ? PHOTOS[nom].metres[0] : 1
  for (const p of carreaux(paroi, Array.from({ length: n }, (_, i) => paroi.x0 + large * (i + 1) / n), lignes)) {
    a.face(nom, p.map(([x, y]) => [x, y, z] as const), p.map(([x, y]) => [u0 + x / metres, v0 + y / metres] as const), teinte, [0, 0, 1])
  }
}

/** Embrasure : les quatre retours d'une baie vers l'intérieur, et le noir du fond. */
export function embraser(a: Atelier, nom: NomMatiere, { x0, x1, y0, y1 }: Baie, fond: number, teinte: Teinte, z = 0) {
  const t = nuance(teinte, 0.8), f = z - fond
  a.plan(nom, [[x0, y0, z], [x0, y0, f], [x0, y1, f], [x0, y1, z]], { teinte: t })
  a.plan(nom, [[x1, y0, f], [x1, y0, z], [x1, y1, z], [x1, y1, f]], { teinte: t })
  a.plan(nom, [[x0, y1, f], [x1, y1, f], [x1, y1, z], [x0, y1, z]], { teinte: nuance(teinte, 0.55) })
  a.plan(nom, [[x0, y0, f], [x0, y0, z], [x1, y0, z], [x1, y0, f]], { teinte: nuance(teinte, 0.95) })
  a.plan("bois", [[x0, y0, f], [x1, y0, f], [x1, y1, f], [x0, y1, f]], { teinte: [0.05, 0.05, 0.05] })
}

interface PoseBardage {
  teinte: Teinte
  /** Nu du support. */
  z?: number
  lame?: number
  couvreJoints?: boolean
  /** Nombre de lames au-delà duquel on groupe huit planches par face. */
  max?: number
}

/** Bardage de planches debout, couvre-joints en option. Une planche de la photo par lame. */
export function barder(a: Atelier, paroi: Paroi, { teinte, z = 0, lame = 0.15, couvreJoints = true, max = 90 }: PoseBardage) {
  const { x0, x1, bas, haut, cassures, baies } = paroi, large = x1 - x0
  const voulu = Math.max(1, Math.round(large / lame)), n = Math.min(voulu, max), pas = large / n
  const groupe = pas > lame * 1.7
  const egout = Math.min(haut(x0), haut(x1))
  const fond = nuance(teinte, 0.16)
  // Fond sombre visible dans les joints.
  for (const p of carreaux(paroi, [], [])) a.plan("bois", p.map(([x, y]) => [x, y, z] as const), { teinte: fond, normale: [0, 0, 1] })
  for (let k = 0; k < n; k++) {
    const jeu = groupe ? 0 : Math.min(0.004, pas * 0.05), xa = x0 + k * pas + jeu, xb = x0 + (k + 1) * pas - jeu
    const { u0, du, v0, dv } = groupe ? { u0: 0, du: pas / 1.2, v0: a.alea(), dv: 0.5 } : a.bande("bois", pas)
    const f = z + 0.02 + a.alea() * 0.006, ton = nuance(teinte, a.alea(0.84, 1.14)), pied = bas + a.alea() * Math.min(0.012, (egout - bas) * 0.1)
    const planche: Paroi = { x0: xa, x1: xb, bas: pied, haut, cassures, baies }
    for (const p of carreaux(planche, [], [bas + 0.3, bas + 0.75, egout - 0.35, egout - 0.02])) {
      a.face("bois", p.map(([x, y]) => [x, y, f] as const), p.map(([x, y]) => [u0 + (x - xa) / (xb - xa) * du, v0 + y * dv] as const), ton, [0, 0, 1])
    }
    if (groupe || !k) continue
    if (couvreJoints) {
      const x = x0 + k * pas, l = Math.min(0.045, pas * 0.4)
      if (cassures.some(c => Math.abs(c - x) < 1e-6)) continue
      const ombre = a.alea(0.9, 1.1)
      for (const [ya, yb] of troncons(x - l / 2, x + l / 2, pied, haut(x) - 0.01, baies)) {
        const ys = coupes(ya, yb, [bas + 0.75, egout - 0.35])
        for (let i = 1; i < ys.length; i++) {
          a.barre("bois", [x, ys[i - 1], z + 0.031], [x, ys[i], z + 0.031], l, 0.026, { teinte: nuance(teinte, ombre), sans: "dos bouts", ecart: 0 })
        }
      }
    }
  }
}

/** Morceaux d'une verticale laissés libres par les baies. */
export function troncons(xa: number, xb: number, y0: number, y1: number, baies: readonly Baie[]) {
  let r: [number, number][] = [[y0, y1]]
  for (const b of baies) {
    if (b.x1 <= xa || b.x0 >= xb) continue
    r = r.flatMap(([c, d]) => b.y1 <= c || b.y0 >= d ? [[c, d] as [number, number]] : [[c, b.y0] as [number, number], [b.y1, d] as [number, number]])
  }
  return r.filter(([c, d]) => d - c > 0.02)
}

/** Clins horizontaux : chaque rang recouvre le précédent et porte une ombre franche. */
export function poserClins(a: Atelier, paroi: Paroi, { teinte, z = 0, lame = 0.15, max = 60 }: PoseBardage) {
  const { x0, x1, bas, haut, cassures, baies } = paroi
  const sommet = Math.max(haut(x0), haut(x1), ...cassures.map(haut)), n = compter(sommet - bas, lame, 1, max), h = (sommet - bas) / n
  const saillie = 0.026
  for (let j = 0; j < n; j++) {
    const ya = bas + j * h, yb = ya + h, coupesX: number[] = []
    for (let x = x0 + a.alea(0.6, 3.6); x < x1 - 0.5; x += a.alea(2.6, 4.2)) coupesX.push(x)
    const bords = coupes(x0, x1, coupesX)
    for (let i = 1; i < bords.length; i++) {
      const ton = nuance(teinte, a.alea(0.86, 1.13)), { u0, du, v0, dv } = a.bande("bois", h), jeu = bords.length > 2 ? 0.0015 : 0
      const rang: Paroi = { x0: bords[i - 1] + jeu, x1: bords[i] - jeu, bas: ya, haut: x => Math.min(yb, haut(x)), cassures, baies }
      const nu = (y: number) => z + 0.004 + saillie * (1 - (y - ya) / h)
      const croise = cassures.length && Math.min(haut(x0), haut(x1)) < yb
        // Le toit coupe ce rang en biais : la ligne haute change de pente là où elle passe sous le toit.
        ? croisements(haut, yb, x0, x1, cassures) : []
      for (const p of carreaux({ ...rang, cassures: [...cassures, ...croise] }, compter(bords[i] - bords[i - 1], 1.6, 1, 12) > 1 ? [(bords[i] + bords[i - 1]) / 2] : [], [])) {
        a.face("bois", p.map(([x, y]) => [x, y, nu(y)] as const), p.map(([x, y]) => [u0 + (y - ya) / h * du, v0 + x * dv] as const), ton, [0, 0.12, 1])
        const dessous = p.filter(q => Math.abs(q[1] - ya) < 1e-6)
        if (dessous.length === 2) {
          const [p1, p2] = dessous[0][0] < dessous[1][0] ? dessous : [dessous[1], dessous[0]]
          a.face("bois", [[p1[0], ya, z], [p2[0], ya, z], [p2[0], ya, nu(ya)], [p1[0], ya, nu(ya)]],
            [[u0, v0 + p1[0] * dv], [u0, v0 + p2[0] * dv], [u0 + 0.02, v0 + p2[0] * dv], [u0 + 0.02, v0 + p1[0] * dv]], nuance(ton, 0.45))
        }
      }
    }
  }
  for (const p of carreaux(paroi, [], [])) a.plan("bois", p.map(([x, y]) => [x, y, z] as const), { teinte: nuance(teinte, 0.16), normale: [0, 0, 1] })
}

/** Abscisses où la ligne de toit coupe une horizontale. */
function croisements(haut: (x: number) => number, y: number, x0: number, x1: number, cassures: readonly number[]) {
  const xs = coupes(x0, x1, cassures), r: number[] = []
  for (let i = 1; i < xs.length; i++) {
    const a = haut(xs[i - 1]) - y, b = haut(xs[i]) - y
    if (a * b < 0) r.push(xs[i - 1] + (xs[i] - xs[i - 1]) * a / (a - b))
  }
  return r
}

/** Chaîne d'angle : pierres longues et courtes alternées, à cheval sur deux murs, sans dépasser leur épaisseur. */
export function chainer(a: Atelier, x: number, z: number, sx: number, sz: number, bas: number, haut: number, teinte: Teinte, epaisseur: number) {
  const n = compter(haut - bas, 0.31, 1, 26), h = (haut - bas) / n
  for (let i = 0; i < n; i++) {
    const long = a.alea(0.36, 0.5), court = Math.min(epaisseur - 0.01, a.alea(0.2, 0.27)), lx = i % 2 ? long : court, lz = i % 2 ? court : long
    const y = bas + (i + 0.5) * h, centre: Point = [x - sx * lx / 2, y, z - sz * lz / 2]
    a.bloc("enduit", centre, [lx, h - 0.012, lz], { teinte: nuance(teinte, a.alea(0.88, 1.08)), biseau: 0.014, gauchi: 0.0048, sans: i ? "" : "-y" })
  }
}

/** Largeur utile d'une baie, bornée par le mur qui la porte. */
export const largeurBaie = (voulue: number, mur: number, marge = 0.35) => borner(voulue, 0, Math.max(0, mur - 2 * marge))
