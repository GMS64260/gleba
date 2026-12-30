/**
 * Entrer dans une serre, un tunnel ou un bâtiment de la vue 3D : ce qu'un clic
 * désigne, quand la vue est assez proche pour ouvrir, et d'où la caméra regarde.
 * Sans three.js, pour que les pages l'importent librement.
 *
 * Repère du plan : mètres, x vers l'est, z vers le sud, y vers le haut.
 */

import { abriPlanche } from "@/lib/jardin/abris-plan"
import { typeObjet } from "@/lib/jardin/objets-plan"
import { entreReculs } from "./cadrage"
import type { Garden3DData, Objet3D, Planche3D } from "./types"

/** Ouvrage montré en coupe, et ce qu'en fait la caméra. */
export interface Visite {
  /** Serre, tunnel ou bâtiment ouvert ; null : tout est refermé. */
  objet: number | null
  /** Planche visée dans l'ouvrage, ou planche sous son propre abri. */
  planche?: string | null
  /** La caméra s'y rend, ou revient d'où elle venait quand tout se referme. Sinon elle ne bouge pas. */
  trajet: boolean
}

/** Un objet « autre » prend la forme que son nom annonce : un abri à outils n'est pas une palette. */
export function typeOuvrage({ type, nom }: { type: string; nom?: string | null }) {
  if (type !== "autre" || !nom) return type
  const n = nom.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  if (/\bruche/.test(n)) return "ruche"
  return /\b(abris?|cabanes?|cabanons?|chalet|remise|atelier|garage|hangar|grange|poulailler|chevrerie|bergerie|etable|ecurie|clapier)\b/.test(n) ? "batiment" : type
}

/** Objet assez grand pour qu'on y entre. */
export function estOuvrable(o: Objet3D) {
  const type = typeOuvrage(o), large = Math.min(o.largeur, o.longueur)
  return type === "chassis" ? large > 0.3 : (type === "batiment" || type === "serre" || type === "tunnel") && large >= 0.75
}

