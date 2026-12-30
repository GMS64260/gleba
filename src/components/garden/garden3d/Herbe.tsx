import * as React from "react"
import { useFrame, useThree } from "@react-three/fiber"
import * as THREE from "three"
import { ecartEmprise, emprises, type Emprise } from "./emprises"
import { LUMIERE_HERBE, NUANCES, pre } from "./prairie"
import { rnd } from "./procedural"
import type { Garden3DData, Garden3DFond } from "./types"
import { appareilLeger } from "./voute"

/** Côté d'une parcelle d'herbe semée d'un bloc, en mètres. */
const COTE = 1.6
/** Au-delà, un brin est plus fin qu'un point de l'écran : la photo du sol suffit. */
const PORTEE = 38
/** Distance où les touffes fournies laissent la place aux touffes simples. */
const PROCHE = 8

interface Rang {
  /** Touffes d'une parcelle à pleine densité. */
  semis: number
  brins: number
  /** Brin recourbé en trois facettes, ou simple triangle. */
  courbe: boolean
  /** Touffes dessinées au plus, sur un ordinateur puis sur un téléphone. */
  budget: [number, number]
}
const RANGS: Rang[] = [
  { semis: 210, brins: 14, courbe: true, budget: [4600, 1300] },
  { semis: 96, brins: 6, courbe: false, budget: [11000, 2600] },
]

/** Une touffe et sa fleur, repliée quand elle ne sert pas. */
function touffe({ brins: nb, courbe }: Rang) {
  const positions: number[] = [], brins: number[] = [], indices: number[] = []
  for (let i = 0; i < nb; i++) {
    const a = i * 2.4 + rnd(i), r = (courbe ? 0.085 : 0.12) * Math.sqrt((i + 0.5) / nb)
    const cap = a + (rnd(i + 40) - 0.5) * 2.4
    const pli = 0.2 + 0.8 * rnd(i + 80), long = 0.5 + 0.5 * rnd(i + 120)
    const s = positions.length / 3
    // x et z : pied du brin ; y : hauteur le long du brin. Le bord est dans aBrin.w.
    for (const [t, cote] of courbe ? [[0, -1], [0, 1], [0.5, -1], [0.5, 1], [1, 0]] : [[0, -1], [0, 1], [1, 0]]) {
      positions.push(r * Math.cos(a), t, r * Math.sin(a))
      brins.push(cap, pli, long, cote)
    }
    if (courbe) indices.push(s, s + 1, s + 2, s + 2, s + 1, s + 3, s + 2, s + 3, s + 4)
    else indices.push(s, s + 1, s + 2)
  }
  const s = positions.length / 3, petales = courbe ? 7 : 4
  for (let k = 0; k <= petales; k++) {
    positions.push(0, 2, 0)
    brins.push(k * Math.PI * 2 / petales, k ? 1 : 0, 1, 0)
    if (k) indices.push(s, s + 1 + k % petales, s + k)
  }
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute("aBrin", new THREE.Float32BufferAttribute(brins, 4))
  g.setIndex(indices)
  return g
}

const SOMMET = /* glsl */`
attribute vec4 aBrin;
attribute vec4 aPlace;
uniform float uPixel;
uniform float uFleurs;
varying vec3 vTeinteBrin;
${NUANCES}
`

const FORME = /* glsl */`
float hasard = fract( aPlace.w * 7.31 );
float ct = cos( aPlace.w ), st = sin( aPlace.w );
mat2 tourne = mat2( ct, st, - st, ct );
vec2 pied = aPlace.xy + tourne * position.xz * ( 0.7 + 0.5 * aPlace.z );
vec4 nuanceBrin = nuancer( pied );
float t = min( position.y, 1.0 );
float cap = aBrin.x + aPlace.w;
vec2 vers = vec2( cos( cap ), sin( cap ) );
float haut = aBrin.z * aPlace.z * 0.135;
float penche = aBrin.y;
vec3 transformed = vec3( pied.x, haut * t * ( 1.0 - 0.42 * penche * t ) - 0.008, pied.y );
transformed.xz += vers * haut * penche * t * t * 0.9;
// De loin, un brin ne descend jamais sous la largeur d'un point : il scintillerait.
float loin = distance( cameraPosition, transformed );
float large = max( 0.0026 * ( 0.75 + 0.5 * aPlace.z ), 0.5 * uPixel * loin ) * ( 1.0 - 0.45 * t );
transformed.xz += vec2( - vers.y, vers.x ) * aBrin.w * large;
float alea = fract( hasard * 13.7 + aBrin.z * 5.1 );
vec3 sec = uPaille * 1.25;
vTeinteBrin = mix( nuanceBrin.rgb, sec, step( 0.955 - 0.5 * nuanceBrin.a, alea ) * 0.75 );
// Le cœur de la touffe reste à l'ombre, les pointes prennent le jour.
vTeinteBrin *= ( 0.30 + 1.12 * t ) * ( 0.78 + 0.5 * fract( alea * 9.1 ) );
vTeinteBrin.r *= 1.0 + 0.12 * t;
if ( position.y > 1.5 ) {
	// Pâquerettes et pissenlits, par taches et seulement en saison.
	float eclot = step( 1.0 - uFleurs * smoothstep( 0.62, 0.85, texture2D( uBruit, pied / 9.7 ).b ), hasard );
	float cap2 = aBrin.x + aPlace.w;
	transformed = vec3( pied.x, 0.045 + 0.06 * aPlace.z, pied.y );
	transformed += vec3( cos( cap2 ), 0.25, sin( cap2 ) ) * aBrin.y * eclot * max( 0.0095, 0.5 * uPixel * loin ) * step( 0.2, aPlace.z );
	if ( eclot < 0.5 ) transformed.y = - 1.0;
	bool jaune = fract( hasard * 31.0 ) > 0.62;
	vTeinteBrin = jaune ? vec3( 0.70, 0.42, 0.015 ) : mix( vec3( 0.62, 0.40, 0.03 ), vec3( 0.72, 0.72, 0.68 ), aBrin.y );
}
`

