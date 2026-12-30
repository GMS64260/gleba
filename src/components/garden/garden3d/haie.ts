import * as THREE from "three"

import { estLimbe, preparerMateriau } from "./feuillage"
import { organes } from "./fletrissement"
import type { GltfInstance, Modele, Part } from "./GltfModels"
import { rnd } from "./procedural"

/** Haie dessinée comme un rectangle, dans le repère centré de l'objet. */
export function placerHaie(largeur: number, longueur: number, hauteur: number) {
  const surX = largeur > longueur
  const portee = Math.max(largeur, longueur)
  const epaisseur = Math.min(largeur, longueur)
  const pasMax = epaisseur * 0.66
  const nb = Math.min(60, 1 + Math.ceil((portee - epaisseur) / Math.max(pasMax, 0.35)))

  // Laisser un demi-buisson à chaque extrémité. Au plafond d'instances,
  // étirer le rang sur son seul axe pour maintenir le chevauchement.
  const pas = nb === 1 ? 0 : Math.min(pasMax, (portee - epaisseur) / (nb - 1))
  const facteur = portee / (epaisseur + (nb - 1) * pas)
  const echelle: [number, number, number] = surX ? [facteur, 1, 1] : [1, 1, facteur]
  const instances = Array.from({ length: nb }, (_, i) => {
    const position = (i - (nb - 1) / 2) * pas
    return {
      x: surX ? position : 0, z: surX ? 0 : position,
      size: epaisseur, rotY: rnd(i) * Math.PI * 2,
    }
  })
  // Le port « haie » du maillage mesure 1,12 pour un diamètre unitaire.
  return { instances, echelle, hauteurRelative: hauteur / (epaisseur * 1.12) }
}

// ---- Haie taillée : les rameaux d'un modèle, dressés sur les faces ---------

/** Un tronçon de haie : `longueur` sur x, `epaisseur` sur z, posé au sol. */
export interface Troncon {
  longueur: number
  epaisseur: number
  hauteur: number
  /** Extrémités libres, vers -x et vers +x. */
  bouts: [boolean, boolean]
}

/** Assez court pour ne détailler que ce qui est proche, assez long pour ne pas se répéter. */
const TRONCON = 1.8

/** Tronçons d'une haie de dimensions quelconques, bout à bout sur son grand côté. */
export function decouperHaie(largeur: number, longueur: number, hauteur: number): { troncon: Troncon; instances: GltfInstance[] }[] {
  const surX = largeur > longueur
  const portee = Math.max(largeur, longueur), epaisseur = Math.min(largeur, longueur)
  const nb = Math.max(1, Math.round(portee / TRONCON))
  const l = portee / nb
  const dimensions = { longueur: l, epaisseur, hauteur }
  const poser = (i: number, retourne: boolean): GltfInstance => {
    const d = (i + 0.5) * l - portee / 2
    return { x: surX ? d : 0, z: surX ? 0 : d, size: Math.max(l, epaisseur), rotY: (surX ? 0 : -Math.PI / 2) + (retourne ? Math.PI : 0) }
  }
  if (nb === 1) return [{ troncon: { ...dimensions, bouts: [true, true] }, instances: [poser(0, false)] }]
  const milieux = Array.from({ length: nb - 2 }, (_, i) => poser(i + 1, rnd(i * 3 + 1) > 0.5))
  return [
    { troncon: { ...dimensions, bouts: [true, false] }, instances: [poser(0, false), poser(nb - 1, true)] },
    ...(milieux.length ? [{ troncon: { ...dimensions, bouts: [false, false] as [boolean, boolean] }, instances: milieux }] : []),
  ]
}

/** Une feuille ou un rameau plat du modèle, dans son repère : y vers la pointe, z vers l'endroit. */
interface Rameau {
  points: Float32Array
  normales: Float32Array
  uv: Float32Array
  index: number[]
  aire: number
  /** Demi-diagonale. */
  portee: number
}

const rameaux = new WeakMap<Modele, { rameaux: Rameau[]; matiere: THREE.Material } | null>()