export type Point3 = readonly [x: number, y: number, z: number]
const RAD = Math.PI / 180
const scalaire = (a: Point3, b: Point3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** Emprise au sol, posée sur son centre. */
interface Boite { x: number; z: number; l: number; p: number; rotation: number; h: number }

/** Coordonnées d'un point dans l'axe de l'emprise. */
function versLocal({ x, z, rotation }: Boite, px: number, pz: number) {
  const t = rotation * RAD, dx = px - x, dz = pz - z, c = Math.cos(t), s = Math.sin(t)
  return [dx * c + dz * s, dz * c - dx * s] as const
}

function couvre(b: Boite, x: number, z: number, marge = 0) {
  const [u, v] = versLocal(b, x, z)
  return Math.abs(u) <= b.l / 2 + marge && Math.abs(v) <= b.p / 2 + marge
}

/** Hauteur approchée d'un ouvrage, faîtage compris : assez pour le cadrer sans attendre qu'il soit construit. */
function hauteur(type: string, large: number) {
  if (type === "chassis") return 0.4
  return type === "batiment" ? Math.min(6, 1.7 + 0.48 * large) : Math.min(4.3, 1.2 + 0.33 * large)
}

const boiteObjet = (o: Objet3D): Boite => {
  const type = typeOuvrage(o), large = Math.min(o.largeur, o.longueur)
  return { x: o.posX + o.largeur / 2, z: o.posY + o.longueur / 2, l: o.largeur, p: o.longueur, rotation: o.rotation2D, h: estOuvrable(o) ? hauteur(type, large) : typeObjet(type).hauteur3D }
}

/** D'un très long tunnel, la part qui entoure un point : entier, il ne se verrait que de loin. */
function troncon(b: Boite, x: number, z: number): Boite {
  const surX = b.l > b.p, long = Math.max(b.l, b.p), part = Math.min(long, Math.max(14, 3.5 * Math.min(b.l, b.p))), reste = (long - part) / 2
  const glisse = Math.max(-reste, Math.min(reste, versLocal(b, x, z)[surX ? 0 : 1])), [c, s] = [Math.cos(b.rotation * RAD), Math.sin(b.rotation * RAD)]
  return surX ? { ...b, l: part, x: b.x + glisse * c, z: b.z + glisse * s } : { ...b, p: part, x: b.x - glisse * s, z: b.z + glisse * c }
}

/** Point d'une boîte : `u` et `v` de -1 à 1 sur ses côtés, à la hauteur `y`. */
function pointDe(b: Boite, u: number, v: number, y: number): Point3 {
  const [x, z, c, s] = [u * b.l / 2, v * b.p / 2, Math.cos(b.rotation * RAD), Math.sin(b.rotation * RAD)]
  return [b.x + x * c - z * s, y, b.z + x * s + z * c]
}
const coinsDe = (b: Boite, large = 1, haut = 1) =>
  [-1, 1].flatMap(u => [-1, 1].flatMap(v => [0, b.h * haut].map(y => pointDe(b, u * large, v * large, y))))

const boitePlanche = (p: Planche3D): Boite => {
  const l = p.largeur ?? 1, long = p.longueur ?? 1
  return { x: (p.posX ?? 0) + l / 2, z: (p.posY ?? 0) + long / 2, l, p: long, rotation: p.rotation2D ?? 0, h: hauteur("serre", Math.min(l, long)) }
}

/** Ouvrages qui couvrent le milieu d'une planche, du plus petit au plus grand. */
export function ouvragesDe(planche: Planche3D, objets: readonly Objet3D[]) {
  const { x, z } = boitePlanche(planche)
  return objets.filter(o => estOuvrable(o) && couvre(boiteObjet(o), x, z)).sort((a, b) => a.largeur * a.longueur - b.largeur * b.longueur)
}

/** Ce qu'il faut ouvrir pour voir une planche ; null si rien ne la couvre. */
export function visiteDePlanche(planche: Planche3D, objets: readonly Objet3D[]): Visite | null {
  const abri = ouvragesDe(planche, objets).at(-1)
  if (abri) return { objet: abri.id, planche: planche.id, trajet: true }
  return abriPlanche(planche, objets) === "haut" ? { objet: null, planche: planche.id, trajet: true } : null
}

// ---- Désigner ---------------------------------------------------------------

/** Ce que porte une cible invisible de la scène. */
export interface Cible { planche?: string; ouvrage?: number }

/**
 * Cible sous le pointeur, parmi celles que son rayon traverse, de la plus proche à
 * la plus lointaine. Une planche se touche à travers l'abri qui la couvre, jamais à
 * travers un ouvrage qui la cache.
 */
export function designer(touchees: readonly Cible[], abris: ReadonlyMap<string, ReadonlySet<number>>): Cible | null {
  const devant: number[] = []
  for (const { planche, ouvrage } of touchees) {
    if (planche !== undefined && devant.every(id => abris.get(planche)?.has(id))) return { planche }
    if (ouvrage !== undefined) devant.push(ouvrage)
  }
  return devant.length ? { ouvrage: devant[0] } : null
}

// ---- S'approcher ------------------------------------------------------------

export interface Vue { oeil: Point3; cible: Point3 }

/** Ce qui s'ouvre de soi-même quand la vue y entre. */
export interface Lieu extends Boite { cle: string }

export const cleObjet = (id: number) => `o-${id}`, clePlanche = (id: string) => `p-${id}`

export function lieux({ objets, planches }: Garden3DData): Lieu[] {
  return [
    ...objets.filter(o => estOuvrable(o) && typeOuvrage(o) !== "chassis").map(o => ({ cle: cleObjet(o.id), ...boiteObjet(o) })),
    ...planches.filter(p => abriPlanche(p, objets) === "haut").map(p => ({ cle: clePlanche(p.id), ...boitePlanche(p) })),
  ]
}

/** Ce que voit la caméra : ouverture verticale en degrés, largeur sur hauteur. */
export interface Objectif { champ: number; aspect: number }

/** Part de la vue que tient une boîte, d'un bord à l'autre, dans le sens où elle en tient le plus. */
function remplissage(b: Boite, { oeil, cible }: Vue, { champ, aspect }: Objectif) {
  const [ax, ay, az] = cible.map((v, i) => v - oeil[i]), plat = Math.hypot(ax, az) || 1e-6, loin = Math.hypot(plat, ay)
  const avant: Point3 = [ax / loin, ay / loin, az / loin], droite: Point3 = [-az / plat, 0, ax / plat], haut: Point3 = [-ay * ax / plat / loin, plat / loin, -ay * az / plat / loin]
  const ty = Math.tan(champ * RAD / 2), tx = ty * aspect
  let [x0, x1, y0, y1] = [1, -1, 1, -1]
  for (const coin of coinsDe(b)) {
    const de = coin.map((v, i) => v - oeil[i]) as unknown as Point3, z = scalaire(de, avant)
    // Un coin passé derrière l'œil : on est dessus, ou dedans.
    if (z < 0.1) return 1
    const x = scalaire(de, droite) / z / tx, y = scalaire(de, haut) / z / ty
    ;[x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)]
  }
  return Math.max(Math.min(1, x1) - Math.max(-1, x0), Math.min(1, y1) - Math.max(-1, y0)) / 2
}

