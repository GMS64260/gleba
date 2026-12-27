import * as React from "react"
import { useLoader, useThree } from "@react-three/fiber"
import * as THREE from "three"
import { Ressource } from "./Ressource"
import { METRES_TERRE, TEINTE_PLANCHE, terreUnie, useTerreEau, type AspectTerre } from "./TerreEau"
import { rnd } from "./procedural"
import type { GltfInstance } from "./GltfModels"

const metres = { herbe: 1.4, terre: METRES_TERRE, bois: 2, gravier: 1.5 }
type Matiere = keyof typeof metres

interface SurfaceProps {
  nom: Matiere
  couleur?: string
  relief?: number
  nuances?: boolean
}

const teintes = { herbe: "#667a45", terre: "#66432f", bois: "#88633e", gravier: "#beb5a4" }

export function Surface(props: SurfaceProps) {
  const repli = <meshStandardMaterial color={teintes[props.nom]} roughness={1} vertexColors={props.nuances} />
  return <Ressource key={props.nom} fallback={repli}><Texture {...props} /></Ressource>
}

/** Les UV comptent des mètres. Une texture partagée par matière quelle que soit la parcelle. */
function useTextures(nom: Matiere) {
  const [map, normal] = useLoader(THREE.TextureLoader, [
    `/models/terrain/${nom}-diff.jpg`, `/models/terrain/${nom}-nor.jpg`,
  ])
  React.useLayoutEffect(() => {
    map.colorSpace = THREE.SRGBColorSpace
    for (const texture of [map, normal]) {
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping
      texture.repeat.setScalar(1 / metres[nom])
      texture.anisotropy = 4
    }
  }, [map, normal, nom])
  return { map, normal }
}

function Texture({ nom, couleur = "white", relief = 1, nuances = false }: SurfaceProps) {
  const { map, normal } = useTextures(nom)
  return <meshStandardMaterial map={map} normalMap={normal} normalScale={[relief, relief]} color={couleur} roughness={0.96} vertexColors={nuances} />
}

function metrique(geo: THREE.BufferGeometry, largeur: number, longueur: number, decalage = 0) {
  const uv = geo.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * largeur + decalage, uv.getY(i) * longueur)
  return geo
}

export function Prairie({ size, saison }: { size: number; saison: number }) {
  const geo = React.useMemo(() => {
    const cote = Math.max(100, size * 12)
    const g = metrique(new THREE.PlaneGeometry(cote, cote, 120, 120), cote, cote)
    const tons = []
    const pos = g.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i)
      const ombre = Math.sin(x * 0.64 + y) * 0.05 + Math.sin(y * 0.64 - x * 0.3) * 0.08 + rnd(i) * 0.18
      const sec = Math.max(0, Math.sin(x * 1.74 + Math.sin(y)) * Math.cos(y * 0.83) + rnd(i + 1) - 0.8)
      tons.push(0.62 + ombre + sec * 0.29, 0.71 + ombre - sec * 0.14, 0.66 + ombre - sec * 0.16)
    }
    g.setAttribute("color", new THREE.Float32BufferAttribute(tons, 3))
    return g
  }, [size])
  React.useEffect(() => () => geo.dispose(), [geo])
  return (
    <mesh geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.005, 0]} receiveShadow>
      <Surface nom="herbe" couleur={saison < 2 ? "#e4cbbd" : saison === 6 ? "#ffdbab" : saison < 4 ? "#e6ffec" : "#fff3e1"} nuances relief={0.7} />
    </mesh>
  )
}

export const SOL = 0.095

interface TerreProps {
  l: number
  p: number
  graine: number
  plants: GltfInstance[]
  /** État d'eau du sol. Absent : terre fraîche ordinaire. */
  aspect?: AspectTerre | null
}

/** Terre bombée aux bords irréguliers, sans ses plants. */
export function terreNue(l: number, p: number, graine: number) {
  const nx = Math.min(64, Math.max(8, Math.ceil(l * 20)))
  const nz = Math.min(240, Math.max(8, Math.ceil(p * 18)))
  const geo = metrique(new THREE.PlaneGeometry(l, p, nx, nz), l, p, rnd(graine))
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position
  const tons = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i)
    const bruit = rnd(graine + i)
    const bord = Math.min(l / 2 - Math.abs(x), p / 2 - Math.abs(z))
    const talus = Math.max(0, 1 - bord / Math.min(0.155, l * 0.22, p * 0.22))
    const y = SOL - 0.115 * talus ** 2 + (bruit - 0.5) * 0.017
    pos.setXYZ(i, x + (bruit - 0.5) * Math.min(0.045, l / nx), y, z + (rnd(i) - 0.5) * Math.min(0.045, p / nz))
    const v = (0.84 + 0.27 * bruit) * (1 - 0.47 * talus)
    tons.fill(v, i * 3, i * 3 + 3)
  }
  geo.setAttribute("color", new THREE.BufferAttribute(tons.slice(), 3))
  geo.computeVertexNormals()
  return { geo, tons, l, p, nx, nz }
}

