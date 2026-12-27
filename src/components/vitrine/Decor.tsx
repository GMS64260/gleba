"use client"

/**
 * Le pays autour de la Ferme du Bois Joli : ciel, coteaux en parcelles, haie
 * bocagère. Décor de la vitrine, absent de l'application (la page publique le
 * dit). Se place dans le repère de la ferme : x vers l'est, z vers le sud.
 *
 * Les arbres sont des silhouettes tirées des modèles du plan 3D, une par
 * essence et par saison (scripts/vitrine/film/arbres.mjs) : un seul fichier,
 * un seul appel de dessin.
 */

import { useThree } from "@react-three/fiber"
import * as React from "react"
import * as THREE from "three"

import { saisonArbre } from "@/components/garden/garden3d/saisons"
import planche from "@/lib/vitrine/arbres-decor.json"

const CENTRE = { x: 48, z: 26 }
const COTE = 1500

function hasard(graine: number) {
  let n = graine >>> 0
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0
    return n / 4294967296
  }
}

function grain(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}

/** Bruit de valeur lissé, entre 0 et 1. */
function bruit(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y)
  const u = x - i, v = y - j
  const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v)
  const haut = grain(i, j) * (1 - a) + grain(i + 1, j) * a
  const bas = grain(i, j + 1) * (1 - a) + grain(i + 1, j + 1) * a
  return haut * (1 - b) + bas * b
}

const lisse = (a: number, b: number, t: number) => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)))
  return x * x * (3 - 2 * x)
}

/** Altitude du pays, en mètres. Plat autour de la ferme, coteaux au-delà. */
function altitude(x: number, z: number) {
  const d = Math.hypot(x - CENTRE.x, z - CENTRE.z)
  const montee = lisse(105, 520, d)
  const vagues = 0.58 * bruit(x / 210 + 7.3, z / 210 + 1.9) + 0.3 * bruit(x / 96, z / 96 + 40) + 0.12 * bruit(x / 41 + 11, z / 41)
  return -1.1 * (1 - lisse(60, 118, d)) + montee * (6 + 78 * vagues * vagues) - 0.02
}

/* ── Textures peintes ─────────────────────────────────────────────────── */

/** Textures déjà peintes : la lecture de l'année repasse par les mêmes. */
const peintes = new Map<string, THREE.CanvasTexture>()

function peinte(cle: string, peindre: () => THREE.CanvasTexture) {
  const connue = peintes.get(cle)
  if (connue) return connue
  if (peintes.size >= 18) {
    const [ancienne, texture] = peintes.entries().next().value!
    texture.dispose()
    peintes.delete(ancienne)
  }
  const texture = peindre()
  peintes.set(cle, texture)
  return texture
}

function effacerPeintes() {
  for (const texture of peintes.values()) texture.dispose()
  peintes.clear()
}

/* ── Ciel ─────────────────────────────────────────────────────────────── */