/** Un ouvrage s'ouvre quand il tient l'essentiel de la vue, et se referme un peu plus loin pour ne pas battre au seuil. */
const REMPLIE = 0.7, QUITTEE = 0.5

/** Lieu où la vue entre : elle le regarde, et il la remplit. */
export function entrer(tous: readonly Lieu[], vue: Vue, objectif: Objectif, actuel: string | null) {
  const { oeil, cible } = vue
  const vus = tous.filter(lieu => (couvre(lieu, cible[0], cible[2]) || croise(lieu, oeil, cible))
    && remplissage(troncon(lieu, cible[0], cible[2]), vue, objectif) > (lieu.cle === actuel ? QUITTEE : REMPLIE))
  // Celui qu'on vise l'emporte sur celui qui passe devant.
  return (vus.find(lieu => couvre(lieu, cible[0], cible[2])) ?? vus.find(lieu => lieu.cle === actuel) ?? vus[0])?.cle ?? null
}

// ---- Cadrer -----------------------------------------------------------------

/** Partie de la vue que les panneaux posés dessus laissent libre : -1 à gauche et en bas, 1 à droite et en haut. */
export interface Zone { gauche: number; droite: number; bas: number; haut: number }
export const VUE_ENTIERE: Zone = { gauche: -1, droite: 1, bas: -1, haut: 1 }

interface Rectangle { left: number; right: number; top: number; bottom: number }

/** Retire chaque panneau du côté qui laisse le plus de place. S'il n'en reste presque rien, autant ne pas en tenir compte. */
export function zoneLibre(toile: Rectangle, panneaux: readonly Rectangle[]): Zone {
  let { left, right, top, bottom } = toile
  for (const p of panneaux) {
    if (p.right <= left || p.left >= right || p.bottom <= top || p.top >= bottom) continue
    const restes = [
      { left: Math.max(left, p.right), right, top, bottom }, { left, right: Math.min(right, p.left), top, bottom },
      { left, right, top: Math.max(top, p.bottom), bottom }, { left, right, top, bottom: Math.min(bottom, p.top) },
    ]
    const aire = (r: Rectangle) => Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top)
    ;({ left, right, top, bottom } = restes.reduce((a, b) => aire(b) > aire(a) ? b : a))
  }
  const l = toile.right - toile.left || 1, h = toile.bottom - toile.top || 1
  if (right - left < l / 8) [left, right] = [toile.left, toile.right]
  if (bottom - top < h / 8) [top, bottom] = [toile.top, toile.bottom]
  return { gauche: 2 * (left - toile.left) / l - 1, droite: 2 * (right - toile.left) / l - 1, haut: 1 - 2 * (top - toile.top) / h, bas: 1 - 2 * (bottom - toile.top) / h }
}

/** Place la plus proche d'où des points tiennent dans la zone libre, pour une direction donnée. */
function reculer(points: readonly Point3[], milieu: Point3, azimut: number, elevation: number, champ: number, aspect: number, zone: Zone): Vue {
  const [sa, ca, se, ce] = [Math.sin(azimut), Math.cos(azimut), Math.sin(elevation), Math.cos(elevation)]
  const avant: Point3 = [-ce * sa, -se, -ce * ca], droite: Point3 = [ca, 0, -sa], haut: Point3 = [-se * sa, ce, -se * ca]
  const ty = Math.tan(champ * RAD / 2), tx = ty * aspect
  // Sur chaque axe, un point tient dans la zone si l'œil est entre deux droites qui se croisent en reculant.
  const axe = (dir: Point3, t: number, min: number, max: number) => {
    let a = -Infinity, b = Infinity
    for (const p of points) {
      const u = scalaire(p, dir), z = scalaire(p, avant)
      a = Math.max(a, u - max * t * z)
      b = Math.min(b, u - min * t * z)
    }
    return { place: (b - a) / ((max - min) * t), centre: (z: number) => (a + max * t * z + b + min * t * z) / 2 }
  }
  const x = axe(droite, tx, zone.gauche, zone.droite), y = axe(haut, ty, zone.bas, zone.haut), z = Math.min(x.place, y.place)
  const [u, v] = [x.centre(z), y.centre(z)]
  const oeil = [0, 1, 2].map(i => droite[i] * u + haut[i] * v + avant[i] * z) as unknown as Point3
  // La vue tourne autour d'un point au milieu de l'ouvrage, jamais sous le sol.
  const portee = Math.min(scalaire(milieu, avant) - z, (oeil[1] - 0.2) / se)
  return { oeil, cible: [0, 1, 2].map(i => oeil[i] + avant[i] * portee) as unknown as Point3 }
}

