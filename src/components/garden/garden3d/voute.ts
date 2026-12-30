import * as THREE from "three"
import { avecNuages, clarte, elevation, FORME_MIE, HAUTEUR, LARGEUR, type Ciel } from "./ciel"

/** Lignes ajoutées une seule fois aux programmes de three, au chargement du module. */
function completer(nom: keyof typeof THREE.ShaderChunk, ancien: string, nouveau: string) {
  const texte = THREE.ShaderChunk[nom]
  if (!texte.includes(nouveau)) THREE.ShaderChunk[nom] = texte.replace(ancien, () => nouveau)
}

/**
 * Le soleil porte deux cartes d'ombre : l'une fine autour de la caméra, l'autre
 * sur tout le jardin. La seconde lumière ne sert qu'à sa carte.
 */
const DOUBLE_OMBRE = /* glsl */`
#if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS == 2 )
float ombreSoleil() {
	vec3 p = vDirectionalShadowCoord[ 0 ].xyz / vDirectionalShadowCoord[ 0 ].w;
	vec2 bord = abs( p.xy - 0.5 );
	float dedans = p.z <= 1.0 ? 1.0 - smoothstep( 0.43, 0.49, max( bord.x, bord.y ) ) : 0.0;
	float proche = 1.0, loin = 1.0;
	if ( dedans > 0.0 ) proche = getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowIntensity, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] );
	if ( dedans < 1.0 ) loin = getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, directionalLightShadows[ 1 ].shadowIntensity, directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] );
	return mix( loin, proche, dedans );
}
#endif
`
if (!THREE.ShaderChunk.shadowmap_pars_fragment.includes("ombreSoleil")) THREE.ShaderChunk.shadowmap_pars_fragment += DOUBLE_OMBRE
completer("lights_fragment_begin", "#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )", /* glsl */`#if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS == 2 ) && ( NUM_DIR_LIGHTS == 2 ) && defined( RE_Direct )
	getDirectionalLightInfo( directionalLights[ 0 ], directLight );
	if ( receiveShadow ) directLight.color *= ombreSoleil();
	RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#elif ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )`)

// La lumière diffuse du ciel vient des harmoniques, la même pour toutes les
// matières. L'environnement ne donne que les reflets.
completer("lights_fragment_maps", "iblIrradiance += getIBLIrradiance( geometryNormal );",
  "\n#if ! defined( USE_LIGHT_PROBES )\n\t\tiblIrradiance += getIBLIrradiance( geometryNormal );\n#endif\n")

/**
 * Rendu photographique : courbe AgX (T. Sobotka, version compacte de
 * B. Wrensch), avec un peu plus de contraste et de couleur que l'original.
 */
completer("tonemapping_pars_fragment", "vec3 CustomToneMapping( vec3 color ) { return color; }", /* glsl */`vec3 CustomToneMapping( vec3 color ) {
	const mat3 entree = mat3( 0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104 );
	const mat3 sortie = mat3( 1.19687900512017, - 0.0528968517574562, - 0.0529716355144438, - 0.0980208811401368, 1.15190312990417, - 0.0980434501171241, - 0.0990297440797205, - 0.0989611768448433, 1.15107367264116 );
	color = entree * max( color * toneMappingExposure, vec3( 0.0 ) );
	color = clamp( ( log2( max( color, 1e-10 ) ) + 12.47393 ) / 16.5, 0.0, 1.0 );
	vec3 c2 = color * color, c4 = c2 * c2;
	color = 15.5 * c4 * c2 - 40.14 * c4 * color + 31.96 * c4 - 6.868 * c2 * color + 0.4298 * c2 + 0.1191 * color - 0.00232;
	color = pow( max( color, vec3( 0.0 ) ), vec3( CONTRASTE ) );
	color = mix( vec3( dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ) ), color, SATURATION );
	return saturate( pow( max( sortie * color, vec3( 0.0 ) ), vec3( 2.2 ) ) );
}`.replace("CONTRASTE", "1.34").replace("SATURATION", "1.26"))

/** Réglages de rendu de la scène, repris par le banc d'essai. */
export const RENDU = { toneMapping: THREE.CustomToneMapping, toneMappingExposure: 1.05 }

function table() {
  const t = new THREE.DataTexture(new Uint16Array(4 * LARGEUR * HAUTEUR), LARGEUR, HAUTEUR, THREE.RGBAFormat, THREE.HalfFloatType)
  t.magFilter = t.minFilter = THREE.LinearFilter
  return t
}

const vide = new THREE.DataTexture(new Uint8Array(4), 1, 1)
vide.needsUpdate = true

