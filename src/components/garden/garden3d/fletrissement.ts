import { Float32BufferAttribute, Matrix3, Vector3, type BufferGeometry, type Material, type Matrix4 } from "three"
import { rnd } from "./procedural"

const { acos, asin, atan2, cos, hypot, max, min, sin } = Math
const borner = (v: number) => min(1, max(0, v))

/** Paliers de flétrissement : assez fins pour l'œil, peu de géométries à garder. */
const PALIERS = 5
export const palierFletrissement = (force: number) => Math.round(borner(force) * PALIERS) / PALIERS

/** Premier sommet de l'organe (feuille, tige, fruit) auquel appartient chaque sommet. */
export function organes(index: ArrayLike<number>, n: number): Int32Array {
  const racine = new Int32Array(n).map((_, i) => i)
  const trouver = (i: number) => {
    while (racine[i] !== i) i = racine[i] = racine[racine[i]]
    return i
  }
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [trouver(index[i]), trouver(index[i + 1]), trouver(index[i + 2])]
    racine[a] = racine[b] = racine[c] = min(a, b, c)
  }
  for (let i = 0; i < n; i++) racine[i] = trouver(i)
  return racine
}

export interface Repere {
  /** Demi-largeur de la plante. */
  rayon: number
  /** Hauteur du sol. */
  sol: number
  hauteur: number
}

/** Une feuille molle pend, elle ne se replie pas sous sa tige. */
const PENTE_MAX = 1.45

/**
 * Port d'une plante qui manque d'eau : chaque direction s'arque vers le sol, de
 * plus en plus loin de la tige, puis s'y couche sans raccourcir. Le champ est
 * continu : une feuille reste au bout de son pétiole. Rend l'angle de la flexion.
 */
function ployer(p: Float32Array, force: number, { rayon, sol }: Repere): number {
  const [x, y, z] = p
  const r = hypot(x, z)
  const debout = sol + (y - sol) * (1 - 0.1 * force)
  p[1] = debout
  if (r < 1e-5) return 0
  const a = atan2(z, x)
  const courbure = 1.5 * force * (1 + 0.2 * sin(3 * a + 0.7) + 0.14 * sin(5 * a + 2.1)) / rayon
  // Couché, ce qui était bas garde un peu d'épaisseur : un fruit ne s'aplatit pas.
  const bas = min(debout, sol + rayon * (0.03 + 0.02 * sin(7 * a)) + 0.35 * (y - sol))
  // L'arc, puis la pente droite, jusqu'au bout de la feuille ou jusqu'au sol.
  const arc = min(r, PENTE_MAX / courbure)
  const angle = arc * courbure
  let avance = sin(angle) / courbure + (r - arc) * cos(angle)
  let chute = (1 - cos(angle)) / courbure + (r - arc) * sin(angle)
  const vide = debout - bas
  if (chute > vide) {
    const touche = acos(max(cos(angle), 1 - vide * courbure))
    const reste = max(0, vide - (1 - cos(touche)) / courbure)
    const pente = touche > 1e-6 ? reste / sin(touche) : 0
    avance = sin(touche) / courbure + pente * cos(touche) + r - touche / courbure - pente
    chute = vide
  }
  p[0] = x * avance / r
  p[2] = z * avance / r
  p[1] = debout - chute
  return chute < vide ? angle : 0
}

/** Teintes d'une feuille qui sèche, rapportées à sa clarté : vert éteint, puis paille. */
const TERNE = [0.92, 1.02, 0.7], PAILLE = [2.1, 1.45, 0.55]

/** Vert, puis terne, puis paille en gardant les ombres peintes sur les sommets. */
function faner(c: Float32Array, k: number) {
  const clarte = 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2]
  const terne = 0.6 * min(1, k * 1.6), sec = 0.85 * borner((k - 0.3) / 0.7)
  for (let i = 0; i < 3; i++) {
    const v = c[i] + (clarte * TERNE[i] - c[i]) * terne
    c[i] = v + (clarte * PAILLE[i] - v) * sec
  }
}

const vec3 = (c: number[]) => `vec3( ${c.map(v => v.toFixed(2)).join(", ")} )`

