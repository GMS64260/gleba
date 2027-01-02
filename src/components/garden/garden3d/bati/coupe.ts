import * as THREE from "three"
import { borner, doux, ENTIERE, TRANCHE, type Volume } from "./atelier"

/*
 * Coupe d'un ouvrage où l'on entre : les pans placés entre l'œil et l'intérieur se
 * retirent, ceux du fond restent. Les sommets sont déplacés ici, sans programme
 * graphique de plus : les ombres suivent, et rien ne coûte tant que tout est fermé.
 */

type Section = readonly (readonly [number, number])[]

/** Pans d'une enveloppe : quatre murs, leurs angles, puis deux versants et un faîtage par toit. */
export const EST = 1, OUEST = 2, SUD = 3, NORD = 4
export const angle = (sx: number, sz: number) => 5 + (sx > 0 ? 0 : 1) + (sz > 0 ? 0 : 2)
export const versant = (s: number, toit = 0) => 10 + 3 * toit + (s > 0 ? 0 : 1)
export const faitage = (toit = 0) => 12 + 3 * toit
/** Les deux murs que joint chaque angle. */
const JOINTS = [[EST, SUD], [OUEST, SUD], [EST, NORD], [OUEST, NORD]]

const sommet = ({ H, tan, toits }: Volume) => H + Math.max(...toits.map(t => t.demi)) * tan
/** Hauteur d'où part le plan qui coupe les murs. */
const depart = (v: Volume) => sommet(v) + 0.3

/** Le point, donné dans le repère de l'ouvrage, est-il à l'intérieur ? */
export function contient(v: Volume, p: THREE.Vector3, marge = 0) {
  const x = v.quart ? -p.z : p.x, z = v.quart ? p.x : p.z
  return Math.abs(z) < v.Z + marge && sousToit(v, x, p.y - marge, marge)
}

/** Le point de la section est-il sous le toit et entre les murs ? */
function sousToit({ X, H, tan, toits, arche }: Volume, x: number, y: number, marge = 0) {
  if (Math.abs(x) >= X + marge) return false
  if (arche) {
    const i = arche.findIndex(q => q[0] >= x)
    return i > 0 && y < Math.max(arche[i][1], arche[i - 1][1]) + 0.05
  }
  return toits.some(t => Math.abs(x - t.x) <= t.demi + marge && y < H + (t.demi - Math.abs(x - t.x)) * tan + 0.15)
}

/** Pourtour de l'ouvrage, sans le sol : la cible d'un clic. Il se touche des deux côtés, l'œil pouvant être dedans. */
export function enveloppe({ X, Z, H, tan, toits, arche, quart }: Volume) {
  const section: Section = arche ?? [[-X, 0], [-X, H], ...toits.flatMap(({ x, demi }) => [[x, H + demi * tan], [x + demi, H]] as const), [X, 0]]
  const points: number[] = []
  const quad = (...q: (readonly [number, number, number])[]) => {
    for (const i of [0, 1, 2, 0, 2, 3, 2, 1, 0, 3, 2, 0]) points.push(...quart ? [q[i][2], q[i][1], -q[i][0]] : q[i])
  }
  for (let i = 1; i < section.length; i++) {
    const [[xa, ya], [xb, yb]] = [section[i - 1], section[i]]
    quad([xa, ya, Z], [xb, yb, Z], [xb, yb, -Z], [xa, ya, -Z])
    if (xb > xa) for (const z of [Z, -Z]) quad([xa, 0, z], [xb, 0, z], [xb, yb, z], [xa, ya, z])
  }
  return new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
}

/** Ligne d'un versant dans la section, du faîtage vers le pied, avec la distance parcourue à chaque point. */
interface Chemin { points: Section; long: number[]; total: number }

function chemin({ H, tan, toits, debord, arche }: Volume, toit: number, s: number): Chemin {
  const milieu = arche ? (arche.length - 1) / 2 : 0, { x, demi } = toits[toit]
  // Le versant court jusqu'au bout de son débord et de sa gouttière.
  const bout = demi + debord + 0.2
  const points: Section = arche ? s > 0 ? arche.slice(milieu) : arche.slice(0, milieu + 1).reverse() : [[x, H + demi * tan], [x + s * bout, H + (demi - bout) * tan]]
  const long = [0]
  for (let i = 1; i < points.length; i++) long.push(long[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]))
  return { points, long, total: long[long.length - 1] }
}

/** Point du chemin à la distance `u` du faîtage. */
function situer({ points, long }: Chemin, u: number) {
  let i = 1
  while (i < points.length - 1 && long[i] < u) i++
  const k = (u - long[i - 1]) / (long[i] - long[i - 1] || 1)
  return [points[i - 1][0] + (points[i][0] - points[i - 1][0]) * k, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * k] as const
}

