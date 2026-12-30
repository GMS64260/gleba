import * as React from "react"
import { useLoader, useThree } from "@react-three/fiber"
import * as THREE from "three"
import { matierePrairie, pre } from "./prairie"
import { usePhotosHerbe } from "./Sol"
import { Ressource } from "./Ressource"
import { AIR, appareilLeger, atmosphere, BRUME, CIEL } from "./voute"

const TOUR = Math.PI * 2

/** Rayon du jardin, au-delà duquel le pays commence. */
const bord = (size: number) => size * 0.72 + 38

/** Pli de terrain, sans dimension : somme d'ondes entières, qui se referme sur le tour. */
const onde = (a: number, k: number, phase: number) => Math.sin(k * a + phase)

/** Altitude du pays en mètres. Plat autour du jardin, coteaux doux au-delà. */
function altitude(a: number, r: number, depart: number) {
  const d = r - depart
  const montee = Math.min(1, Math.max(0, d / 900))
  const plis = 0.52 + 0.2 * onde(a, 2, 0.7) + 0.17 * onde(a, 3, 2.1 + d / 700) + 0.11 * onde(a, 7, d / 260)
  const proche = Math.min(1, Math.max(0, d / 120))
  return -0.7 + 1.1 * proche + (3.2 * onde(a, 5, d / 95) + 2.4 * onde(a, 3, 1 + d / 60)) * Math.min(1, Math.max(0, (d - 40) / 220)) * 0.6
    + 92 * montee ** 1.5 * plis
}