/**
 * Même fanaison sur un modèle GLB, dont la couleur vient d'une photo : seul le
 * vert passe, les fruits et les fleurs gardent leur teinte. Une feuille molle
 * est aussi plus mate.
 */
export function fanerMateriau(materiau: Material) {
  const avant = materiau.onBeforeCompile, cle = materiau.customProgramCacheKey()
  materiau.onBeforeCompile = (shader, renderer) => {
    avant.call(materiau, shader, renderer)
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float fane;\nvarying float vFane;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFane = fane;")
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vFane;")
      .replace("#include <color_fragment>", /* glsl */`#include <color_fragment>
float verdure = smoothstep( 0.02, 0.3, 1.0 - max( diffuseColor.r, diffuseColor.b ) / max( diffuseColor.g, 0.001 ) );
float clarte = dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) );
vec3 fanee = mix( diffuseColor.rgb, clarte * ${vec3(TERNE)}, 0.6 * min( 1.0, vFane * 1.6 ) );
fanee = mix( fanee, clarte * ${vec3(PAILLE)}, 0.85 * clamp( ( vFane - 0.3 ) / 0.7, 0.0, 1.0 ) );
diffuseColor.rgb = mix( diffuseColor.rgb, fanee, verdure );`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 1.0, 0.7 * vFane * verdure );")
  }
  materiau.customProgramCacheKey = () => cle + "/fane"
}

/**
 * Flétrit un légume du catalogue local, sur place. Les fruits et les fleurs
 * suivent leur attache sans se déformer ; les limbes se referment et pendent.
 * `force` : 0 (port normal) à 1 (feuillage effondré).
 */
export function fletrir(geo: BufferGeometry, force: number): BufferGeometry {
  if (!(force > 0) || !geo.index) return geo
  const pos = geo.attributes.position.array as Float32Array
  const tons = geo.attributes.color.array as Float32Array
  const uv = geo.attributes.uv?.array
  const n = pos.length / 3
  const debut = organes(geo.index.array, n)
  let hauteur = 1e-6
  for (let i = 0; i < n; i++) hauteur = max(hauteur, pos[3 * i + 1])
  const repere: Repere = { rayon: 0.5, sol: 0, hauteur }

  interface Organe { sommets: number; haut: number; vert: number; limbe: boolean; fruit: boolean; x: number; z: number }
  const plantes = new Map<number, Organe>()
  for (let i = 0; i < n; i++) {
    let o = plantes.get(debut[i])
    if (!o) plantes.set(debut[i], o = { sommets: 0, haut: i, vert: 0, limbe: false, fruit: !!uv, x: 0, z: 0 })
    o.sommets++
    if (pos[3 * i + 1] > pos[3 * o.haut + 1]) o.haut = i
    o.vert += tons[3 * i + 1] - tons[3 * i]
    // Repères UV du catalogue : fruits en (1, 0), limbes sur toute la feuille.
    if (uv) {
      if (uv[2 * i + 1] > 0) o.limbe = true
      if (uv[2 * i] !== 1 || uv[2 * i + 1] !== 0) o.fruit = false
    }
    o.x += pos[3 * i]
    o.z += pos[3 * i + 2]
  }

  const p = new Float32Array(3), pied = new Float32Array(3), ton = new Float32Array(3)
  for (const [premier, o] of plantes) {
    const ecart = hypot(o.x, o.z) / o.sommets
    // Une pomme de chou, verte et au centre, se tasse avec les feuilles qui l'enveloppent.
    const rigide = o.vert <= 0 || (o.fruit && ecart > 0.08)
    const tassement = o.fruit && !rigide ? 1 - 0.35 * force : 1
    // Attache : le haut d'un fruit qui pend, le pied d'une feuille.
    const attache = rigide ? o.haut : premier
    pied.set(pos.subarray(3 * attache, 3 * attache + 3))
    const [px, py, pz] = pied
    ployer(pied, force, repere)
    const hasard = rnd(premier)
    // Le cœur d'une salade tient plus longtemps que ses feuilles du tour.
    const mou = force * (0.35 + 0.55 * hasard) * min(1, 0.1 + 2.7 * ecart)
    const versX = o.x / o.sommets - px, versZ = o.z / o.sommets - pz
    const vers = hypot(versX, versZ) || 1
    const dx = versX / vers, dz = versZ / vers
    for (let i = premier; i < n; i++) {
      if (debut[i] !== premier) continue
      const j = 3 * i
      p.set(pos.subarray(j, j + 3))
      if (rigide) {
        pos[j] = p[0] + pied[0] - px
        pos[j + 1] = max(p[1] + pied[1] - py, min(p[1], 0.004))
        pos[j + 2] = p[2] + pied[2] - pz
        continue
      }
      const vieux = borner(0.6 * (1 - p[1] / hauteur) + 0.7 * hypot(p[0], p[2]))
      p.forEach((v, k) => { p[k] = v * tassement })
      ployer(p, force, repere)
      let pointe = 0
      if (o.limbe) {
        // Le long de la feuille, puis en travers : elle pend, ou se couche au sol, et se referme.
        const vx = p[0] - pied[0], vz = p[2] - pied[2]
        const long = max(0, vx * dx + vz * dz), travers = vz * dx - vx * dz
        const vide = max(0, p[1] - 0.008 - 0.012 * hasard)
        const angle = min(1.2, mou * long / vers, long > vide ? asin(vide / long) : 1.2)
        const serre = travers * (1 - 0.32 * force), avance = min(vx * dx + vz * dz, long * cos(angle))
        p[0] = pied[0] + dx * avance - dz * serre
        p[2] = pied[2] + dz * avance + dx * serre
        p[1] -= min(vide, long * sin(angle) + Math.abs(travers) * 0.45 * force)
        pointe = borner(long / vers - 0.9)
      }
      pos.set(p, j)
      ton.set(tons.subarray(j, j + 3))
      faner(ton, borner(force * (0.25 + 0.7 * vieux) * (0.8 + 0.45 * hasard) + 0.35 * force * pointe))
      tons.set(ton, j)
    }
  }
  geo.computeVertexNormals()
  geo.computeBoundingBox()
  geo.computeBoundingSphere()
  return geo
}