/** Occlusion diffuse au pied de chaque plant, reprise des tons nus. */
export function ombrerPieds({ geo, tons: nus, l, p, nx, nz }: ReturnType<typeof terreNue>, plants: readonly GltfInstance[]) {
  const pos = geo.attributes.position
  const couleur = geo.attributes.color
  const tons = couleur.array
  tons.set(nus)
  // Ne visiter que les sommets proches, même sur une planche très longue.
  for (const { x, z, size } of plants) {
    const r = Math.max(0.085, size * 0.6)
    const col = (v: number) => Math.round((v / l + 0.5) * nx)
    const row = (v: number) => Math.round((v / p + 0.5) * nz)
    for (let j = Math.max(0, row(z - r)); j <= Math.min(nz, row(z + r)); j++) {
      for (let k = Math.max(0, col(x - r)); k <= Math.min(nx, col(x + r)); k++) {
        const i = j * (nx + 1) + k
        const d = ((pos.getX(i) - x) ** 2 + (pos.getZ(i) - z) ** 2) / (r * r)
        const v = 1 - 0.62 * Math.max(0, 1 - d) ** 2
        for (let c = 0; c < 3; c++) tons[i * 3 + c] *= v
      }
    }
  }
  couleur.needsUpdate = true
}

/** À une autre date, seules les teintes au pied des plants changent : le relief, long à calculer, reste. */
export function Terre({ l, p, graine, plants, aspect }: TerreProps) {
  const invalidate = useThree(s => s.invalidate)
  const nue = React.useMemo(() => terreNue(l, p, graine), [l, p, graine])
  React.useLayoutEffect(() => {
    ombrerPieds(nue, plants)
    invalidate()
  }, [nue, plants, invalidate])
  const { geo } = nue
  React.useEffect(() => () => geo.dispose(), [geo])
  if (aspect) return <TerreVivante geometrie={geo} aspect={aspect} />
  return <mesh geometry={geo} castShadow receiveShadow><Surface nom="terre" couleur={TEINTE_PLANCHE} nuances /></mesh>
}

function TerreVivante({ geometrie, aspect }: { geometrie: THREE.BufferGeometry; aspect: AspectTerre }) {
  const unie = <mesh geometry={geometrie} castShadow receiveShadow><meshStandardMaterial {...terreUnie(aspect)} vertexColors /></mesh>
  return <Ressource fallback={unie}><TerrePhotographiee geometrie={geometrie} aspect={aspect} /></Ressource>
}

function TerrePhotographiee({ geometrie, aspect }: { geometrie: THREE.BufferGeometry; aspect: AspectTerre }) {
  const { map, normal } = useTextures("terre")
  return <mesh geometry={geometrie} material={useTerreEau(map, normal, aspect)} castShadow receiveShadow />
}

export function Allee({ l, p, couleur }: { l: number; p: number; couleur: string }) {
  const geo = React.useMemo(() => {
    const cols = Math.min(220, Math.max(6, Math.ceil(l * 12)))
    const rangs = Math.min(220, Math.max(6, Math.ceil(p * 12)))
    const g = metrique(new THREE.PlaneGeometry(l, p, cols, rangs), l, p)
    const pos = g.attributes.position
    const tons = []
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i)
      const bord = Math.min(l / 2 - Math.abs(x), p / 2 - Math.abs(y))
      const rive = Math.max(0, 1 - bord / 0.14)
      const v = 0.61 + 0.17 * rnd(i) - 0.27 * rive
      const ondulation = 0.056 * (rnd(i + 75) - 0.5) + 0.024 * Math.sin((x + y) * 1.65)
      pos.setXYZ(i, x + rive * ondulation, y + rive * ondulation, -0.035 * rive ** 2 + rnd(i + 3) * 0.008)
      tons.push(v, v * 0.9, v * 0.78)
    }
    g.setAttribute("color", new THREE.Float32BufferAttribute(tons, 3))
    g.computeVertexNormals()
    return g
  }, [l, p])
  React.useEffect(() => () => geo.dispose(), [geo])
  return (
    <mesh geometry={geo} position={[0, 0.025, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <Surface nom="gravier" couleur={couleur} nuances />
    </mesh>
  )
}

/** Brins au ras des talus. Un seul maillage par planche et une densité bornée. */
export function Lisiere({ l, p, graine }: { l: number; p: number; graine: number }) {
  const geo = React.useMemo(() => {
    const positions = [], tons = []
    const nb = Math.min(550, Math.ceil((l + p) * 75))
    for (let i = 0; i < nb; i++) {
      const seed = i * 19 + graine
      const cote = rnd(seed) < p / (l + p)
      const bord = (i % 2 ? 1 : -1) * ((cote ? l : p) / 2 + rnd(seed + 1) ** 2 * 0.16 - 0.02)
      const x = cote ? bord : (rnd(seed + 2) - 0.5) * l
      const z = cote ? (rnd(seed + 2) - 0.5) * p : bord
      const h = 0.027 + 0.06 * rnd(seed + 3)
      const v = 0.42 + rnd(seed + 4)
      for (let j = 0; j < 5; j++) {
        const a = i * 0.8 + j * 2.4
        const dx = Math.cos(a), dz = Math.sin(a)
        const r = 0.009 + 0.024 * rnd(seed + 5 + j)
        const b = h * (0.56 + rnd(seed + 10 + j) * 0.52)
        positions.push(
          x + dx * r - dz * 0.005, -0.006, z + dz * r + dx * 0.005,
          x + dx * r + dz * 0.005, -0.006, z + dz * r - dx * 0.005,
          x + dx * (r + 0.55 * b), b, z + dz * (r + 0.55 * b))
        tons.push(0.048, 0.067, 0.012, 0.055, 0.077, 0.014, 0.27 * v, 0.36 * v, 0.054 * v)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
    g.setAttribute("color", new THREE.Float32BufferAttribute(tons, 3))
    g.computeVertexNormals()
    return g
  }, [l, p, graine])
  React.useEffect(() => () => geo.dispose(), [geo])
  return (
    <mesh geometry={geo} receiveShadow>
      <meshLambertMaterial vertexColors side={THREE.DoubleSide} />
    </mesh>
  )
}
