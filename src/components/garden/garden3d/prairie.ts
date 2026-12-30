import * as THREE from "three"
import { rnd } from "./procedural"
import { AIR, BRUME, CIEL, type Atmosphere } from "./voute"

/**
 * Herbe d'un pré, au sol et en brins. La couleur vient de réflectances mesurées
 * sur de l'herbe grasse, tendre et sèche ; les photos n'apportent que le grain.
 */
interface Tons { gras: number[]; tendre: number[]; paille: number[]; sec: number }

/** Une entrée par saison du verger, de l'hiver (0) à l'automne (6). */
const TONS: Tons[] = [
  { gras: [0.071, 0.089, 0.030], tendre: [0.105, 0.119, 0.041], paille: [0.205, 0.171, 0.093], sec: 0.10 },
  { gras: [0.066, 0.096, 0.025], tendre: [0.105, 0.139, 0.039], paille: [0.200, 0.171, 0.089], sec: 0.02 },
  { gras: [0.057, 0.105, 0.021], tendre: [0.100, 0.162, 0.031], paille: [0.182, 0.173, 0.075], sec: -0.16 },
  { gras: [0.059, 0.109, 0.021], tendre: [0.105, 0.166, 0.032], paille: [0.194, 0.180, 0.077], sec: -0.14 },
  { gras: [0.068, 0.107, 0.023], tendre: [0.120, 0.157, 0.034], paille: [0.245, 0.203, 0.096], sec: -0.05 },
  { gras: [0.073, 0.105, 0.024], tendre: [0.123, 0.148, 0.035], paille: [0.245, 0.200, 0.095], sec: 0.03 },
  { gras: [0.068, 0.096, 0.025], tendre: [0.112, 0.132, 0.036], paille: [0.211, 0.171, 0.084], sec: 0.03 },
]