function terrain(size: number) {
  const depart = bord(size), secteurs = 168, rangs = 46
  const positions: number[] = [], indices: number[] = []
  for (let j = 0; j <= rangs; j++) {
    const r = depart - 6 + 2700 * (j / rangs) ** 2.6
    for (let i = 0; i <= secteurs; i++) {
      const a = (i % secteurs) * TOUR / secteurs
      positions.push(r * Math.cos(a), altitude(a, r, depart), r * Math.sin(a))
      if (j && i) {
        const u = j * (secteurs + 1) + i
        indices.push(u - secteurs - 2, u, u - 1, u - secteurs - 2, u - secteurs - 1, u)
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  // La photo se lit en coordonnées du monde ; la carte de relief attend quand même des UV.
  g.setAttribute("uv", new THREE.Float32BufferAttribute(positions.filter((_, i) => i % 3 !== 1).map(v => v / 1.4), 2))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

/** Longueur d'une photo de lisière, en hauteurs d'arbre. */
const LONGUEUR = 14.4

interface Rideau { distance: number; hauteur: number; graine: number; ouvert: number }

/** Du bosquet voisin aux haies du coteau. `ouvert` : part des trouées qui laissent voir plus loin. */
const RIDEAUX: Rideau[] = [
  { distance: 780, hauteur: 15, graine: 5.1, ouvert: 0.15 },
  { distance: 470, hauteur: 15, graine: 1.7, ouvert: 0.3 },
  { distance: 265, hauteur: 16, graine: 3.9, ouvert: 0.36 },
  { distance: 128, hauteur: 17, graine: 0.4, ouvert: 0.4 },
  { distance: 58, hauteur: 16, graine: 2.6, ouvert: 0.5 },
  { distance: 44, hauteur: 15, graine: 4.4, ouvert: 0.62 },
]

/** Bandes d'arbres photographiés, debout sur le relief, de la plus lointaine à la plus proche. */
function rideaux(size: number) {
  const depart = bord(size)
  const positions: number[] = [], normales: number[] = [], uv: number[] = [], pieds: number[] = [], indices: number[] = []
  for (const { distance, hauteur, graine, ouvert } of RIDEAUX) {
    const rayon = depart + distance
    const pans = 220
    const tours = Math.max(1, Math.round(TOUR * rayon / (hauteur * LONGUEUR)))
    const s = positions.length / 3
    for (let i = 0; i <= pans; i++) {
      const a = (i % pans) * TOUR / pans
      const r = rayon * (1 + 0.05 * onde(a, 3, graine) + 0.025 * onde(a, 8, graine * 3))
      // Une trouée s'ouvre en descendant peu à peu, comme une haie qui devient buisson.
      const creux = 0.5 + 0.28 * onde(a, 2, graine * 5) + 0.22 * onde(a, 5, graine * 2)
      const plein = THREE.MathUtils.smoothstep(creux, ouvert - 0.2, ouvert + 0.12)
      const h = hauteur * (0.02 + 0.98 * plein) * (0.88 + 0.12 * onde(a, 4, graine * 7))
      const x = r * Math.cos(a), z = r * Math.sin(a), y = altitude(a, r, depart) - 0.25 - 0.4 * (1 - plein)
      for (const v of [0, 1]) {
        positions.push(x, y + v * h, z)
        normales.push(-Math.cos(a), 0, -Math.sin(a))
        uv.push((graine % 2 < 1 ? 1 : -1) * (i / pans * tours + graine), v)
        pieds.push(x, y, z)
      }
      if (i) indices.push(s + 2 * i - 2, s + 2 * i, s + 2 * i - 1, s + 2 * i - 1, s + 2 * i, s + 2 * i + 1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normales, 3))
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(indices)
  return g
}

const SOMMET = /* glsl */`
#include <common>
varying vec2 vUv;
varying vec3 vVersPoint;
varying vec3 vVersJardin;
varying vec3 vBrume;
${CIEL}${BRUME}
void main() {
	vUv = uv;
	vec4 monde = modelMatrix * vec4( position, 1.0 );
	vVersPoint = monde.xyz - cameraPosition;
	vBrume = brumeVers( vVersPoint );
	vVersJardin = normal;
	gl_Position = projectionMatrix * viewMatrix * monde;
}
`

const FRAGMENT = /* glsl */`
#include <common>
#include <dithering_pars_fragment>
uniform sampler2D uArbres;
uniform vec3 uPlein, uVoute, uTeinte, uCielSoleil;
varying vec2 vUv;
varying vec3 vVersPoint;
varying vec3 vVersJardin;
varying vec3 vBrume;
${AIR}
void main() {
	vec4 photo = texture2D( uArbres, vUv );
	if ( photo.a < 0.01 ) discard;
	vec3 couleur = photo.rgb * uTeinte;
	// Un houppier est rond : sa face tournée vers le jardin, un peu vers le ciel.
	// La clarté de la photo dit quelles feuilles sortent de la masse.
	float relief = clamp( dot( photo.rgb, vec3( 3.5, 7.0, 1.5 ) ), 0.0, 1.0 );
	vec3 n = normalize( vVersJardin + vec3( 0.0, 0.35 + 0.5 * relief, 0.0 ) );
	float face = dot( n, uCielSoleil );
	float jour = smoothstep( - 0.25, 1.0, face ) * ( 0.75 + 0.75 * relief );
	// À contre-jour, seules les feuilles minces du bord laissent passer la lumière.
	float travers = max( 0.0, - dot( normalize( vVersJardin ), uCielSoleil ) ) * ( 1.0 - photo.a * 0.75 ) * 1.2;
	couleur *= uPlein * ( 0.95 * jour + travers ) + uVoute * ( 0.55 + 0.45 * vUv.y + 0.35 * relief );
	gl_FragColor = vec4( mix( couleur, vBrume, epaisseurAir( length( vVersPoint ) ) ), photo.a );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <dithering_fragment>
}
`

/** Photo de lisière et teinte par saison : les jeunes feuilles sont plus claires et plus jaunes. */
const PHOTOS = ["hiver", "hiver", "ete", "ete", "ete", "ete", "automne"]
const TEINTES = [[1, 1, 1], [1.05, 1.02, 0.95], [1.4, 1.5, 0.95], [1.15, 1.25, 0.9], [1, 1, 1], [1.06, 1, 0.92], [1, 1, 1]]

function Lisiere({ size, saison }: { size: number; saison: number }) {
  const scene = useThree(s => s.scene)
  const photo = useLoader(THREE.TextureLoader, `/models/ciel/lisiere-${PHOTOS[saison] ?? "ete"}.webp`)
  const geo = React.useMemo(() => rideaux(size), [size])
  const matiere = React.useMemo(() => {
    photo.colorSpace = THREE.SRGBColorSpace
    photo.wrapS = THREE.RepeatWrapping
    photo.anisotropy = 4
    const { uCielDiffus, uCielMie, uCielSoleil, uPlein, uVoute } = atmosphere(scene)
    return new THREE.ShaderMaterial({
      uniforms: { uCielDiffus, uCielMie, uCielSoleil, uPlein, uVoute, uArbres: { value: photo }, uTeinte: { value: new THREE.Vector3(...TEINTES[saison] ?? [1, 1, 1]) } },
      vertexShader: SOMMET, fragmentShader: FRAGMENT,
      side: THREE.DoubleSide, transparent: true, depthWrite: false, dithering: true, forceSinglePass: true,
    })
  }, [photo, scene, saison])
  React.useEffect(() => () => geo.dispose(), [geo])
  React.useEffect(() => () => matiere.dispose(), [matiere])
  // Une seule saison sur la carte graphique : l'image reste en cache et y retourne au besoin.
  React.useEffect(() => () => photo.dispose(), [photo])
  return <mesh geometry={geo} material={matiere} renderOrder={-10} frustumCulled={false} />
}

function Coteaux({ geo }: { geo: THREE.BufferGeometry }) {
  const scene = useThree(s => s.scene)
  const photos = usePhotosHerbe()
  const leger = useThree(s => appareilLeger(s.gl, s.size.width, s.size.height))
  const matiere = React.useMemo(() => matierePrairie(atmosphere(scene), pre(scene), leger, photos), [scene, leger, photos])
  React.useEffect(() => () => matiere.dispose(), [matiere])
  return <mesh geometry={geo} material={matiere} />
}

/** Le pays autour du jardin : prés vallonnés, bosquets et haies, en mètres. */
export function Paysage({ size, saison }: { size: number; saison: number }) {
  const geo = React.useMemo(() => terrain(size), [size])
  React.useEffect(() => () => geo.dispose(), [geo])
  const scene = useThree(s => s.scene)
  React.useLayoutEffect(() => {
    const { uLisiere } = atmosphere(scene)
    uLisiere.value = 13 / (bord(size) + 60)
    return () => { uLisiere.value = 0 }
  }, [scene, size])
  return (
    <>
      <Ressource fallback={null}><Coteaux geo={geo} /></Ressource>
      <Ressource fallback={null}><Lisiere size={size} saison={saison} /></Ressource>
    </>
  )
}