/** Distance au faîtage du point du chemin le plus proche. */
function lire({ points, long }: Chemin, x: number, y: number) {
  let u = 0, ecart = Infinity
  for (let i = 1; i < points.length; i++) {
    const [xa, ya] = points[i - 1], dx = points[i][0] - xa, dy = points[i][1] - ya
    let k = ((x - xa) * dx + (y - ya) * dy) / (dx * dx + dy * dy || 1)
    // Une ligne droite se prolonge : rien n'arrête la mesure à ses bouts.
    if (points.length > 2) k = borner(k, 0, 1)
    const d = Math.hypot(xa + dx * k - x, ya + dy * k - y)
    if (d < ecart) { ecart = d; u = long[i - 1] + (long[i] - long[i - 1]) * k }
  }
  return u
}

/** Distance au faîtage où le regard, de l'œil au pied du mur, traverse le versant ; 0 s'il passe ailleurs. */
function traverser({ points, long }: Chemin, x: number, y: number, px: number, py: number) {
  for (let i = 1; i < points.length; i++) {
    const [xa, ya] = points[i - 1], dx = points[i][0] - xa, dy = points[i][1] - ya, vx = px - x, vy = py - y
    const det = dx * vy - dy * vx
    if (Math.abs(det) < 1e-9) continue
    const k = ((x - xa) * vy - (y - ya) * vx) / det, r = ((x - xa) * dy - (y - ya) * dx) / det
    if (k >= 0 && k <= 1 && r >= 0 && r <= 1) return long[i - 1] + (long[i] - long[i - 1]) * k
  }
  return 0
}

/**
 * Part de chaque pan à retirer pour que l'œil, donné dans le repère de l'atelier,
 * voie l'intérieur jusqu'au pied des murs. Un pan du fond reste : le toit ne se
 * découvre au-delà du faîtage que si la vue plonge.
 */
export function viser(v: Volume, x: number, y: number, z: number, cible: Float32Array) {
  cible.fill(0)
  if (x > v.X) cible[EST] = 1
  if (x < -v.X) cible[OUEST] = 1
  if (z > v.Z) cible[SUD] = 1
  if (z < -v.Z) cible[NORD] = 1
  if (sousToit(v, x, y)) return cible
  v.toits.forEach((toit, i) => {
    for (const s of [1, -1]) {
      const c = chemin(v, i, s)
      cible[versant(s, i)] = s * (x - toit.x) >= toit.demi ? 1
        : traverser(c, x, y, toit.x + s * toit.demi * (v.arche ? 0.97 : 1), Math.min(0.75, v.H * 0.3)) / c.total
    }
  })
  return cible
}

/** Durée d'une ouverture ou d'une fermeture entière, en secondes. */
const DUREE = 0.95

/** État d'une coupe : la part retirée de chaque pan, menée vers celle que demande la vue. */
export class Coupe {
  readonly etat: Float32Array
  private readonly cible: Float32Array
  /** Murs et versants, que l'œil commande ; angles et faîtages les suivent. */
  private readonly menes: readonly number[]
  private ouverture = 0

  constructor(readonly volume: Volume) {
    this.etat = new Float32Array(10 + 3 * volume.toits.length)
    this.cible = new Float32Array(this.etat.length)
    this.menes = [EST, OUEST, SUD, NORD, ...volume.toits.flatMap((_, i) => [versant(1, i), versant(-1, i)])]
  }

  /** Un meuble haut de `haut`, posé contre ce mur, est-il encore là ? Le même compte que dans `decouper`. */
  tient(pan: number, haut: number) {
    const sommet = depart(this.volume)
    return !pan || sommet - haut >= this.etat[pan] * (sommet - this.volume.arase)
  }

  /** Tout est en place, et rien ne le presse. */
  get fermee() { return this.ouverture === 0 && this.etat.every(t => t === 0) }

  /**
   * Avance de `dt` secondes ; l'œil est donné dans le repère de l'ouvrage. Vrai si
   * un pan a bougé. Le toit s'ouvre d'abord, les murs ensuite ; à la fermeture, l'inverse.
   */
  suivre(oeil: THREE.Vector3, ouverte: boolean, dt: number) {
    const { etat, cible, volume: { quart } } = this
    const avant = this.ouverture
    this.ouverture = borner(avant + (ouverte ? dt : -dt) / DUREE, 0, 1)
    if (!ouverte && this.fermee) return avant > 0
    viser(this.volume, quart ? -oeil.z : oeil.x, oeil.y, quart ? oeil.x : oeil.z, cible)
    const toit = doux(0, 0.72, this.ouverture), murs = doux(0.26, 1, this.ouverture), k = 1 - Math.exp(-dt / 0.07)
    let bouge = this.ouverture !== avant
    for (const i of this.menes) {
      const vise = cible[i] * (i < 10 ? murs : toit), ecart = vise - etat[i]
      if (!ecart) continue
      etat[i] = Math.abs(ecart) < 0.002 ? vise : etat[i] + ecart * k
      bouge = true
    }
    JOINTS.forEach(([a, b], i) => { etat[5 + i] = Math.min(etat[a], etat[b]) })
    // Les tuiles du faîtage tiennent tant qu'un des deux versants les porte.
    for (let i = 0; i < this.volume.toits.length; i++) etat[faitage(i)] = Math.min(etat[versant(1, i)], etat[versant(-1, i)]) > 0.004 ? 1 : 0
    return bouge
  }