/** Sépare les cartes de feuillage d'un modèle ; les fruits, en volume, sont laissés de côté. */
function detacher(modele: Modele) {
  const connus = rameaux.get(modele)
  if (connus !== undefined) return connus
  const liste: Rameau[] = []
  let matiere: THREE.Material | undefined
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3(), centre = new THREE.Vector3()
  for (const { geometry, material, matrix } of modele.parts) {
    const mat = [material].flat()[0], { position, normal, uv } = geometry.attributes
    if (!estLimbe(mat) || !uv || !normal || (matiere && mat !== matiere)) continue
    matiere = mat
    const n = position.count, sens = new THREE.Matrix3().getNormalMatrix(matrix ?? new THREE.Matrix4())
    const index = geometry.index?.array ?? Uint32Array.from({ length: n }, (_, i) => i)
    const debut = organes(index, n), sommets = new Map<number, number[]>(), faces = new Map<number, number[]>()
    debut.forEach((d, i) => (sommets.get(d) ?? sommets.set(d, []).get(d)!).push(i))
    for (let i = 0; i < index.length; i += 3) {
      const d = debut[index[i]]
      ;(faces.get(d) ?? faces.set(d, []).get(d)!).push(index[i], index[i + 1], index[i + 2])
    }
    const lire = (i: number, v: THREE.Vector3) => {
      v.fromBufferAttribute(position, i)
      return matrix ? v.applyMatrix4(matrix) : v
    }
    for (const [d, tris] of faces) {
      const liens = sommets.get(d)!, place = new Map(liens.map((s, i) => [s, i]))
      let aire = 0, milieu = 0
      z.set(0, 0, 0)
      for (let i = 0; i < tris.length; i += 3) {
        const face = lire(tris[i + 1], b).sub(lire(tris[i], a)).cross(lire(tris[i + 2], c).sub(a))
        aire += face.length() / 2
        z.add(face)
      }
      // Un fruit est fermé : ses faces se compensent.
      if (!(aire > 0) || z.length() / 2 < 0.55 * aire) continue
      z.normalize()
      centre.set(0, 0, 0)
      for (const s of liens) {
        centre.add(lire(s, a))
        milieu += uv.getY(s) / liens.length
      }
      centre.divideScalar(liens.length)
      // La pointe est en haut de l'image.
      y.set(0, 0, 0)
      for (const s of liens) y.addScaledVector(lire(s, a).sub(centre), milieu - uv.getY(s))
      y.addScaledVector(z, -y.dot(z))
      if (y.lengthSq() < 1e-12) y.set(z.y, z.z, z.x).cross(z)
      y.normalize()
      x.crossVectors(y, z)
      const r: Rameau = { points: new Float32Array(3 * liens.length), normales: new Float32Array(3 * liens.length), uv: new Float32Array(2 * liens.length), index: tris.map(t => place.get(t)!), aire, portee: 0 }
      liens.forEach((s, i) => {
        lire(s, a).sub(centre)
        r.portee = Math.max(r.portee, a.length())
        r.points.set([a.dot(x), a.dot(y), a.dot(z)], 3 * i)
        b.fromBufferAttribute(normal, s).applyMatrix3(sens).normalize()
        r.normales.set([b.dot(x), b.dot(y), b.dot(z)], 3 * i)
        r.uv.set([uv.getX(s), uv.getY(s)], 2 * i)
      })
      liste.push(r)
    }
  }
  const mediane = liste.map(r => r.aire).sort((p, q) => p - q)[liste.length >> 1]
  const garde = liste.filter(r => r.aire > 0.35 * mediane)
  const resultat = matiere && garde.length ? { rameaux: garde, matiere } : null
  rameaux.set(modele, resultat)
  return resultat
}

