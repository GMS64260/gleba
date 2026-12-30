import * as React from "react"
import * as THREE from "three"
import type { AspectEau } from "@/lib/jardin/aspect-eau"
import { GERCES, gerces } from "./Gerces"

export type AspectTerre = Pick<AspectEau, "secheresse" | "humidite">

/** Côté de la photo de terre, en mètres. */
export const METRES_TERRE = 1.7
/** Teinte de la terre d'une planche, avec ou sans l'état d'eau. */
export const TEINTE_PLANCHE = "#ece6e0"
/** Moyenne de la photo de terre, une fois teintée : la couleur de secours (sRGB). */
const TERRE_FRAICHE = "#504132"
/** Terre poudreuse d'une fin d'été (sRGB). */
const CROUTE = "#ab9072"

const adoucir = (depart: number, arrivee: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - depart) / (arrivee - depart)))
  return t * t * (3 - 2 * t)
}

/** Couleur unie quand la photo de terre n'a pas pu être chargée. */
export function terreUnie({ secheresse, humidite }: AspectTerre) {
  return {
    color: new THREE.Color(TERRE_FRAICHE).lerp(new THREE.Color(CROUTE), 0.85 * adoucir(0.08, 0.92, secheresse)).multiplyScalar(1 - 0.42 * humidite),
    roughness: 1 - 0.5 * humidite,
  }
}

const DECLARATIONS = /* glsl */`
uniform sampler2D uGerces;
uniform float uSec;
uniform float uHumide;
uniform vec3 uCroute;
`

// La terre blondit par taches, puis se fend : grandes plaques d'abord, petites
// ensuite. Mouillée, elle fonce et luit un peu.
const COULEUR = /* glsl */`
vec2 uvGerces = vMapUv * CARREAUX;
vec4 plaque = texture2D( uGerces, uvGerces );
float tache = texture2D( uGerces, uvGerces * 0.31 + 0.37 ).b - 0.5;
float sec = clamp( uSec + tache * uSec * ( 1.2 - uSec ), 0.0, 1.0 );
float poudre = smoothstep( 0.08, 0.92, sec );
float ouverture = smoothstep( 0.52, 1.0, sec );
float humide = uHumide * smoothstep( -0.2, 0.75, uHumide - tache * 0.7 );

float grain = dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) ) / CLARTE_TERRE;
vec3 croute = uCroute * ( 0.4 + 0.6 * min( grain, 1.8 ) ) * ( 0.92 + 0.14 * plaque.a );
diffuseColor.rgb = mix( diffuseColor.rgb, croute, 0.88 * poudre );

// Des fentes larges par endroits, à peine marquées à côté.
float largeur = 0.5 + texture2D( uGerces, uvGerces * 0.53 + 0.11 ).b;
float petites = smoothstep( 0.8, 1.0, sec );
float bordGrande = ( 0.05 + 0.2 * ouverture ) * largeur;
float fissure = max(
  ( 1.0 - smoothstep( bordGrande * 0.35, bordGrande, plaque.r ) ) * smoothstep( 0.0, 0.18, ouverture ),
  ( 1.0 - smoothstep( 0.06, 0.24, plaque.g ) ) * petites * 0.6
);
diffuseColor.rgb *= 1.0 - 0.75 * fissure;
diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.54, 0.525, 0.52 ), humide );
`

// À hauteur d'homme, la photo s'étire : on lui superpose sa propre trame, bien
// plus serrée, pour retrouver le grain des miettes de terre.
const GRAIN = /* glsl */`
float pres = 1.0 - smoothstep( 1.5, 9.0, length( vViewPosition ) );
float miettes = dot( texture2D( map, vMapUv * 4.7 + 0.31 ).rgb, vec3( 0.3, 0.6, 0.1 ) ) / 0.0731;
diffuseColor.rgb *= mix( 1.0, 0.35 + 0.65 * min( miettes, 2.2 ), 0.75 * pres );
`

const RELIEF_FIN = /* glsl */`
vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
mapN.xy *= 0.8;
mapN.xy += ( texture2D( normalMap, vNormalMapUv * 4.7 + 0.31 ).xy * 2.0 - 1.0 ) * 0.75 * pres;
normal = normalize( tbn * mapN );
`

const RUGOSITE = /* glsl */`
roughnessFactor = mix( mix( roughnessFactor, 1.0, poudre ), 0.45, humide );
`

