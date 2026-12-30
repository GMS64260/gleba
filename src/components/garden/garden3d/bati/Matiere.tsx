import * as React from "react"
import { useLoader, useThree } from "@react-three/fiber"
import * as THREE from "three"
import { Ressource } from "../Ressource"
import { METRES_TERRE } from "../TerreEau"
import { Surface } from "../Sol"
import { appareilLeger } from "../voute"
import { PHOTOS, estPhoto, type NomMatiere, type NomPhoto } from "./matieres"
import { cleParoi, refleter, type Reglages } from "./paroi"
import { BLANCHE, PLATE, PLEINE, PLEINES, REDUITES } from "./photos"

type Programme = Parameters<THREE.Material["onBeforeCompile"]>[0]

/*
 * Chaque programme coûte un arrêt à la première image, surtout sur un téléphone.
 * Trois suffisent ici : les photos et le métal, les parois claires, l'herbe avec
 * les teintes de secours.
 */

const useLeger = () => useThree(s => appareilLeger(s.gl, s.size.width, s.size.height))

/** Grandes taches prises dans la photo elle-même : un long mur ne montre plus de motif répété. */
const varier = (force: number) => (shader: Programme) => {
  shader.uniforms.uTaches = { value: force }
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <map_pars_fragment>", "#include <map_pars_fragment>\nuniform float uTaches;")
    .replace("#include <map_fragment>", /* glsl */`#include <map_fragment>
    // Le dernier niveau de la photo est sa couleur moyenne.
    float ample = texture2D( map, vMapUv * 0.173 + vec2( 0.37, 0.11 ), 3.0 ).g / max( 0.02, textureLod( map, vMapUv, 12.0 ).g );
    diffuseColor.rgb *= clamp( mix( 1.0, ample, uTaches ), 0.62, 1.45 );`)
}
const VARIER = { mur: varier(0.6), uni: varier(0) }
const cleVarier = () => "bati-photo"

function reglerTexture(t: THREE.Texture, leger: boolean, couleur = false) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = leger ? 4 : 8
  if (couleur) t.colorSpace = THREE.SRGBColorSpace
}

/** Un métal ne vaut que par ses reflets : sans eux (téléphone), il se rend comme une peinture claire. */
function Metal({ metal, rugosite, map = BLANCHE, arm = PLEINE }: { metal: number; rugosite: number; map?: THREE.Texture; arm?: THREE.Texture }) {
  const leger = useLeger()
  return <meshStandardMaterial vertexColors map={map} normalMap={PLATE} roughnessMap={arm} metalnessMap={arm} aoMap={PLEINE}
    metalness={leger ? 0 : metal} roughness={rugosite} onBeforeCompile={VARIER.uni} customProgramCacheKey={cleVarier} />
}

const urls = (nom: NomPhoto) => ["diff", ...(PHOTOS[nom].relief ? ["nor"] : []), "arm"].map(s => `/models/bati/${nom}-${s}.webp`)

function Photo({ nom }: { nom: NomPhoto }) {
  const leger = useLeger()
  const cartes = useLoader(leger ? REDUITES : PLEINES, urls(nom)), { relief } = PHOTOS[nom]
  React.useLayoutEffect(() => cartes.forEach((t, i) => reglerTexture(t, leger, i === 0)), [cartes, leger])
  const pente = React.useMemo(() => new THREE.Vector2(relief, relief), [relief])
  const map = cartes[0], arm = cartes[cartes.length - 1]
  if (nom === "tole") return <Metal map={map} arm={arm} metal={0.38} rugosite={1} />
  const mur = nom === "pierre" || nom === "seche" || nom === "enduit"
  return <meshStandardMaterial vertexColors map={map} normalMap={cartes[1]} normalScale={pente} roughnessMap={arm} metalnessMap={arm} aoMap={arm}
    roughness={1} metalness={0} aoMapIntensity={mur ? 0.55 : 0.9} onBeforeCompile={mur ? VARIER.mur : VARIER.uni} customProgramCacheKey={cleVarier} />
}

/** Sans photo, la teinte moyenne et les nuances des pièces suffisent à lire l'ouvrage. */
function Unie({ nom }: { nom: NomPhoto }) {
  const couleur = React.useMemo(() => new THREE.Color(...PHOTOS[nom].moyenne), [nom])
  return <meshLambertMaterial vertexColors color={couleur} side={THREE.DoubleSide} />
}

const PAROIS = {
  vitrage: { miroir: 1, eclat: 6, traverse: 0, plis: 0, voile: 0.1 },
  verre: { miroir: 1.1, eclat: 6, traverse: 0, plis: 0, voile: 0, piece: true },
  film: { miroir: 1.1, eclat: 0.5, traverse: 0.6, plis: 1.2, voile: 0.4 },
} satisfies Record<string, Reglages>
const SPECULAIRE = new THREE.Color(0.04, 0.04, 0.04), PLI = new THREE.Vector2(0.5, 0.5)