const NORMALE = /* glsl */`
float capN = aBrin.x + aPlace.w;
vec3 objectNormal = normalize( vec3( 0.0, 1.0, 0.0 ) + 0.55 * position.y * vec3( - cos( capN ), 0.0, - sin( capN ) ) * step( position.y, 1.5 ) );
`

function matiereBrins(p: ReturnType<typeof pre>, pixel: { value: number }, fleurs: { value: number }) {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide })
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, p, { uPixel: pixel, uFleurs: fleurs })
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>" + SOMMET)
      .replace("#include <beginnormal_vertex>", NORMALE)
      .replace("#include <begin_vertex>", FORME)
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTeinteBrin;")
      .replace("#include <color_fragment>", "diffuseColor.rgb = vTeinteBrin;")
      // Les deux faces d'un brin reçoivent la même lumière : pas de normale retournée.
      .replace("#include <normal_fragment_begin>", "vec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;")
      .replace("#include <lights_lambert_pars_fragment>", "#include <lights_lambert_pars_fragment>" + LUMIERE_HERBE)
  }
  m.customProgramCacheKey = () => "brins"
  return m
}

/** Suite pseudo-aléatoire rapide : une parcelle en consomme un millier. */
function suite(graine: number) {
  let n = graine | 0
  return () => {
    n = (n + 0x6d2b79f5) | 0
    let t = Math.imul(n ^ (n >>> 15), 1 | n)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Touffes d'une parcelle, de la plus à la moins prioritaire : x, z, taille, angle, rang. */
export function semer(i: number, j: number, places: readonly Emprise[], semis: number) {
  const x0 = i * COTE, z0 = j * COTE, milieu = COTE / 2
  const proches = places.filter(e => Math.hypot(e.x - x0 - milieu, e.z - z0 - milieu) < Math.hypot(e.l, e.p) + COTE)
  const alea = suite(Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ semis)
  const touffes: number[][] = []
  for (let k = 0; k < semis; k++) {
    const x = x0 + COTE * alea(), z = z0 + COTE * alea(), h = alea(), angle = alea() * Math.PI * 2
    let bord = 9
    let dedans = false
    for (const e of proches) {
      const d = ecartEmprise(e, x, z)
      if (d < 0.015 && !e.ouverte) { dedans = true; break }
      bord = Math.min(bord, Math.abs(d))
    }
    if (dedans) continue
    // La tondeuse ne passe pas au ras des planches et des clôtures.
    const rive = Math.max(0, 1 - bord / 0.22)
    touffes.push([x, z, (0.5 + 0.55 * h * h) * (1 + 0.6 * rive), angle, (k + 0.5) / semis / (1 + 1.8 * rive)])
  }
  return Float32Array.from(touffes.sort((a, b) => a[4] - b[4]).flat())
}

interface HerbeProps {
  data: Garden3DData
  fond?: Garden3DFond | null
  cx: number
  cz: number
  saison: number
}

/**
 * Brins d'herbe dressés devant la caméra. Les touffes ont une place fixe dans le
 * pré : seules changent celles que l'on dessine, de moins en moins serrées au loin.
 */
export function Herbe({ data, fond, cx, cz, saison }: HerbeProps) {
  const scene = useThree(s => s.scene)
  const hauteurEcran = useThree(s => s.size.height * s.viewport.dpr)
  const leger = useThree(s => appareilLeger(s.gl, s.size.width, s.size.height))
  // Chaque date refait les données : ne ressemer que si une emprise a bougé.
  const cle = JSON.stringify(emprises(data, fond, cx, cz))
  const parcelles = React.useMemo(() => ({ places: JSON.parse(cle) as Emprise[], semees: RANGS.map(() => new Map<string, Float32Array>()) }), [cle])

  const { bandes, matiere, pixel, fleurs } = React.useMemo(() => {
    const pixel = { value: 0.001 }, fleurs = { value: 0 }
    const bandes = RANGS.map(rang => {
      const geo = touffe(rang), budget = rang.budget[leger ? 1 : 0]
      const place = new THREE.InstancedBufferAttribute(new Float32Array(budget * 4), 4)
      place.setUsage(THREE.DynamicDrawUsage)
      geo.setAttribute("aPlace", place)
      geo.instanceCount = 0
      return { geo, place, budget, semis: rang.semis }
    })
    return { bandes, pixel, fleurs, matiere: matiereBrins(pre(scene), pixel, fleurs) }
  }, [scene, leger])
  React.useEffect(() => () => { bandes.forEach(b => b.geo.dispose()); matiere.dispose() }, [bandes, matiere])
  React.useLayoutEffect(() => { fleurs.value = [0, 0.04, 0.3, 0.26, 0.09, 0.04, 0][saison] ?? 0 }, [fleurs, saison])

  const vu = React.useRef({ parcelles: null as unknown, bandes: null as unknown, position: new THREE.Vector3(), direction: new THREE.Vector3() })
  useFrame(({ camera }) => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return
    const demi = Math.tan(camera.fov * Math.PI / 360)
    pixel.value = 2 * demi / hauteurEcran
    const direction = camera.getWorldDirection(new THREE.Vector3()), position = camera.position
    const v = vu.current
    const pas = 0.12 + 0.03 * position.y
    if (v.parcelles === parcelles && v.bandes === bandes && position.distanceToSquared(v.position) < pas * pas && direction.dot(v.direction) > 0.9992) return
    Object.assign(v, { parcelles, bandes })
    v.position.copy(position)
    v.direction.copy(direction)

    // Cône de vue, élargi pour couvrir le déplacement avant le prochain semis.
    const ouverture = Math.cos(Math.min(1.5, Math.atan(demi * Math.hypot(1, camera.aspect)) + 0.1))
    const choix = RANGS.map(() => ({ total: 0, cases: [] as { semee: Float32Array; part: number; taille: number }[] }))
    const n = Math.ceil(PORTEE / COTE), ci = Math.floor(position.x / COTE), cj = Math.floor(position.z / COTE)
    for (const semees of parcelles.semees) if (semees.size > 3000) semees.clear()
    for (let i = ci - n; i <= ci + n; i++) {
      for (let j = cj - n; j <= cj + n; j++) {
        const dx = (i + 0.5) * COTE - position.x, dz = (j + 0.5) * COTE - position.z
        const d = Math.hypot(dx, position.y, dz)
        if (d > PORTEE) continue
        const face = (dx * direction.x - position.y * direction.y + dz * direction.z) / d
        if (d > 2.6 && face < ouverture) continue
        const r = d < PROCHE ? 0 : 1
        const part = r ? Math.min(1, (13 / d) ** 1.3) : Math.min(1, (4.5 / d) ** 0.9)
        const cle = i + "/" + j
        let semee = parcelles.semees[r].get(cle)
        if (!semee) parcelles.semees[r].set(cle, semee = semer(i, j, parcelles.places, RANGS[r].semis))
        choix[r].cases.push({ semee, part, taille: 1 - THREE.MathUtils.smoothstep(d, PORTEE * 0.62, PORTEE) })
        choix[r].total += part * semee.length / 5
      }
    }
    bandes.forEach(({ geo, place, budget }, r) => {
      const k = Math.min(1, budget * 0.94 / Math.max(1, choix[r].total))
      const cases = place.array as Float32Array
      let m = 0
      for (const { semee, part, taille } of choix[r].cases) {
        const f = part * k
        for (let t = 0; t < semee.length && m < budget; t += 5) {
          const rang = semee[t + 4]
          if (rang >= f) break
          // La dernière touffe admise pousse peu à peu : rien ne surgit quand on avance.
          cases[4 * m] = semee[t]
          cases[4 * m + 1] = semee[t + 1]
          cases[4 * m + 2] = semee[t + 2] * taille * Math.min(1, (f - rang) / (0.2 * f))
          cases[4 * m + 3] = semee[t + 3]
          m++
        }
      }
      geo.instanceCount = m
      place.clearUpdateRanges()
      place.addUpdateRange(0, 4 * m)
      place.needsUpdate = true
    })
  })
  return bandes.map(({ geo }, r) => <mesh key={r} geometry={geo} material={matiere} receiveShadow frustumCulled={false} raycast={() => {}} />)
}