  /** Reporte l'état de la coupe sur une géométrie de l'ouvrage. */
  decouper(geo: THREE.BufferGeometry) {
    const pieces = geo.userData.pieces as number[] | undefined
    if (!pieces) return
    let d = decoupes.get(geo)
    if (!d) {
      // La plupart des ouvrages ne s'ouvrent jamais : ne rien mesurer pour eux.
      if (this.etat.every(t => t === 0)) return
      decoupes.set(geo, d = mesurer(geo, pieces, this.volume, this.etat.length))
    }
    const { base, distances, bornes, fait, chemins } = d, { volume, etat } = this, ix = volume.quart ? 2 : 0, sens = volume.quart ? -1 : 1
    const position = geo.getAttribute("position") as THREE.BufferAttribute, pos = position.array as Float32Array, haut = depart(volume)
    // Bord de la coupe sur chaque pan, avant et maintenant : une pièce qu'il ne touche ni ne franchit reste telle quelle.
    const bord = (pan: number, t: number) => t === 0 ? -Infinity : pan < 10 ? t * (haut - volume.arase) : t > 0.999 ? Infinity : t * (chemins[pan]?.total ?? Infinity)
    const limites = Array.from(etat, (t, pan) => [bord(pan, fait[pan]), bord(pan, t)])
    let change = false
    for (let k = 0; k < pieces.length; k += 4) {
      const pan = pieces[k], facon = pieces[k + 1], [avant, limite] = limites[pan]
      if (avant === limite) continue
      const proche = bornes[k / 2], loin = bornes[k / 2 + 1] - 1e-4
      if (facon !== TRANCHE && loin <= Math.min(avant, limite) || proche >= Math.max(avant, limite)) continue
      const debut = pieces[k + 2], fin = pieces[k + 3], c = chemins[pan]
      change = true
      if (limite === Infinity || (facon === ENTIERE ? proche < limite : facon !== TRANCHE && loin <= limite)) { pos.fill(-1, 3 * debut, 3 * fin); continue }
      pos.set(base.subarray(3 * debut, 3 * fin), 3 * debut)
      if (proche >= limite) continue
      const arret = c && situer(c, limite)
      for (let i = debut; i < fin; i++) {
        const u = distances[i]
        if (u >= limite) continue
        // Une tranche passe devant ce qu'elle coiffe.
        if (!arret) { pos[3 * i + 1] += u - limite + (facon === TRANCHE ? 0.004 : 0); continue }
        const [x, y] = situer(c, u)
        pos[3 * i + ix] += sens * (arret[0] - x)
        pos[3 * i + 1] += arret[1] - y
      }
    }
    fait.set(etat)
    if (change) position.needsUpdate = true
  }
}

interface Decoupe {
  base: Float32Array
  /** Distance de chaque sommet au bord libre de son pan : faîtage, ou haut du mur. */
  distances: Float32Array
  /** Plus petite et plus grande de ces distances, pour chaque pièce. */
  bornes: Float32Array
  /** Dernier état reporté. */
  fait: Float32Array
  chemins: (Chemin | undefined)[]
}
const decoupes = new WeakMap<THREE.BufferGeometry, Decoupe>()

function mesurer(geo: THREE.BufferGeometry, pieces: number[], volume: Volume, pans: number): Decoupe {
  const pos = geo.getAttribute("position").array as Float32Array, distances = new Float32Array(pos.length / 3), bornes = new Float32Array(pieces.length / 2)
  const chemins: Decoupe["chemins"] = [], haut = depart(volume), ix = volume.quart ? 2 : 0, sens = volume.quart ? -1 : 1
  volume.toits.forEach((_, i) => { for (const s of [1, -1]) chemins[versant(s, i)] = chemin(volume, i, s) })
  for (let k = 0; k < pieces.length; k += 4) {
    const c = chemins[pieces[k]]
    let proche = Infinity, loin = -Infinity
    for (let i = pieces[k + 2]; i < pieces[k + 3]; i++) {
      const u = distances[i] = c ? lire(c, sens * pos[3 * i + ix], pos[3 * i + 1]) : haut - pos[3 * i + 1]
      proche = Math.min(proche, u)
      loin = Math.max(loin, u)
    }
    bornes[k / 2] = proche
    bornes[k / 2 + 1] = loin
  }
  // Prise sur l'ouvrage entier : mesurée une fois coupé, elle le ferait disparaître au bord de l'écran.
  if (!geo.boundingSphere) geo.computeBoundingSphere()
  return { base: pos.slice(), distances, bornes, fait: new Float32Array(pans), chemins }
}