/** Verre, vitre ou film : la même matière, qui reflète le vrai ciel de la scène. */
function Paroi({ nom, plis = PLATE }: { nom: keyof typeof PAROIS; plis?: THREE.Texture }) {
  const scene = useThree(s => s.scene)
  const regler = React.useMemo(() => refleter(scene, PAROIS[nom]), [scene, nom])
  const vitre = nom === "verre"
  return <meshPhongMaterial vertexColors specular={SPECULAIRE} shininess={nom === "film" ? 46 : 900} normalMap={plis} normalScale={PLI} side={THREE.DoubleSide} forceSinglePass fog={false}
    // Une vitre de bâtiment est opaque et se dessine avec les murs ; sans mélange, elle garde le même programme.
    transparent={!vitre} depthWrite={vitre} blending={vitre ? THREE.NoBlending : THREE.NormalBlending} premultipliedAlpha
    onBeforeCompile={regler} customProgramCacheKey={cleParoi} />
}

function Film() {
  const leger = useLeger(), plis = useLoader(PLEINES, "/models/bati/film-nor.webp")
  React.useLayoutEffect(() => reglerTexture(plis, leger), [plis, leger])
  return <Paroi nom="film" plis={plis} />
}

/**
 * Ombre légère d'une paroi claire : la carte d'ombre n'en garde que quelques
 * points sur neuf. Le filtre de trois points de côté les fond en une demi-teinte
 * unie, sans trame visible.
 */
const voiler = (neuviemes: number) => (shader: Programme) => {
  shader.uniforms.uGarde = { value: neuviemes - 0.5 }
  shader.fragmentShader = "uniform float uGarde;\n" + shader.fragmentShader.replace("void main() {", /* glsl */`void main() {
    vec2 trame = mod( floor( gl_FragCoord.xy ), 3.0 );
    if ( trame.x + 3.0 * trame.y > uGarde ) discard;`)
}
const VOILES = { film: voiler(4), vitrage: voiler(1) }
const cleVoile = () => "bati-voile"

export function Ombre({ nom }: { nom: NomMatiere }) {
  if (nom !== "film" && nom !== "vitrage") return null
  return <meshDepthMaterial attach="customDepthMaterial" depthPacking={THREE.RGBADepthPacking} onBeforeCompile={VOILES[nom]} customProgramCacheKey={cleVoile} />
}

function Sol() {
  // Mêmes adresses que les planches : la photo de terre n'est ni rechargée ni dupliquée.
  const [photo] = useLoader(THREE.TextureLoader, ["/models/terrain/terre-diff.jpg", "/models/terrain/terre-nor.jpg"])
  React.useLayoutEffect(() => {
    photo.colorSpace = THREE.SRGBColorSpace
    photo.wrapS = photo.wrapT = THREE.RepeatWrapping
    photo.repeat.setScalar(1 / METRES_TERRE)
  }, [photo])
  return <meshStandardMaterial map={photo} vertexColors transparent depthWrite={false} roughness={1} />
}

/** De loin, un fil plus fin qu'un pixel s'effacerait : on garde la clôture lisible. */
function epaissir(shader: Programme) {
  shader.fragmentShader = shader.fragmentShader.replace("#include <alphamap_fragment>", "#include <alphamap_fragment>\n\tdiffuseColor.a = min( 1.0, diffuseColor.a * 2.4 );")
}
const cleEpaissir = () => "bati-grillage"

function Grillage() {
  const leger = useLeger(), mailles = useLoader(PLEINES, "/models/bati/grillage.webp")
  React.useLayoutEffect(() => {
    reglerTexture(mailles, leger)
    mailles.wrapT = THREE.ClampToEdgeWrapping
  }, [mailles, leger])
  return <meshLambertMaterial vertexColors alphaMap={mailles} transparent depthWrite={false} side={THREE.DoubleSide} forceSinglePass onBeforeCompile={epaissir} customProgramCacheKey={cleEpaissir} />
}

/** Rien à montrer sans sa photo : le reste de l'ouvrage se lit sans elle. */
const absente = <meshBasicMaterial visible={false} />

/** Matière d'un lot de l'atelier. Une photo absente laisse une teinte unie, jamais un trou. */
export function Matiere({ nom }: { nom: NomMatiere }) {
  if (estPhoto(nom)) return <Ressource key={nom} fallback={<Unie nom={nom} />}><Photo nom={nom} /></Ressource>
  switch (nom) {
    case "zinc": return <Metal metal={0.55} rugosite={0.42} />
    case "verre": return <Paroi nom="verre" />
    case "vitrage": return <Paroi nom="vitrage" />
    case "film": return <Ressource fallback={<Paroi nom="film" />}><Film /></Ressource>
    case "grillage": return <Ressource fallback={absente}><Grillage /></Ressource>
    case "sol": return <Ressource fallback={absente}><Sol /></Ressource>
    case "terre": return <Surface nom="terre" nuances />
    case "peint":
    case "herbe": return <meshLambertMaterial vertexColors side={THREE.DoubleSide} />
  }
}