function creerAtmosphere() {
  return {
    uCielDiffus: { value: table() },
    uCielMie: { value: table() },
    uCielSoleil: { value: new THREE.Vector3(0, 1, 0) },
    /** Clarté d'une surface blanche : en plein soleil, puis éclairée par le ciel seul. */
    uPlein: { value: new THREE.Color(1, 1, 1) },
    uVoute: { value: new THREE.Color(0.2, 0.2, 0.3) },
    uSolLointain: { value: new THREE.Color(0.1, 0.12, 0.05) },
    uNuages: { value: vide as THREE.Texture },
    uCouvert: { value: 0 },
    /** Hauteur apparente de la lisière du paysage (tangente), pour les reflets de l'eau. */
    uLisiere: { value: 0 },
  }
}
export type Atmosphere = ReturnType<typeof creerAtmosphere>
const atmospheres = new WeakMap<THREE.Scene, Atmosphere>()

/**
 * Réglages communs au ciel, à la prairie, aux lointains et à l'eau d'une même
 * scène : la brume qui les voile a partout la couleur du ciel derrière elle.
 */
export function atmosphere(scene: THREE.Scene) {
  let a = atmospheres.get(scene)
  if (!a) atmospheres.set(scene, a = creerAtmosphere())
  return a
}

/** Dépose dans les textures partagées le ciel calculé pour ce soleil. */
export function poserCiel(a: Atmosphere, ciel: Ciel, direction: readonly [number, number, number]) {
  // Un blanc neutre virait au mauve une fois mêlé au bleu du ciel.
  const blanc = avecNuages(ciel.voute).map((v, c) => [0.88, 1.06, 1.04][c] * (0.4 * v + 0.1 * ciel.soleil[c]) / Math.PI)
  for (const [texture, source] of [[a.uCielDiffus.value, ciel.diffus], [a.uCielMie.value, ciel.mie]] as const) {
    const pixels = texture.image.data as unknown as Uint16Array
    for (let i = 0; i < LARGEUR * HAUTEUR; i++) {
      // Une brume de beau temps blanchit l'horizon : sans elle, le pré finirait sous un ciel d'orage.
      const voile = source === ciel.diffus ? Math.exp(-elevation(Math.floor(i / LARGEUR)) / 0.12) : 0
      for (let c = 0; c < 3; c++) pixels[4 * i + c] = THREE.DataUtils.toHalfFloat(Math.min(60000, source[3 * i + c] + voile * blanc[c]))
      pixels[4 * i + 3] = 0x3c00
    }
    texture.needsUpdate = true
  }
  a.uCielSoleil.value.set(...direction)
  a.uPlein.value.setRGB(...ciel.soleil).multiplyScalar(1 / Math.PI)
  a.uVoute.value.setRGB(...avecNuages(ciel.voute)).multiplyScalar(1 / Math.PI)
  a.uSolLointain.value.setRGB(...ciel.sol)
}

/** Couleur du ciel pur dans une direction du monde, sans nuage ni disque solaire. */
export const CIEL = /* glsl */`
uniform sampler2D uCielDiffus;
uniform sampler2D uCielMie;
uniform vec3 uCielSoleil;
vec3 lumiereCiel( vec3 d, float c ) {
	vec2 a = normalize( d.xz + vec2( 1e-5, 0.0 ) ), s = normalize( uCielSoleil.xz + vec2( 1e-5, 0.0 ) );
	vec2 uv = vec2( acos( clamp( dot( a, s ), - 1.0, 1.0 ) ) / PI, sqrt( asin( clamp( d.y, 0.0, 1.0 ) ) / PI_HALF ) );
	uv = ( uv * vec2( ${LARGEUR - 1}.0, ${HAUTEUR - 1}.0 ) + 0.5 ) / vec2( ${LARGEUR}.0, ${HAUTEUR}.0 );
	const float g2 = ${(FORME_MIE ** 2).toFixed(5)};
	float phase = ${(3 / (8 * Math.PI) * (1 - FORME_MIE ** 2) / (2 + FORME_MIE ** 2)).toFixed(6)} * ( 1.0 + c * c ) / pow( 1.0 + g2 - ${(2 * FORME_MIE).toFixed(4)} * c, 1.5 );
	return texture2D( uCielDiffus, uv ).rgb + texture2D( uCielMie, uv ).rgb * phase;
}
vec3 couleurCiel( vec3 d, float bornes ) { return lumiereCiel( d, min( dot( d, uCielSoleil ), bornes ) ); }
`

/**
 * Voile d'air entre l'œil et un point, à la couleur du ciel derrière lui. Cette
 * couleur varie lentement : les grands maillages la calculent à leurs sommets.
 */