// Bords des plaques un peu relevés, comme une croûte qui se rétracte.
const RELIEF = /* glsl */`
vec2 pas = vec2( 1.0 / PIXELS_GERCES, 0.0 );
vec2 pente = vec2(
  texture2D( uGerces, uvGerces + pas.xy ).r - texture2D( uGerces, uvGerces - pas.xy ).r,
  texture2D( uGerces, uvGerces + pas.yx ).r - texture2D( uGerces, uvGerces - pas.yx ).r
) * ( 1.0 - smoothstep( bordGrande, bordGrande + 0.3, plaque.r ) );
normal = normalize( normal - tbn * vec3( pente * 3.5 * ouverture, 0.0 ) );
`

/** Constantes du programme, identiques pour toutes les terres de la scène. */
const CONSTANTES = {
  CARREAUX: (METRES_TERRE / GERCES.metres).toFixed(5),
  PIXELS_GERCES: GERCES.pixels.toFixed(1),
  // Clarté moyenne de la terre fraîche : sépare le grain de la photo de sa couleur.
  CLARTE_TERRE: "0.059",
}

/** Terre fraîche ordinaire, calque « Arrosage » éteint. */
function creerOrdinaire(map: THREE.Texture, normalMap: THREE.Texture) {
  const materiau = new THREE.MeshStandardMaterial({ map, normalMap, color: TEINTE_PLANCHE, roughness: 1, envMapIntensity: 0.3, vertexColors: true })
  materiau.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <color_fragment>", "#include <color_fragment>\n" + GRAIN)
      .replace("#include <normal_fragment_maps>", RELIEF_FIN)
  }
  materiau.customProgramCacheKey = () => "terre"
  return materiau
}

/** Un seul programme pour toutes les terres : seuls deux réglages changent. */
function creerMateriau(map: THREE.Texture, normalMap: THREE.Texture, texture: THREE.Texture, { secheresse, humidite }: AspectTerre) {
  const materiau = new THREE.MeshStandardMaterial({ map, normalMap, color: TEINTE_PLANCHE, roughness: 1, envMapIntensity: 0.3 + 0.7 * humidite, vertexColors: true })
  Object.assign(materiau.defines!, CONSTANTES)
  const reglages = {
    uGerces: { value: texture }, uSec: { value: secheresse }, uHumide: { value: humidite },
    uCroute: { value: new THREE.Color(CROUTE) },
  }
  materiau.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, reglages)
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + DECLARATIONS)
      .replace("#include <color_fragment>", "#include <color_fragment>\n" + GRAIN + COULEUR)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n" + RUGOSITE)
      .replace("#include <normal_fragment_maps>", RELIEF_FIN + RELIEF)
  }
  materiau.customProgramCacheKey = () => "terre-eau"
  return materiau
}

function creerSols() {
  let texture: THREE.Texture | undefined
  let ordinaire: THREE.MeshStandardMaterial | undefined
  const materiaux = new Map<string, THREE.MeshStandardMaterial>()
  return {
    /** Deux planches au même état partagent leur matériau. */
    obtenir(map: THREE.Texture, normalMap: THREE.Texture, aspect?: AspectTerre | null) {
      if (!aspect) return ordinaire ??= creerOrdinaire(map, normalMap)
      const { secheresse, humidite } = aspect
      const palier = { secheresse: Math.round(secheresse * 25) / 25, humidite: Math.round(humidite * 10) / 10 }
      const cle = `${palier.secheresse}/${palier.humidite}`
      let materiau = materiaux.get(cle)
      if (!materiau) {
        texture ??= gerces()
        materiaux.set(cle, materiau = creerMateriau(map, normalMap, texture, palier))
      }
      return materiau
    },
    liberer() {
      materiaux.forEach(m => m.dispose())
      materiaux.clear()
      ordinaire?.dispose()
      ordinaire = undefined
      texture?.dispose()
      texture = undefined
    },
  }
}

const Sols = React.createContext<ReturnType<typeof creerSols> | null>(null)

/** Matériaux de terre de la scène, libérés à la sortie. La carte des gerces n'est peinte que si le calque « Arrosage » s'allume. */
export function SolsVivants({ children }: React.PropsWithChildren) {
  const sols = React.useMemo(creerSols, [])
  React.useEffect(() => () => sols.liberer(), [sols])
  return <Sols.Provider value={sols}>{children}</Sols.Provider>
}

export function useTerreEau(map: THREE.Texture, normalMap: THREE.Texture, aspect?: AspectTerre | null) {
  return React.useContext(Sols)!.obtenir(map, normalMap, aspect)
}
