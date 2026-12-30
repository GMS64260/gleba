import * as React from "react"
import { useLoader, useThree } from "@react-three/fiber"
import * as THREE from "three"
import { Ressource } from "./Ressource"
import { METRES_TERRE, terreUnie, useTerreEau, type AspectTerre } from "./TerreEau"
import { rnd } from "./procedural"
import { matierePrairie, poserSaison, pre, type PhotosHerbe } from "./prairie"
import { appareilLeger, atmosphere } from "./voute"
import type { GltfInstance } from "./GltfModels"

const metres = { herbe: 1.4, terre: METRES_TERRE, bois: 2, gravier: 1.5 }
type Matiere = keyof typeof metres

interface SurfaceProps {
  nom: Matiere
  couleur?: string
  relief?: number
  nuances?: boolean
}

const teintes = { herbe: "#667a45", terre: "#57493b", bois: "#88633e", gravier: "#beb5a4" }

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
  return <meshStandardMaterial map={map} normalMap={normal} normalScale={[relief, relief]} color={couleur} roughness={0.96} envMapIntensity={0.4} vertexColors={nuances} />
}

function metrique(geo: THREE.BufferGeometry, largeur: number, longueur: number, decalage = 0) {
  const uv = geo.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * largeur + decalage, uv.getY(i) * longueur)
  return geo
}

/** Photos de l'herbe, communes au jardin et aux coteaux : chargées une fois. */
export function usePhotosHerbe() {
  const [herbe, normales, sec] = useLoader(THREE.TextureLoader, [
    "/models/terrain/herbe-diff.jpg", "/models/terrain/herbe-nor.jpg", "/models/terrain/sec-diff.jpg",
  ])
  return React.useMemo(() => {
    herbe.colorSpace = sec.colorSpace = THREE.SRGBColorSpace
    for (const t of [herbe, normales, sec]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.anisotropy = 8
    }
    return { herbe, normales, sec }
  }, [herbe, normales, sec])
}

function Herbage({ geo, photos, jardin }: { geo: THREE.BufferGeometry; photos?: PhotosHerbe; jardin: number }) {
  const scene = useThree(s => s.scene)
  const leger = useThree(s => appareilLeger(s.gl, s.size.width, s.size.height))
  const matiere = React.useMemo(() => matierePrairie(atmosphere(scene), pre(scene), leger, photos, jardin), [scene, leger, photos, jardin])
  React.useEffect(() => () => matiere.dispose(), [matiere])
  return <mesh geometry={geo} material={matiere} position={[0, -0.005, 0]} receiveShadow />
}

function HerbagePhotographie(props: { geo: THREE.BufferGeometry; jardin: number }) {
  return <Herbage {...props} photos={usePhotosHerbe()} />
}

/** Le pré, jusqu'à se perdre dans la brume. Les coteaux du paysage prennent le relais quand il y en a un. */
export function Prairie({ size, saison, horizon }: { size: number; saison: number; horizon: boolean }) {
  const scene = useThree(s => s.scene)
  const invalidate = useThree(s => s.invalidate)
  React.useLayoutEffect(() => {
    poserSaison(pre(scene), saison)
    invalidate()
  }, [scene, saison, invalidate])
  React.useEffect(() => () => pre(scene).uBruit.value.dispose(), [scene])
  const geo = React.useMemo(() => {
    // Des couronnes de plus en plus larges : de petites mailles là où tombent les ombres.
    const g = new THREE.RingGeometry(0, 1, 72, 14).rotateX(-Math.PI / 2)
    const pos = g.attributes.position, uv = g.attributes.uv
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i), pos.getZ(i))
      const k = r ? (size * 1.2 * r + 2900 * r ** 6) / r : 0
      pos.setXYZ(i, pos.getX(i) * k, 0, pos.getZ(i) * k)
      uv.setXY(i, pos.getX(i) / metres.herbe, pos.getZ(i) / metres.herbe)
    }
    return g
  }, [size])
  React.useEffect(() => () => geo.dispose(), [geo])
  const jardin = horizon ? size : 0
  return <Ressource fallback={<Herbage geo={geo} jardin={jardin} />}><HerbagePhotographie geo={geo} jardin={jardin} /></Ressource>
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

/** Bruit lissé à une dimension, entre -1 et 1 : ondulation du bord d'une planche. */
function ondule(v: number, graine: number) {
  const i = Math.floor(v), t = v - i, u = t * t * (3 - 2 * t)
  return 2 * (rnd(graine + i) * (1 - u) + rnd(graine + i + 1) * u) - 1
}

/** Terre bombée aux bords irréguliers, sans ses plants. */
export function terreNue(l: number, p: number, graine: number) {
  const nx = Math.min(64, Math.max(8, Math.ceil(l * 20)))
  const nz = Math.min(240, Math.max(8, Math.ceil(p * 18)))
  const geo = new THREE.PlaneGeometry(l, p, nx, nz)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position, uv = geo.attributes.uv
  const tons = new Float32Array(pos.count * 3)
  // Talus que la bêche a tassé : arrondi en haut, étalé au pied, jamais tiré au cordeau.
  const talus = Math.min(0.24, l * 0.26, p * 0.26)
  const ecart = Math.min(0.075, l * 0.06, p * 0.06)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i)
    const bruit = rnd(graine + i)
    const bordX = l / 2 - Math.abs(x), bordZ = p / 2 - Math.abs(z)
    const t = Math.max(0, 1 - Math.min(bordX, bordZ) / talus)
    const pente = t * t * (3 - 2 * t)
    const mottes = 0.014 * ondule(x * 2.7 + 40, graine) * ondule(z * 2.3 + 90, graine + 5) + (bruit - 0.5) * 0.011
    const y = SOL * (1 - pente) - 0.022 * pente + mottes * (1 - 0.6 * pente)
    const versX = Math.sign(x) * ecart * Math.max(0, 1 - bordX / talus) * (0.65 * ondule(z * 2.1, graine + 11) + 0.35 * ondule(z * 7.3, graine + 23))
    const versZ = Math.sign(z) * ecart * Math.max(0, 1 - bordZ / talus) * (0.65 * ondule(x * 2.1, graine + 31) + 0.35 * ondule(x * 7.3, graine + 43))
    const fx = x + versX + (bruit - 0.5) * Math.min(0.04, l / nx), fz = z + versZ + (rnd(i) - 0.5) * Math.min(0.04, p / nz)
    pos.setXYZ(i, fx, y, fz)
    // La photo suit le sommet déplacé : lue sur la grille d'origine, elle s'étirait d'une facette à l'autre.
    uv.setXY(i, fx + rnd(graine) * METRES_TERRE, fz)
    const v = (0.86 + 0.24 * bruit) * (1 - 0.34 * t * t)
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
  const unie = (
    <mesh geometry={geo} castShadow receiveShadow>
      <meshStandardMaterial {...terreUnie(aspect ?? { secheresse: 0, humidite: 0 })} vertexColors />
    </mesh>
  )
  return <Ressource fallback={unie}><TerrePhotographiee geometrie={geo} aspect={aspect} /></Ressource>
}

function TerrePhotographiee({ geometrie, aspect }: { geometrie: THREE.BufferGeometry; aspect?: AspectTerre | null }) {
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
      g.attributes.uv.setXY(i, x + rive * ondulation, y + rive * ondulation)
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