export const BRUME = /* glsl */`
vec3 brumeVers( vec3 vers ) {
	vec3 d = normalize( vers );
	// La couleur est celle de l'horizon, mais le halo se mesure dans la vraie direction :
	// le sol vu d'en haut n'est pas du côté du soleil.
	return lumiereCiel( normalize( vec3( d.x, max( d.y, 0.0 ) + 0.025, d.z ) ), min( dot( d, uCielSoleil ), 0.965 ) );
}
`
/** L'air trouble reste près du sol : vu de haut, le regard n'en traverse qu'une couche, et un grand jardin garde ses couleurs. */
export const AIR = /* glsl */`
float epaisseurAir( float distance ) { return 1.0 - exp( - distance * ${(1 / 2200).toFixed(7)} * min( 1.0, 40.0 / max( cameraPosition.y, 40.0 ) ) ); }
`

const SOMMET = /* glsl */`
varying vec3 vDirection;
void main() {
	vDirection = position;
	vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 );
	gl_Position = p.xyww;
}
`

/** Nuages photographiés : couverture dans la moitié haute, modelé dans la basse. */
export const CIEL_NUAGEUX = /* glsl */`
${CIEL}
uniform vec3 uPlein, uVoute;
uniform sampler2D uNuages;
uniform float uCouvert;
vec3 cielNuageux( vec3 d ) {
	vec3 ciel = couleurCiel( vec3( d.x, max( d.y, 0.0 ), d.z ), 1.0 );
	float tour = ( atan( d.z, d.x ) - atan( uCielSoleil.z, uCielSoleil.x ) ) / PI2 + 0.5;
	float haut = sqrt( asin( clamp( d.y, 0.0, 1.0 ) ) / PI_HALF );
	vec2 uv = vec2( fract( tour ), haut * 0.498 );
	// Sans cela, le raccord de l'azimut choisirait le niveau le plus flou.
	vec2 dx = dFdx( uv ), dy = dFdy( uv );
	dx.x -= floor( dx.x + 0.5 ); dy.x -= floor( dy.x + 0.5 );
	float couvert = textureGrad( uNuages, uv + vec2( 0.0, 0.501 ), dx, dy ).r * uCouvert * step( 0.0, d.y );
	float modele = textureGrad( uNuages, uv + vec2( 0.0, 0.001 ), dx, dy ).r;
	vec3 nuage = uVoute * 1.25 + uPlein * ( 0.12 + 0.72 * modele * modele );
	// Un nuage lointain se fond dans la même brume que l'horizon.
	nuage = mix( ciel, nuage, exp( - 0.055 / max( d.y, 0.004 ) ) );
	return mix( ciel, nuage, couvert );
}
`

const FRAGMENT = /* glsl */`
#include <common>
#include <dithering_pars_fragment>
${CIEL_NUAGEUX}
uniform vec3 uSolLointain;
uniform float uDisque;
varying vec3 vDirection;
void main() {
	vec3 d = normalize( vDirection );
	vec3 ciel = cielNuageux( d );
	ciel += uPlein * uDisque * ( smoothstep( 0.999966, 0.999986, dot( d, uCielSoleil ) ) * 60.0 );
	ciel = mix( ciel, uSolLointain, smoothstep( 0.0, - 0.05, d.y ) );
	gl_FragColor = vec4( ciel, 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <dithering_fragment>
}
`

/** Coupole sans fin : toujours derrière tout le reste, quelle que soit la portée de la caméra. */
export function coupole(a: Atmosphere, disque: boolean) {
  const matiere = new THREE.ShaderMaterial({
    uniforms: { ...a, uDisque: { value: disque ? 1 : 0 } },
    vertexShader: SOMMET, fragmentShader: FRAGMENT,
    side: THREE.BackSide, depthWrite: false, dithering: true, fog: false,
  })
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), matiere)
  mesh.frustumCulled = false
  mesh.renderOrder = -1000
  mesh.raycast = () => {}
  return mesh
}

/** Reflets du ciel pour les matières luisantes, sans le disque que la lumière directe rend déjà. */
export function reflets(a: Atmosphere, gl: THREE.WebGLRenderer) {
  const generateur = new THREE.PMREMGenerator(gl)
  const dome = coupole(a, false)
  const scene = new THREE.Scene()
  scene.add(dome)
  const cible = generateur.fromScene(scene, 0, 0.1, 10)
  dome.geometry.dispose()
  dome.material.dispose()
  // Rend aussi la cible de travail du générateur, aussi lourde que le résultat.
  generateur.dispose()
  return cible
}

/** Téléphone, tablette modeste ou carte graphique limitée : décor allégé. */
export function appareilLeger(gl: THREE.WebGLRenderer, largeur: number, hauteur: number) {
  return gl.capabilities.maxTextureSize < 8192 || Math.min(largeur, hauteur) < 520
}

export const couleurFond = (ciel: Ciel) => {
  const k = 1 / Math.max(1, clarte(ciel.brume))
  return new THREE.Color().setRGB(ciel.brume[0] * k, ciel.brume[1] * k, ciel.brume[2] * k)
}