/**
 * Même port sur une pièce d'un modèle GLB, posée par `pose` dans le repère de
 * la plante. Rend une copie, à libérer par l'appelant ; l'attribut `fane` dit
 * à `fanerMateriau` où le feuillage jaunit : en bas et en bout de feuille.
 */
export function fletrirPiece(piece: BufferGeometry, pose: Matrix4, force: number, repere: Repere): BufferGeometry {
  const { position, normal } = piece.attributes
  const n = position.count
  // Attributs neufs : ceux d'un GLB compressé ne savent pas quitter [-1, 1].
  const pos = new Float32Array(3 * n), normales = new Float32Array(3 * n), fane = new Float32Array(n)
  const p = new Float32Array(3)
  const v = new Vector3(), sens = new Matrix3().getNormalMatrix(pose)
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(position, i).applyMatrix4(pose).toArray(p)
    const r = hypot(p[0], p[2]) || 1
    const ux = p[0] / r, uz = p[2] / r
    const vieux = borner(0.6 * (1 - (p[1] - repere.sol) / repere.hauteur) + 0.35 * r / repere.rayon)
    const angle = ployer(p, force, repere)
    pos.set(p, 3 * i)
    if (normal) {
      // La normale bascule avec la feuille, dans le plan vertical de la flexion.
      v.fromBufferAttribute(normal, i).applyMatrix3(sens).normalize()
      const dehors = v.x * ux + v.z * uz
      const bascule = dehors * cos(angle) + v.y * sin(angle) - dehors
      normales[3 * i] = v.x + ux * bascule
      normales[3 * i + 1] = v.y * cos(angle) - dehors * sin(angle)
      normales[3 * i + 2] = v.z + uz * bascule
    }
    fane[i] = borner(force * (0.45 + 0.7 * vieux))
  }
  const geo = piece.clone()
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3))
  if (normal) geo.setAttribute("normal", new Float32BufferAttribute(normales, 3))
  geo.setAttribute("fane", new Float32BufferAttribute(fane, 1))
  geo.deleteAttribute("tangent")
  geo.computeBoundingBox()
  geo.computeBoundingSphere()
  return geo
}