function textureCiel(hiver: number, L: number) {
  const H = L / 4
  const toile = document.createElement("canvas")
  toile.width = L
  toile.height = H
  const ctx = toile.getContext("2d")!
  const image = ctx.createImageData(L, H)
  const zenith = new THREE.Color("#5f9bd0").lerp(new THREE.Color("#9db8cb"), hiver)
  const horizon = new THREE.Color("#dbe9ef").lerp(new THREE.Color("#ece9e0"), hiver)
  const nuage = new THREE.Color("#ffffff").lerp(new THREE.Color("#f4f1ea"), hiver)
  const ton = new THREE.Color()
  for (let j = 0; j < H; j++) {
    // 0 au zénith, 1 à l'horizon.
    const bas = j / (H - 1)
    for (let i = 0; i < L; i++) {
      ton.lerpColors(zenith, horizon, Math.pow(bas, 1.55))
      // Bruit périodique en longueur : on tourne sur un cylindre.
      const a = (i / L) * Math.PI * 2
      const cx = Math.cos(a) * 3.1 + 8, cy = Math.sin(a) * 3.1 + 8
      const y = bas * 6.4
      let n = 0
      for (let o = 0, f = 1, p = 0.5; o < 5; o++, f *= 2.05, p *= 0.5) n += p * bruit((cx + cy * 0.31) * f + y * f * 0.12, (cy + y) * f + o * 13)
      const voile = lisse(0.5 - 0.05 * hiver, 0.74, n) * lisse(0.08, 0.5, bas) * (0.86 - 0.3 * lisse(0.86, 1, bas))
      ton.lerp(nuage, voile)
      const k = (j * L + i) * 4
      const c = ton.clone().convertLinearToSRGB()
      image.data[k] = c.r * 255
      image.data[k + 1] = c.g * 255
      image.data[k + 2] = c.b * 255
      image.data[k + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
  const texture = new THREE.CanvasTexture(toile)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  return texture
}

function Ciel({ hiver, points }: { hiver: number; points: number }) {
  const texture = React.useMemo(() => peinte(`ciel-${hiver}-${points}`, () => textureCiel(hiver, points)), [hiver, points])
  return (
    <mesh position={[CENTRE.x, -6, CENTRE.z]} renderOrder={-2} frustumCulled={false}>
      <sphereGeometry args={[980, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2 + 0.03]} />
      <meshBasicMaterial map={texture} side={THREE.BackSide} fog={false} toneMapped={false} depthWrite={false} />
    </mesh>
  )
}

/* ── Coteaux en parcelles ─────────────────────────────────────────────── */

type Occupation = "prairie" | "ble" | "colza" | "mais" | "bois"
const OCCUPATIONS: Occupation[] = ["prairie", "ble", "prairie", "colza", "ble", "mais", "bois", "prairie", "bois", "mais", "ble", "prairie"]

/** Couleur d'une parcelle selon la semaine : le blé dore, le colza fleurit. */
function couleurParcelle(o: Occupation, s: number): string {
  if (o === "prairie") return s < 9 || s >= 48 ? "#5f6b3c" : s < 24 ? "#7ea04a" : s < 41 ? "#96a552" : "#829048"
  if (o === "bois") return s < 13 || s >= 47 ? "#5d4f3a" : s < 17 ? "#7d8c4c" : s < 40 ? "#3f6138" : "#9c6231"
  if (o === "ble") return s < 11 ? "#65783f" : s < 23 ? "#6f9a45" : s < 26 ? "#b0ab58" : s < 31 ? "#d3b163" : s < 40 ? "#c2a672" : s < 45 ? "#8d6c4b" : "#65783f"
  if (o === "colza") return s < 13 ? "#5f7840" : s < 19 ? "#d9c637" : s < 27 ? "#86984b" : s < 36 ? "#b79f68" : s < 48 ? "#76904b" : "#5f7840"
  return s < 19 || s >= 48 ? "#927052" : s < 24 ? "#7e8a4d" : s < 38 ? "#5d8a3c" : s < 43 ? "#ab9a58" : "#957a59"
}

interface Germe { x: number; z: number; o: Occupation; angle: number }

/** Parcelles de 90 m environ : un germe par maille, légèrement déplacé. */
const MAILLE = 96
const NB = Math.ceil(COTE / MAILLE) + 2
const germes: Germe[] = (() => {
  const h = hasard(77)
  return Array.from({ length: NB * NB }, (_, k) => {
    const i = k % NB, j = Math.floor(k / NB)
    return {
      x: (i - NB / 2 + 0.16 + h() * 0.68) * MAILLE,
      z: (j - NB / 2 + 0.16 + h() * 0.68) * MAILLE * 0.86,
      o: OCCUPATIONS[Math.floor(h() * OCCUPATIONS.length)],
      angle: h() * Math.PI,
    }
  })
})()

/** Germe le plus proche et distance à la limite avec le suivant. */
function parcelle(x: number, z: number) {
  const ci = Math.floor(x / MAILLE + NB / 2), cj = Math.floor(z / (MAILLE * 0.86) + NB / 2)
  let d1 = Infinity, d2 = Infinity, g = germes[0]
  for (let j = Math.max(0, cj - 1); j <= Math.min(NB - 1, cj + 1); j++) {
    for (let i = Math.max(0, ci - 1); i <= Math.min(NB - 1, ci + 1); i++) {
      const c = germes[j * NB + i]
      const d = Math.hypot(c.x - x, c.z - z)
      if (d < d1) { d2 = d1; d1 = d; g = c } else if (d < d2) d2 = d
    }
  }
  return { g, bord: d2 - d1 }
}

function textureParcelles(semaine: number, T: number) {
  const toile = document.createElement("canvas")
  toile.width = toile.height = T
  const ctx = toile.getContext("2d")!
  const image = ctx.createImageData(T, T)
  const couleurs = new Map<Occupation, [number, number, number]>()
  for (const o of new Set(OCCUPATIONS)) {
    const n = parseInt(couleurParcelle(o, semaine).slice(1), 16)
    couleurs.set(o, [n >> 16, (n >> 8) & 255, n & 255])
  }
  const pas = COTE / T
  for (let j = 0; j < T; j++) {
    for (let i = 0; i < T; i++) {
      const x = (i + 0.5) * pas - COTE / 2, z = (j + 0.5) * pas - COTE / 2
      const { g, bord } = parcelle(x, z)
      const [r, v, b] = couleurs.get(g.o)!
      const rang = Math.sin((x * Math.cos(g.angle) + z * Math.sin(g.angle)) * 0.9)
      const nuance = 0.9 + 0.17 * bruit(x / 17, z / 17) + (g.o === "prairie" || g.o === "bois" ? 0 : 0.035 * rang)
      const haie = bord < 5 ? 0.6 + 0.08 * bord : 1
      const k = (j * T + i) * 4
      image.data[k] = Math.min(255, r * nuance * haie)
      image.data[k + 1] = Math.min(255, v * nuance * (haie + (1 - haie) * 0.2))
      image.data[k + 2] = Math.min(255, b * nuance * haie)
      image.data[k + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
  const texture = new THREE.CanvasTexture(toile)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/** Change de texture quelques fois par an, pas chaque semaine. */
const PALIERS = [1, 11, 15, 17, 20, 23, 26, 31, 36, 41, 45, 48]
const palier = (s: number) => PALIERS.reduce((a, b) => (s >= b ? b : a), 1)

function Coteaux({ semaine, points }: { semaine: number; points: number }) {
  const geometrie = React.useMemo(() => {
    const n = 190
    const g = new THREE.PlaneGeometry(COTE, COTE, n, n)
    g.rotateX(-Math.PI / 2)
    const pos = g.attributes.position
    for (let i = 0; i < pos.count; i++) pos.setY(i, altitude(pos.getX(i) + CENTRE.x, pos.getZ(i) + CENTRE.z))
    g.computeVertexNormals()
    return g
  }, [])
  const s = palier(semaine)
  const texture = React.useMemo(() => peinte(`sol-${s}-${points}`, () => textureParcelles(s, points)), [s, points])
  React.useEffect(() => () => geometrie.dispose(), [geometrie])
  return (
    <mesh geometry={geometrie} position={[CENTRE.x, 0, CENTRE.z]}>
      <meshLambertMaterial map={texture} />
    </mesh>
  )
}

/* ── Arbres ───────────────────────────────────────────────────────────── */

interface Plant {
  /** Rang de l'essence dans la planche de silhouettes. */
  e: number
  x: number
  z: number
  /** Hauteur de l'arbre, en mètres. */
  h: number
  /** Nuance propre à chaque sujet, entre 0 et 1. */
  n: number
}

const rangs = (port: string) => planche.essences.flatMap((e, i) => (e.port === port ? [i] : []))
const HAUTS = rangs("haut")
const BAS = rangs("bas")

/** Bois et haies du pays, au-delà de la ferme. */
const LOINTAINS: Plant[] = (() => {
  const h = hasard(5)
  const plants: Plant[] = []
  for (let essai = 0; essai < 60_000 && plants.length < 6500; essai++) {
    const x = (h() - 0.5) * COTE * 0.94, z = (h() - 0.5) * COTE * 0.94
    if (Math.hypot(x, z) < 126) continue
    const { g, bord } = parcelle(x, z)
    if (g.o !== "bois" && bord > 3.4) continue
    const arbuste = g.o !== "bois" && h() < 0.45
    const liste = arbuste ? BAS : HAUTS
    plants.push({ e: liste[Math.floor(h() * liste.length)], x: x + CENTRE.x, z: z + CENTRE.z, h: arbuste ? 2.8 + h() * 2.4 : 8 + h() * 6.5, n: h() })
  }
  return plants
})()

/** Une haie : un grand arbre tous les huit à quinze mètres, des arbustes dessous. */
function planter(depart: [number, number], arrivee: [number, number], graine: number, bas = true): Plant[] {
  const h = hasard(graine)
  const longueur = Math.hypot(arrivee[0] - depart[0], arrivee[1] - depart[1])
  const plants: Plant[] = []
  const poser = (m: number, e: number, taille: number) => plants.push({
    e, h: taille, n: h(),
    x: depart[0] + ((arrivee[0] - depart[0]) * m) / longueur + (h() - 0.5) * 3.4,
    z: depart[1] + ((arrivee[1] - depart[1]) * m) / longueur + (h() - 0.5) * 3.4,
  })
  for (let m = 2 + h() * 4; m < longueur; m += 7.5 + h() * 7) poser(m, HAUTS[Math.floor(h() * HAUTS.length)], 7.4 + h() * 4)
  if (bas) for (let m = 1; m < longueur; m += 1.5 + h() * 1.5) poser(m, BAS[Math.floor(h() * BAS.length)], 2.6 + h() * 1.6)
  return plants
}

/** Du plus lointain au plus proche : les branches fines se fondent dans l'ordre. */
const PLANTS: Plant[] = [
  ...LOINTAINS,
  ...planter([-34, -26], [128, -34], 11),
  ...planter([-36, -26], [-30, 92], 23),
  ...planter([130, -34], [124, 96], 41),
  ...planter([18, -70], [150, -86], 67),
  ...planter([-60, -84], [30, -66], 83),
].sort((a, b) => Math.hypot(b.x - CENTRE.x, b.z - CENTRE.z) - Math.hypot(a.x - CENTRE.x, a.z - CENTRE.z))

/** Rameaux rouges du cornouiller et du merisier : trop vifs une fois nus. */
const ROUGES = new Set(planche.essences.flatMap((e, i) => (/Cornouiller|Merisier/.test(e.nom) ? [i] : [])))

function useTexture(adresse: string) {
  const [texture, setTexture] = React.useState<THREE.Texture | null>(null)
  React.useEffect(() => {
    let vivante = true
    const t = new THREE.TextureLoader().load(adresse, (chargee) => {
      chargee.colorSpace = THREE.SRGBColorSpace
      chargee.anisotropy = 4
      if (vivante) setTexture(chargee)
    })
    return () => {
      vivante = false
      t.dispose()
    }
  }, [adresse])
  return texture
}

function Arbres({ saison }: { saison: number }) {
  const texture = useTexture(planche.image)
  const lot = React.useMemo(() => {
    if (!texture) return null
    const colonnes = planche.essences.length, lignes = planche.saisons
    // Le haut de chaque case est vide : coupé, sinon le pied de l'arbre rangé
    // au-dessus y déborde et laisse un trait dans le ciel.
    const utile = 0.97
    const g = new THREE.PlaneGeometry(planche.proportion, utile)
    g.translate(0, utile / 2, 0)
    // Un houppier reçoit la lumière du dessus autant que de face.
    for (let i = 0; i < 4; i++) g.attributes.normal.setXYZ(i, 0, 0.8, 0.6)
    g.setAttribute("essence", new THREE.InstancedBufferAttribute(new Float32Array(PLANTS.map((p) => p.e)), 1))
    const matiere = new THREE.MeshLambertMaterial({ map: texture, transparent: true, depthWrite: false, alphaTest: 0.02 })
    matiere.onBeforeCompile = (programme) => {
      programme.vertexShader = programme.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float essence;")
        .replace("#include <uv_vertex>", `#include <uv_vertex>
          vMapUv = vec2((essence + uv.x) / ${colonnes}.0, 1.0 - (${saison}.0 + 1.0 - uv.y * ${utile}) / ${lignes}.0);`)
    }
    matiere.customProgramCacheKey = () => `silhouettes-${saison}`
    const mesh = new THREE.InstancedMesh(g, matiere, PLANTS.length)
    const m = new THREE.Matrix4(), ton = new THREE.Color()
    PLANTS.forEach(({ e, x, z, h, n }, i) => {
      const taille = h / planche.essences[e].fraction
      // Tourné vers la ferme : la caméra n'en sort jamais.
      m.makeRotationY(Math.atan2(CENTRE.x - x, CENTRE.z - z)).scale(new THREE.Vector3(taille, taille, taille))
      mesh.setMatrixAt(i, m.setPosition(x, altitude(x, z) - 0.15, z))
      ton.setRGB(0.92 + 0.3 * n, 0.94 + 0.22 * ((n * 7) % 1), 0.86 + 0.26 * ((n * 13) % 1))
      if (saison < 2 && ROUGES.has(e)) ton.multiply(new THREE.Color(0.55, 0.98, 0.9))
      mesh.setColorAt(i, ton)
    })
    mesh.frustumCulled = false
    mesh.renderOrder = -1
    return mesh
  }, [texture, saison])
  React.useEffect(() => () => {
    lot?.geometry.dispose()
    ;(lot?.material as THREE.Material | undefined)?.dispose()
    lot?.dispose()
  }, [lot])
  return lot && <primitive object={lot} />
}

export interface DecorProps {
  semaine: number
  /** Hauteur du soleil à l'heure affichée, entre 0 et 1. */
  soleil: number
  /** Nombre de ciels entre l'hiver et l'été ; le film en demande davantage. */
  ciels?: number
  /** Côté des textures peintes, en points : 1024 pour le film, 512 pour la visite. */
  points?: number
}

export function Decor({ semaine, soleil, ciels = 4, points = 1024 }: DecorProps) {
  const hiver = Math.round((1 - lisse(0.3, 0.72, soleil)) * ciels) / ciels
  const { saison } = saisonArbre(semaine)
  const scene = useThree((s) => s.scene)
  // La brume de la scène s'arrête à 400 m : ici, le pays va plus loin.
  React.useLayoutEffect(() => {
    if (!(scene.fog instanceof THREE.Fog)) return
    scene.fog.color.set("#dbe9ef").lerp(new THREE.Color("#ece9e0"), hiver)
    scene.fog.near = 120
    scene.fog.far = 1150
  })
  React.useEffect(() => effacerPeintes, [])
  return (
    <group>
      <Ciel hiver={hiver} points={points} />
      <Coteaux semaine={semaine} points={points} />
      <Arbres saison={saison} />
    </group>
  )
}