/** Le regard, de l'œil au point visé, traverse-t-il la boîte ? */
function croise(b: Boite, oeil: Point3, point: Point3) {
  const [x0, z0] = versLocal(b, oeil[0], oeil[2]), [x1, z1] = versLocal(b, point[0], point[2])
  let entree = 0, sortie = 1
  for (const [de, a, min, max] of [[x0, x1, -b.l / 2, b.l / 2], [z0, z1, -b.p / 2, b.p / 2], [oeil[1], point[1], 0, b.h]]) {
    const d = a - de
    if (Math.abs(d) < 1e-9) { if (de < min || de > max) return false; continue }
    const [t0, t1] = [(min - de) / d, (max - de) / d]
    entree = Math.max(entree, Math.min(t0, t1))
    sortie = Math.min(sortie, Math.max(t0, t1))
  }
  return entree < sortie
}

export interface Regard extends Objectif {
  /** Direction de la caméra autour de ce qu'elle regarde, et hauteur au-dessus de lui (radians). */
  azimut: number
  elevation: number
  zone?: Zone
}

/** Élévations d'où une coupe se lit : plus bas les murs restants la cachent, plus haut elle s'aplatit. */
const PLONGEE = [26 * RAD, 40 * RAD]

/**
 * Point de vue sur un ouvrage ouvert, ou sur une planche sous son abri. La caméra
 * garde son côté, et ne tourne que si un arbre ou un autre bâtiment gêne le regard.
 */
export function vueSur(visite: Visite, { objets, planches, arbres }: Garden3DData, { azimut, elevation, champ, aspect, zone = VUE_ENTIERE }: Regard): Vue | null {
  const planche = planches.find(p => p.id === visite.planche), objet = objets.find(o => o.id === visite.objet)
  const b = objet ? boiteObjet(objet) : planche && boitePlanche(planche)
  if (!b) return null
  const { x, z } = planche ? boitePlanche(planche) : b, vu = troncon(b, x, z)
  const coins = coinsDe(vu, 1.04, 0.9), milieu = pointDe(vu, 0, 0, b.h * 0.25)
  const sol = [-1, 0, 1].flatMap(u => [-1, 0, 1].map(v => pointDe(vu, u * 0.8, v * 0.8, 0.4)))
  const genes: Boite[] = [
    ...objets.filter(o => o.id !== objet?.id).map(boiteObjet).filter(o => o.h > 1 && !couvre(b, o.x, o.z)),
    ...arbres.filter(a => a.envergure > 1 && !couvre(b, a.posX, a.posY)).map(a => ({ x: a.posX, z: a.posY, l: a.envergure * 0.8, p: a.envergure * 0.8, rotation: 0, h: a.envergure })),
  ]
  const plongee = Math.min(PLONGEE[1], Math.max(PLONGEE[0], elevation))
  let choix: Vue | null = null, moindre = Infinity
  for (let i = 0; i <= 24; i++) {
    const ecart = Math.ceil(i / 2) * 15 * (i % 2 ? 1 : -1), cout = Math.abs(ecart) / 90
    if (cout >= moindre) continue
    const vue = reculer(coins, milieu, azimut + ecart * RAD, plongee, champ, aspect, zone)
    const dedans = genes.some(g => vue.oeil[1] < g.h + 0.5 && couvre(g, vue.oeil[0], vue.oeil[2], 0.6))
    const cache = sol.filter(p => genes.some(g => croise(g, vue.oeil, p))).length / sol.length, total = cout + 3 * cache + (dedans ? 9 : 0)
    if (total < moindre) { moindre = total; choix = vue }
  }
  return choix
}

/** Point de vue à mi-chemin : la caméra tourne autour de ce qu'elle regarde, sans plonger vers le sol. */
export function entreVues(a: Vue, b: Vue, t: number): Vue {
  const ecart = ({ oeil, cible }: Vue) => [oeil[0] - cible[0], oeil[1] - cible[1], oeil[2] - cible[2]] as const
  const recul = entreReculs(ecart(a), ecart(b), t), cible = [0, 1, 2].map(i => a.cible[i] + (b.cible[i] - a.cible[i]) * t) as unknown as Point3
  return { cible, oeil: [cible[0] + recul[0], cible[1] + recul[1], cible[2] + recul[2]] }
}