function tirage(graine: number) {
  let etat = graine >>> 0
  return () => {
    etat = etat + 0x6d2b79f5 | 0
    let t = Math.imul(etat ^ etat >>> 15, 1 | etat)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

/** Part d'un rameau que couvrent ses feuilles, le reste est découpé. */
const PLEIN = 0.5
/** Triangles par mètre carré de face. */
const FINESSE = { pres: 680, loin: 120 }
const { abs, cos, max, min, sin, sqrt, PI } = Math

export interface Coupe extends Troncon {
  garniture: number
  marcescent: boolean
}

/**
 * Tronçon de haie taillée aux dimensions exactes. Les rameaux du modèle sont
 * couchés sur les faces d'un bloc aux arêtes adoucies, à leur vraie taille, et
 * coupés au ras ; un cœur sombre ferme l'intérieur. Rend [] si le modèle n'a
 * pas de feuillage.
 */
export function tailler(modele: Modele, { longueur, epaisseur, hauteur, bouts, garniture, marcescent }: Coupe, proche: boolean): Part[] {
  const source = detacher(modele)
  if (!source) return []
  const rand = tirage(Math.round(longueur * 1000) * 31 + (bouts[0] ? 7 : 0) + (bouts[1] ? 13 : 0) + (proche ? 0 : 101))
  const normal = () => rand() + rand() + rand() - 1.5
  const petite = min(epaisseur, hauteur)
  const arrondi = min(0.13, 0.3 * petite), demi = longueur / 2

  // Des rameaux plus grands que la haie seraient tous coupés.
  const moyenne = source.rameaux.reduce((s, r) => s + r.aire, 0) / source.rameaux.length
  const tris = source.rameaux.reduce((s, r) => s + r.index.length / 3, 0) / source.rameaux.length
  const portee = source.rameaux.reduce((s, r) => s + r.portee, 0) / source.rameaux.length
  const couches = (proche ? 4.2 : 3.6) * garniture
  const finesse = couches * tris / (moyenne * PLEIN)
  const echelle = min(max(1, min(2.4, sqrt(finesse / (proche ? FINESSE.pres : FINESSE.loin)))), 0.72 * petite / portee)
  const densite = min(couches / (moyenne * echelle * echelle * PLEIN), (proche ? 1100 : 320) / tris)

  const largeurA = (y: number) => epaisseur / 2 * (1 - 0.05 * y / hauteur)
  /** Irrégularité de la coupe ; elle se raccorde d'un tronçon à l'autre. */
  const relief = (x: number, y: number, cote: number) => {
    const t = 2 * PI * x / longueur
    return min(0.03, 0.05 * petite) * (0.5 * sin(t + 2.3 * y + cote * 2) + 0.35 * sin(2 * t - 3.7 * y + cote * 5) + 0.3 * sin(3 * t + 5.1 * y + cote))
  }
  const ecart = new THREE.Vector3()
  /** Ramène un point sous la surface taillée, à `retrait` de celle-ci. Rend la direction de sortie. */
  const couper = (p: THREE.Vector3, retrait: number) => {
    const r = arrondi, d = largeurA(min(hauteur, max(0, p.y))) - r
    const libre = p.x < 0 ? bouts[0] : bouts[1]
    ecart.set(libre ? Math.sign(p.x) * max(0, abs(p.x) - (demi - r)) : 0, max(0, p.y - (hauteur - r)), Math.sign(p.z) * max(0, abs(p.z) - d))
    const loin = ecart.length(), borne = max(0.01, r + relief(p.x, p.y, Math.sign(p.z)) - retrait)
    if (loin > borne) p.addScaledVector(ecart, borne / loin - 1)
    p.y = max(0.004, p.y)
    return ecart
  }

  const positions: number[] = [], normales: number[] = [], uvs: number[] = [], couleurs: number[] = [], index: number[] = []
  const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), haut = new THREE.Vector3(0, 1, 0)
  const lieu = new THREE.Vector3(), face = new THREE.Vector3(), p = new THREE.Vector3(), n = new THREE.Vector3(), lateral = new THREE.Vector3()
  const profondeur = min(0.2, 0.3 * epaisseur)

  const garnir = (aire: number, poser: (u: number, v: number) => void, vers: [number, number, number]) => {
    const nb = max(1, Math.round(aire * densite)), depart = [rand(), rand()]
    for (let i = 0; i < nb; i++) {
      // Suite régulière : ni trou, ni paquet, sans dessin visible.
      poser((depart[0] + i * 0.7548776662) % 1, (depart[1] + i * 0.569840291) % 1)
      face.set(...vers)
      const dehors = couper(p.copy(lieu), 0)
      if (dehors.lengthSq() > 1e-8) face.copy(dehors).normalize()
      const r = source.rameaux[Math.floor(rand() * source.rameaux.length)]
      const enfoui = profondeur * rand() ** 1.7, retrait = min(0.03, 0.05 * petite) * rand() + 0.6 * enfoui
      Z.set(normal(), normal(), normal()).multiplyScalar(0.62).add(face).normalize()
      // Sur les côtés, les pousses montent ; dessus, elles partent en tous sens.
      const debout = 1 - abs(face.y), angle = normal() * (debout > 0.4 ? 1.5 : 2 * PI)
      lateral.crossVectors(debout > 0.05 ? haut : X.set(1, 0, 0), face).normalize()
      Y.crossVectors(face, lateral).multiplyScalar(cos(angle)).addScaledVector(lateral, sin(angle))
      Y.addScaledVector(Z, -Y.dot(Z)).normalize()
      X.crossVectors(Y, Z)
      lieu.addScaledVector(face, -enfoui)
      const k = echelle * (0.84 + 0.3 * rand()), base = positions.length / 3
      const clarte = 0.84 + 0.3 * rand(), jaune = 0.94 + 0.12 * rand(), bleu = 0.88 + 0.2 * rand()
      // Lumière qui manque au fond et au pied, et veines de pousses plus claires.
      const ombre = (0.42 + 0.58 * (1 - enfoui / profondeur)) * (0.6 + 0.4 * min(1, lieu.y / 0.5)) * (1 + 0.8 * relief(2 * lieu.x, lieu.y, 3) / 0.03 * 0.12)
      for (let s = 0; s < r.points.length; s += 3) {
        p.copy(lieu).addScaledVector(X, r.points[s] * k).addScaledVector(Y, r.points[s + 1] * k).addScaledVector(Z, r.points[s + 2] * k)
        couper(p, retrait)
        positions.push(p.x, p.y, p.z)
        n.set(0, 0, 0).addScaledVector(X, r.normales[s]).addScaledVector(Y, r.normales[s + 1]).addScaledVector(Z, r.normales[s + 2])
        n.multiplyScalar(0.55).addScaledVector(face, 0.6)
        n.y += 0.08
        n.normalize()
        normales.push(n.x, n.y, n.z)
        couleurs.push(ombre * clarte * jaune, ombre * clarte, ombre * clarte * bleu)
      }
      uvs.push(...r.uv)
      for (const t of r.index) index.push(base + t)
    }
  }
  const bord = portee * echelle, crete = largeurA(hauteur)
  for (const cote of [-1, 1]) {
    garnir(longueur * hauteur, (u, v) => lieu.set((u - 0.5) * longueur, v * hauteur, cote * largeurA(v * hauteur)), [0, 0, cote])
    // Une arête ne reçoit de rameaux que d'un côté de chaque face : un rang de plus la garnit, un autre le pied.
    garnir(longueur * bord, (u) => lieu.set((u - 0.5) * longueur, hauteur, cote * crete), [0, 0, cote])
    garnir(longueur * bord * 0.6, (u, v) => lieu.set((u - 0.5) * longueur, v * 0.4 * bord, cote * epaisseur / 2), [0, 0, cote])
  }
  garnir(longueur * epaisseur, (u, v) => lieu.set((u - 0.5) * longueur, hauteur, (v - 0.5) * 2 * crete), [0, 1, 0])
  bouts.forEach((libre, i) => {
    if (!libre) return
    const x = i ? demi : -demi, vers: [number, number, number] = [Math.sign(x), 0, 0]
    garnir(epaisseur * hauteur, (u, v) => lieu.set(x, v * hauteur, (u - 0.5) * 2 * largeurA(v * hauteur)), vers)
    garnir(epaisseur * bord, (u) => lieu.set(x, hauteur, (u - 0.5) * 2 * crete), vers)
    for (const cote of [-1, 1]) garnir(hauteur * bord, (u) => lieu.set(x, u * hauteur, cote * largeurA(u * hauteur)), vers)
  })

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normales, 3))
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(couleurs, 3))
  geometry.setIndex(index)
  geometry.computeBoundingSphere()
  const limbes = source.matiere.clone() as THREE.MeshStandardMaterial
  // Les rameaux sont couchés sur les faces : vus en enfilade, ils doivent rester pleins.
  preparerMateriau(limbes, false)
  limbes.vertexColors = true
  // Le jaune d'automne a passé : la feuille sèche est d'un brun terne, qui de loin ne doit pas rappeler la brique.
  if (marcescent) limbes.color.setRGB(0.43, 0.45, 1.55)

  // L'intérieur d'une haie est plein de bois et d'ombre : rien ne se voit au travers.
  const marge = min(0.15, 0.3 * epaisseur)
  const x0 = -demi + (bouts[0] ? marge : 0), x1 = demi - (bouts[1] ? marge : 0)
  const coeur = new THREE.BoxGeometry(max(0.02, x1 - x0), max(0.02, hauteur - marge), max(0.02, epaisseur - 2 * marge))
  coeur.translate((x0 + x1) / 2, (hauteur - marge) / 2, 0)
  return [
    { geometry, material: limbes },
    { geometry: coeur, material: new THREE.MeshStandardMaterial({ name: "Bois • cœur de haie", color: marcescent ? "#17120d" : "#1c2811", roughness: 1 }) },
  ]
}