/** Bruit carrelable de 64 cellules : quatre tirages indépendants, un par canal. */
function creerBruit() {
  const n = 128, octets = new Uint8Array(4 * n * n)
  const lisse = (t: number) => t * t * (3 - 2 * t)
  for (let c = 0; c < 4; c++) {
    const valeurs = new Float32Array(n * n)
    for (const [cellules, poids] of [[8, 0.5], [16, 0.28], [32, 0.15], [64, 0.07]]) {
      const alea = Float32Array.from({ length: cellules * cellules }, (_, i) => rnd(c * 9176 + cellules * 131 + i))
      for (let j = 0; j < n; j++) {
        const y = j * cellules / n, j0 = Math.floor(y), v = lisse(y - j0), j1 = (j0 + 1) % cellules
        for (let i = 0; i < n; i++) {
          const x = i * cellules / n, i0 = Math.floor(x), u = lisse(x - i0), i1 = (i0 + 1) % cellules
          const haut = alea[j0 * cellules + i0] * (1 - u) + alea[j0 * cellules + i1] * u
          const bas = alea[j1 * cellules + i0] * (1 - u) + alea[j1 * cellules + i1] * u
          valeurs[j * n + i] += poids * (haut * (1 - v) + bas * v)
        }
      }
    }
    // Étalé sur toute l'échelle : les seuils des mélanges restent lisibles.
    for (let i = 0; i < n * n; i++) octets[4 * i + c] = 255 * Math.min(1, Math.max(0, (valeurs[i] - 0.5) * 1.9 + 0.5))
  }
  const t = new THREE.DataTexture(octets, n, n)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

function creerPre() {
  const [t] = TONS
  return {
    uBruit: { value: creerBruit() },
    uGras: { value: new THREE.Color(...t.gras) },
    uTendre: { value: new THREE.Color(...t.tendre) },
    uPaille: { value: new THREE.Color(...t.paille) },
    uSecheresse: { value: 0 },
  }
}
export type Pre = ReturnType<typeof creerPre>
const pres = new WeakMap<THREE.Scene, Pre>()

/** Teintes de l'herbe d'une scène, communes au sol, aux brins et aux coteaux. */
export function pre(scene: THREE.Scene) {
  let p = pres.get(scene)
  if (!p) pres.set(scene, p = creerPre())
  return p
}

export function poserSaison(p: Pre, saison: number) {
  const t = TONS[saison] ?? TONS[4]
  p.uGras.value.setRGB(t.gras[0], t.gras[1], t.gras[2])
  p.uTendre.value.setRGB(t.tendre[0], t.tendre[1], t.tendre[2])
  p.uPaille.value.setRGB(t.paille[0], t.paille[1], t.paille[2])
  p.uSecheresse.value = t.sec
}

/** Teinte de l'herbe à un endroit du monde, en mètres. L'alpha dit la part d'herbe sèche. */
export const NUANCES = /* glsl */`
uniform sampler2D uBruit;
uniform vec3 uGras, uTendre, uPaille;
uniform float uSecheresse;
vec4 nuancer( vec2 m ) {
	vec4 grand = texture2D( uBruit, mat2( 0.8, 0.6, - 0.6, 0.8 ) * m / 173.0 );
	vec4 moyen = texture2D( uBruit, m / 47.0 + 0.37 );
	vec4 petit = texture2D( uBruit, mat2( 0.28, 0.96, - 0.96, 0.28 ) * m / 11.3 + 0.71 );
	// Un pré est une mosaïque de touffes : c'est elle que l'on voit d'en haut.
	vec4 touffe = texture2D( uBruit, mat2( 0.6, - 0.8, 0.8, 0.6 ) * m / 3.3 + 0.13 );
	float trame = touffe.r + touffe.g - 1.0;
	float tendre = smoothstep( 0.2, 0.85, 0.28 * grand.r + 0.27 * moyen.g + 0.25 * petit.b + 0.2 * touffe.b + 0.12 * trame );
	// L'herbe sèche vient par touffes éparses. Les grandes ondes la rendent plus ou moins
	// fréquente ; plus fortes, elles dessinaient des plaques de terre nue vues d'en haut.
	float sec = smoothstep( 0.6, 1.0, 0.12 * grand.g + 0.2 * moyen.b + 0.3 * petit.r + 0.38 * touffe.a + 0.1 * trame + uSecheresse );
	vec3 teinte = mix( uGras, uTendre, tendre );
	teinte = mix( teinte, uPaille, 0.55 * sec );
	return vec4( teinte * ( 0.86 + 0.18 * moyen.a + 0.14 * petit.g ) * ( 1.0 + 0.12 * trame ), sec );
}
`

/**
 * L'herbe n'a presque pas de brillant, mais à contre-jour la lumière traverse
 * les brins : un pré vu face au soleil bas vire au jaune-vert.
 */
export const LUMIERE_HERBE = /* glsl */`
float brinsDresses = 1.0;
void RE_Direct_Herbe( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 monte = normalize( viewMatrix[ 1 ].xyz );
	float haut = saturate( dot( monte, directLight.direction ) );
	float nl = saturate( dot( geometryNormal, directLight.direction ) );
	float rasant = 1.0 - abs( dot( monte, geometryViewDir ) );
	float contre = saturate( - dot( geometryViewDir, directLight.direction ) );
	float dans = contre * contre * contre * rasant * brinsDresses;
	vec3 traverse = material.diffuseColor * vec3( 1.55, 1.6, 0.5 );
	// Vus dans le dos du soleil, les brins cachent leur propre ombre.
	float plein = 1.0 + 0.22 * pow( saturate( dot( geometryViewDir, directLight.direction ) ), 6.0 );
	reflectedLight.directDiffuse += RECIPROCAL_PI * directLight.color * ( material.diffuseColor * nl * plein + traverse * dans * ( 0.35 + 0.65 * haut ) * 1.15 );
	// Reflet cireux des brins couchés, très étalé.
	vec3 demi = normalize( directLight.direction + geometryViewDir );
	float lustre = pow( saturate( dot( monte, demi ) ), 12.0 ) * rasant * rasant;
	reflectedLight.directDiffuse += directLight.color * lustre * haut * 0.010 * brinsDresses;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Herbe
`

const SOL_SOMMET = /* glsl */`
varying vec3 vMonde;
varying vec3 vVersPoint;
varying vec3 vBrume;
`

const SOL_COULEUR = /* glsl */`
float eloignement = length( vVersPoint );
vec4 nuance = nuancer( vMonde.xz );
// Deux lectures de la même photo, tournées l'une par rapport à l'autre et
// mêlées par plaques : l'œil ne retrouve plus le carreau.
vec2 uvA = vMonde.xz / 1.4, uvB = mat2( 0.62, 0.785, - 0.785, 0.62 ) * vMonde.xz / 1.83 + 0.4;
float plaque = smoothstep( 0.36, 0.64, texture2D( uBruit, vMonde.xz / 5.7 ).a );
#ifdef LEGER
vec3 brins = texture2D( uHerbe, mix( uvA, uvB, step( 0.5, plaque ) ) ).rgb / uHerbeMoyenne;
vec3 litiere = vec3( 1.0 );
#else
vec3 brins = mix( texture2D( uHerbe, uvA ).rgb, texture2D( uHerbe, uvB ).rgb, plaque ) / uHerbeMoyenne;
vec3 litiere = texture2D( uSec, uvB * 0.9 ).rgb / uSecMoyenne;
#endif
float grain = dot( brins, vec3( 0.3, 0.6, 0.1 ) );
// La même photo relue en grand donne la mosaïque des touffes que l'on voit d'en haut.
vec3 poids = vec3( 0.3, 0.6, 0.1 ) / dot( uHerbeMoyenne, vec3( 0.3, 0.6, 0.1 ) );
vec2 uvC = mat2( 0.45, - 0.893, 0.893, 0.45 ) * vMonde.xz;
float mosaique = 0.5 * dot( texture2D( uHerbe, uvC / 12.7 ).rgb, poids ) + 0.5 * dot( texture2D( uHerbe, uvA / 4.1 + 0.27 ).rgb, poids );
grain *= mix( 1.0, mosaique * mosaique, 0.8 * smoothstep( 2.0, 14.0, eloignement ) );
brins *= mix( 1.0, mosaique, 0.8 * smoothstep( 2.0, 14.0, eloignement ) );
float jonche = smoothstep( 0.25, 1.05, nuance.a + 0.55 * ( 1.0 - grain ) );
diffuseColor.rgb = nuance.rgb * mix( vec3( grain ), brins, 0.5 );
diffuseColor.rgb = mix( diffuseColor.rgb, mix( nuance.rgb, uPaille * 0.8, 0.7 ) * litiere, 0.6 * jonche );
// Le pied des brins est à l'ombre : le sol nu sous l'herbe dressée reste sombre.
diffuseColor.rgb *= mix( 0.62, 1.0, smoothstep( 3.0, 30.0, eloignement ) );
`

/**
 * Sans paysage, le pré filerait à plat jusqu'à une ligne nette. Il se perd dans la
 * brume, à la couleur exacte du ciel qu'il touche, sans voiler le jardin lui-même.
 */
const LOINTAIN = /* glsl */`
#ifdef HORIZON
	vec3 auLoin = normalize( vVersPoint );
	vBrume = lumiereCiel( normalize( vec3( auLoin.x, 0.003, auLoin.z ) ), min( dot( auLoin, uCielSoleil ), 0.965 ) );
#endif
`
const VOILE = /* glsl */`
float voile = epaisseurAir( length( vVersPoint ) );
#ifdef HORIZON
	float portee = length( vVersPoint );
	// Plate sur l'horizon même et complète avant le bout du pré, quelle que soit la ferme :
	// aucune ligne ne reste. Elle commence au-delà des brins, qui eux ne sont pas voilés.
	voile = max( voile, exp( - pow( max( 0.0, - vVersPoint.y ) / ( portee * 0.055 ), 1.6 ) ) * smoothstep( max( uJardin * 0.8, 34.0 ), max( min( uJardin * 4.0, uJardin + 2600.0 ), 100.0 ), portee ) );
#endif
outgoingLight = mix( outgoingLight, vBrume, voile );
`

export interface PhotosHerbe { herbe: THREE.Texture; normales: THREE.Texture; sec: THREE.Texture }

/**
 * Sol du pré et des coteaux. Repli uni si les photos manquent ; `leger` : moins de lectures
 * par point, sans relief ; `jardin` : côté du jardin que la brume d'horizon doit épargner.
 */
export function matierePrairie(air: Atmosphere, p: Pre, leger: boolean, photos?: PhotosHerbe, jardin = 0) {
  const m = new THREE.MeshLambertMaterial()
  m.defines = { ...(leger && { LEGER: "" }), ...(jardin && { HORIZON: "" }) }
  if (photos && !leger) {
    m.normalMap = photos.normales
    m.normalScale.setScalar(0.85)
  }
  const reglages = {
    ...air, ...p,
    uHerbe: { value: photos?.herbe ?? null }, uSec: { value: photos?.sec ?? null }, uJardin: { value: jardin },
    uHerbeMoyenne: { value: new THREE.Vector3(0.1258, 0.1603, 0.0347) },
    uSecMoyenne: { value: new THREE.Vector3(0.3176, 0.2336, 0.1044) },
  }
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, reglages)
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>" + SOL_SOMMET + CIEL + BRUME)
      .replace("#include <fog_vertex>", "vMonde = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\n\tvVersPoint = vMonde - cameraPosition;\n\tvBrume = brumeVers( vVersPoint );" + LOINTAIN)
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>" + SOL_SOMMET + "uniform sampler2D uHerbe, uSec;\nuniform vec3 uHerbeMoyenne, uSecMoyenne;\nuniform float uJardin;\n" + NUANCES + AIR)
      .replace("#include <color_fragment>", photos ? SOL_COULEUR : "diffuseColor.rgb = nuancer( vMonde.xz ).rgb;")
      .replace("#include <lights_lambert_pars_fragment>", "#include <lights_lambert_pars_fragment>" + LUMIERE_HERBE)
      .replace("#include <fog_fragment>", "")
      .replace("#include <opaque_fragment>", VOILE + "\n#include <opaque_fragment>")
  }
  const cle = `prairie-${photos ? "photo" : "unie"}`
  m.customProgramCacheKey = () => cle
  return m
}
