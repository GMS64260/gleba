import * as React from "react"
import { useLoader, useThree } from "@react-three/fiber"
import * as THREE from "three"
import { rayonMare } from "./emprises"
import { pre } from "./prairie"
import { rnd } from "./procedural"
import { Ressource } from "./Ressource"
import { AIR, atmosphere, BRUME, CIEL_NUAGEUX } from "./voute"

const tour = Math.PI * 2
const eau = 0.021

/** Géométrie à remplir sommet par sommet, avec sa couleur. */
function chantier() {
  const positions: number[] = [], couleurs: number[] = [], indices: number[] = []
  const ton = new THREE.Color()
  return {
    positions, indices,
    suivant: () => positions.length / 3,
    sommet(x: number, y: number, z: number, couleur: number, intensite = 1) {
      positions.push(x, y, z)
      ton.setHex(couleur).multiplyScalar(intensite)
      couleurs.push(ton.r, ton.g, ton.b)
    },
    fermer() {
      const g = new THREE.BufferGeometry()
      g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
      g.setAttribute("color", new THREE.Float32BufferAttribute(couleurs, 3))
      // Photo lue en mètres, un peu de biais pour que les flancs ne s'étirent pas.
      const uv = []
      for (let i = 0; i < positions.length; i += 3) uv.push((positions[i] + 0.8 * positions[i + 1]) / 0.9, (positions[i + 2] + 0.6 * positions[i + 1]) / 0.9)
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
      g.setIndex(indices)
      g.computeVertexNormals()
      return g
    },
  }
}

interface Etape {
  /** Hauteur des feuilles vertes, part de feuilles sèches, hauteur de celles-ci (roseaux, iris). */
  vert: number; sec: number; roseau: number; glaive: number
  epis: boolean; iris: boolean
  /** Part des feuilles de nénuphar étalées, et leur taille. */
  nenuphars: number; limbe: number; fleurs: boolean
}

/** La rive au fil de l'année, en plaine : repos, reprise, printemps, iris en fleur, été, automne. */
export const ETAPES: Etape[] = [
  { vert: 0, sec: 1, roseau: 0.86, glaive: 0.26, epis: true, iris: false, nenuphars: 0, limbe: 0, fleurs: false },
  { vert: 0.4, sec: 0.5, roseau: 0.78, glaive: 0.2, epis: false, iris: false, nenuphars: 0, limbe: 0, fleurs: false },
  { vert: 0.75, sec: 0.12, roseau: 0.7, glaive: 0.2, epis: false, iris: false, nenuphars: 0.5, limbe: 0.72, fleurs: false },
  { vert: 1, sec: 0, roseau: 1, glaive: 1, epis: false, iris: true, nenuphars: 1, limbe: 1, fleurs: true },
  { vert: 1, sec: 0.05, roseau: 1, glaive: 0.8, epis: true, iris: false, nenuphars: 1, limbe: 1, fleurs: true },
  { vert: 0.96, sec: 0.6, roseau: 0.95, glaive: 0.8, epis: true, iris: false, nenuphars: 0.7, limbe: 1, fleurs: false },
]
/** Tout ce que la rive peut porter dans l'année : sert à mesurer sa place. */
const COMPLET: Etape = { ...ETAPES[3], epis: true }

export function etapeRive(semaine: number) {
  if (semaine < 10 || semaine >= 47) return 0
  return semaine < 17 ? 1 : semaine < 21 ? 2 : semaine < 27 ? 3 : semaine < 39 ? 4 : 5
}

const VERTS = [0x5c7030, 0x74863a, 0x57633a, 0x808c4c]
const PAILLES = [0xa58f5e, 0xb39c6a, 0x94804f, 0xbca877]
const ROUILLES = [0x7d6a45, 0x8d7548, 0x6b5a3c, 0x9a8450]

/** La mare est dessinée en mètres. Même contour pour l'eau, la grève et les plantations. */
export function mare(l: number, p: number) {
  let graine = 234
  const rand = () => rnd(++graine)
  const echelle = Math.min(1, l / 2.45, p / 2.45)
  const n = 96

  function rive(a: number, r: number) {
    const d = rayonMare(a)
    return new THREE.Vector3(Math.cos(a) * d * r * l / 2, 0, Math.sin(a) * d * r * p / 2)
  }

  // Nappe d'eau. La coordonnée v porte la profondeur : 0 au bord, 1 au milieu.
  const nappe: number[] = [], profondeur: number[] = [], facettes: number[] = []
  const anneaux = [0, 0.45, 0.72, 0.88, 0.96, 1.01]
  anneaux.forEach((r, j) => {
    for (let i = 0; i < n; i++) {
      const { x, z } = rive(i * tour / n, r)
      nappe.push(x, eau, z)
      profondeur.push(0, 1 - Math.min(1, r) ** 2)
      const u = j * n + i, v = j * n + (i + 1) % n
      if (j) facettes.push(u - n, v - n, u, v - n, v, u)
    }
  })
  const bassin = new THREE.BufferGeometry()
  bassin.setAttribute("position", new THREE.Float32BufferAttribute(nappe, 3))
  bassin.setAttribute("uv", new THREE.Float32BufferAttribute(profondeur, 2))
  bassin.setIndex(facettes)

  // Grève et pierres.
  const sol = chantier()
  // Vase noire dans l'eau, puis terre humide qui sèche et se perd dans l'herbe.
  const largeurs = [[0.9, -0.04, 0x3a3227, 0.01], [0.985, 0.019, 0x54483a, 0.025], [1.03, 0.026, 0x7a6b55, 0.03], [1.08, -0.03, 0x66603f, 0.03]]
  largeurs.forEach(([r, y, couleur, bruit], j) => {
    const s = sol.suivant()
    for (let i = 0; i < n; i++) {
      const a = i * tour / n
      // La grève s'élargit ici, disparaît là : l'herbe y touche l'eau.
      const large = 0.35 + 0.65 * (0.5 + 0.32 * Math.sin(2 * a + 0.8) + 0.18 * Math.sin(9 * a))
      const { x, z } = rive(a, r + (j > 1 ? (r - 0.985) * 1.6 * (large - 0.5) : 0) + bruit * (rand() - 0.5))
      sol.sommet(x, y + bruit * rand() * 0.25, z, couleur, 0.8 + 0.4 * rand())
      const u = s + i, v = s + (i + 1) % n
      if (j) sol.indices.push(u - n, v - n, u, v - n, v, u)
    }
  })
  const pierres = [0xa39c8c, 0x7f7a70, 0xb8ad9b, 0x968a78, 0x8a8274, 0x6f6a62]
  const bloc = new THREE.IcosahedronGeometry(1, 1)
  const brut = bloc.attributes.position
  const compte = Math.ceil(24 * (l + p))
  for (let i = 0; i < compte; i++) {
    const a = (i + rand() * 0.8) * tour / compte
    // Des groupes de pierres et des trous où l'herbe descend jusqu'à l'eau.
    const groupe = 0.5 + 0.3 * Math.sin(3 * a + 1.1) + 0.2 * Math.sin(7 * a)
    const grand = rand() < 0.3 * groupe
    if (!grand && rand() > 0.35 + 0.6 * groupe) continue
    const { x, z } = rive(a, 1.02 + (rand() - 0.42) * (grand ? 0.07 : 0.15))
    const r = (grand ? 0.075 + rand() ** 2 * 0.13 : 0.014 + rand() ** 2 * 0.055) * echelle
    const couleur = pierres[Math.floor(rand() * pierres.length)], ton = 0.72 + rand() * 0.4
    const lx = r * (0.8 + 0.5 * rand()), ly = r * (0.42 + 0.3 * rand()), lz = r * (0.6 + 0.4 * rand())
    const angle = rand() * tour, c = Math.cos(angle), f = Math.sin(angle), g = rand() * 100
    const s = sol.suivant()
    for (let k = 0; k < brut.count; k++) {
      const bx = brut.getX(k), by = brut.getY(k), bz = brut.getZ(k)
      // Bosses et arêtes : le même relief pour les sommets confondus de deux facettes.
      const bosse = 0.86 + 0.17 * Math.sin(3.1 * bx + g) * Math.cos(2.7 * bz - g) + 0.11 * Math.sin(5.3 * by + 2 * g + 4 * bx)
      const px = bx * lx * bosse, pz = bz * lz * bosse, py = by * ly * bosse
      // Pied humide et moussu, dessus délavé par la pluie.
      sol.sommet(x + px * c - pz * f, 0.022 + py + ly * 0.28, z + px * f + pz * c, couleur, ton * (0.45 + 0.55 * Math.min(1, Math.max(0, 0.75 + by))))
      sol.indices.push(s + k)
    }
  }
  bloc.dispose()
  const rives = sol.fermer()

  // Plantes : rubans recourbés pour les feuilles d'iris et les pétales.
  function dessiner(e: Etape) {
    const { sommet, indices, suivant, fermer } = chantier()
    function lame(x: number, y: number, z: number, a: number, h: number, port: number, largeur: number, couleur: number) {
      const s = suivant()
      for (let j = 0; j <= 4; j++) {
        const t = j / 4
        const d = port * t * t
        const b = largeur * (j === 4 ? 0.015 : 0.45 + Math.sin(Math.PI * t) * 0.55)
        for (const sens of [-1, 1]) {
          sommet(x + Math.cos(a) * d + sens * b * Math.sin(a), y + h * t - d * 0.45,
            z + Math.sin(a) * d - sens * b * Math.cos(a), couleur, 0.38 + t * 0.74 + sens * 0.11)
        }
        const u = s + 2 * j
        if (j) indices.push(u - 2, u - 1, u, u, u - 1, u + 1)
      }
    }
    function tige(x: number, z: number, y: number, h: number, r: number, couleur: number) {
      const debut = suivant()
      for (let j = 0; j < 6; j++) {
        const dx = r * Math.cos(j * tour / 6), dz = r * Math.sin(j * tour / 6)
        sommet(x + dx, y, z + dz, couleur, 0.63)
        sommet(x + dx, y + h, z + dz, couleur)
        const u = debut + j * 2, v = debut + ((j + 1) % 6) * 2
        indices.push(u, u + 1, v, v, u + 1, v + 1)
        if (j > 0 && j < 5) indices.push(debut + 1, v + 1, u + 1)
      }
    }
    TOUFFES.forEach(([a, taille, iris], t) => {
      for (let i = 0; i < 15; i++) {
        // Chaque tige a son tirage : elle reste en place quand la saison change ses voisines.
        graine = 10000 * (t + 1) + 50 * i
        const { x, z } = rive(a + 0.34 * (rand() - 0.5), 0.86 + rand() * 0.13)
        const h = taille * (0.62 + rand() * 0.5) * echelle
        const fanees = iris ? ROUILLES : PAILLES, basse = iris ? e.glaive : e.roseau
        for (let j = 0; j < 8; j++) {
          const sec = (j * 0.618 + i * 0.37) % 1 < e.sec
          const part = sec ? basse : e.vert
          // Une feuille courte s'étale moins, sinon sa pointe passerait sous terre.
          const haut = h * (0.58 + 0.4 * rand()) * part, port = h * (0.08 + rand() * 0.58) * Math.max(0.4, part)
          lame(x, 0, z, j * 2.4 + i, haut, port, iris ? 0.015 : 0.0085, (sec ? fanees : VERTS)[i % 4])
        }
        if (i % 4 !== 0) continue
        const mort = e.sec > 0.4
        if (iris && mort) continue
        const hampe = h * (mort ? basse : e.vert)
        tige(x, z, 0, hampe, 0.004, (mort ? PAILLES : VERTS)[i % 4])
        if (iris && e.iris) {
          for (let k = 0; k < 6; k++) {
            lame(x, hampe, z, k * tour / 6 + a, k % 2 ? 0.025 : 0.059, k % 2 ? 0.052 : 0.022, 0.016, 0xf0b92c)
          }
        } else if (!iris && e.epis) {
          tige(x, z, hampe, 0.109 * echelle, 0.011, 0x5b3a26)
          tige(x, z, hampe + 0.109 * echelle, 0.029, 0.002, 0x8c6a42)
        }
      }
    })

    // Nénuphars avec échancrure, nervures et quelques fleurs blanches.
    NAPPES.forEach(([a, d], t) => {
      for (let j = 0; j < Math.round(9 * e.nenuphars); j++) {
        graine = 100000 * (t + 1) + 50 * j
        const { x, z } = rive(a + 0.62 * (rand() - 0.5), d + 0.34 * (rand() - 0.5))
        const s = suivant()
        const y = eau + 0.003 + j * 0.0012
        const r = (0.045 + rand() * 0.07) * echelle * e.limbe
        const azimut = rand() * tour
        const c = (e.sec > 0.4 ? [0x8a7a38, 0x5f6a34, 0x9a8240, 0x6f6236] : e.limbe < 1 ? [0x6f6a3a, 0x7a5a3c, 0x66703a, 0x7d6440] : [0x5f7a38, 0x4a6a38, 0x6c7f3e, 0x7a7442])[j % 4]
        sommet(x, y, z, c, 0.7)
        for (let k = 0; k < 21; k++) {
          const t = azimut + k * (tour - 0.37) / 20
          sommet(x + r * Math.cos(t), y + rand() * 0.004, z + r * Math.sin(t) * 0.94, c, k % 2 ? 0.88 : 1.06)
          if (k) indices.push(s, s + k + 1, s + k)
        }
        if (e.fleurs && j === 5 && d < 0.68) {
          for (let k = 0; k < 18; k++) {
            lame(x, y + 0.006, z, 2.4 * k, 0.048 + k * 0.0012, 0.064 - k * 0.0027, 0.014, k > 13 ? 0xffca53 : 0xf6ecdf)
          }
        }
      }
    })
    return fermer()
  }
  // Garder les extrémités des feuilles et des pierres dans le gabarit du plan.
  // Mesuré sur la végétation complète : le contour ne bouge pas d'une saison à l'autre.
  let ex = 1e-3, ez = 1e-3
  for (const g of [rives, dessiner(COMPLET)]) {
    g.computeBoundingBox()
    const { min, max } = g.boundingBox!
    ex = Math.max(ex, max.x, -min.x)
    ez = Math.max(ez, max.z, -min.z)
  }
  const sx = Math.min(1, l / (2 * ex)), sz = Math.min(1, p / (2 * ez))
  for (const g of [bassin, rives]) g.scale(sx, 1, sz)
  return { bassin, rives, planter: (etape: number) => dessiner(ETAPES[etape]).scale(sx, 1, sz) }
}

/** Massifs de la rive : azimut, hauteur en mètres, iris plutôt que massette. */
const TOUFFES = [[4.13, 0.78, 0], [4.71, 0.46, 1], [3.77, 0.55, 0], [2.41, 0.38, 1], [0.32, 0.34, 0]]
/** Nénuphars : azimut et éloignement du centre. */
const NAPPES = [[2.93, 0.53], [5.65, 0.61], [1.73, 0.68]]

const SOMMET = /* glsl */`
varying vec2 vPlace;
varying float vFond;
varying vec3 vMonde;
varying mat3 vRepere;
void main() {
	vPlace = position.xz;
	vFond = uv.y;
	vMonde = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
	vRepere = transpose( mat3( modelMatrix ) );
	gl_Position = projectionMatrix * viewMatrix * vec4( vMonde, 1.0 );
}
`

/**
 * Petite eau dormante : sombre et un peu verte vue d'en haut, miroir du ciel en
 * vue rasante. Sans seconde caméra, chaque rayon réfléchi cherche ce qu'il
 * rencontre : la berge d'en face, puis la lisière, puis le ciel et ses nuages.
 */
const FRAGMENT = /* glsl */`
#include <common>
#include <dithering_pars_fragment>
${CIEL_NUAGEUX}
${BRUME}${AIR}
uniform sampler2D uBruit;
uniform vec3 uGras;
uniform vec2 uDemi;
uniform vec2 uPousse;
uniform float uLisiere;
varying vec2 vPlace;
varying float vFond;
varying vec3 vMonde;
varying mat3 vRepere;
float onde( vec2 m ) {
	return texture2D( uBruit, m / 5.3 ).r * 0.6 + texture2D( uBruit, mat2( 0.6, 0.8, - 0.8, 0.6 ) * m / 2.1 + 0.4 ).g * 0.28;
}
void main() {
	vec3 versOeil = cameraPosition - vMonde;
	float loin = length( versOeil );
	vec3 vue = versOeil / loin;
	// La brise ne ride la surface que par endroits.
	float souffle = smoothstep( 0.35, 0.75, texture2D( uBruit, vMonde.xz / 13.0 + 0.2 ).b );
	const vec2 e = vec2( 0.022, 0.0 );
	vec2 pente = vec2( onde( vMonde.xz + e.xy ) - onde( vMonde.xz - e.xy ), onde( vMonde.xz + e.yx ) - onde( vMonde.xz - e.yx ) );
	pente *= ( 0.10 + 0.55 * souffle ) / ( 1.0 + 0.05 * loin );
	vec3 n = normalize( vec3( - pente.x, 1.0, - pente.y ) );
	vec3 r = reflect( - vue, n );
	r.y = max( r.y, 0.004 );
	r = normalize( r );

	vec3 local = vRepere * r;
	float plat = max( length( local.xz ), 1e-4 );
	vec2 sens = local.xz / plat / uDemi, ici = vPlace / uDemi;
	float a = dot( sens, sens ), b = dot( ici, sens ), c = dot( ici, ici ) - 0.655;
	float portee = ( - b + sqrt( max( 0.0, b * b - a * c ) ) ) / a;
	vec2 borne = ici + sens * portee;
	float azimut = atan( borne.y, borne.x );
	float dentele = texture2D( uBruit, vec2( azimut * 1.9, 0.3 ) ).a;
	float berge = 0.05 + 0.13 * dentele;
	${TOUFFES.map(([a, h, iris]) => `berge = max( berge, ${(h * 0.8).toFixed(2)} * uPousse.${iris ? "y" : "x"} * ( 0.55 + 0.6 * dentele ) * smoothstep( 0.30, 0.10, abs( mod( azimut - ${a.toFixed(2)} + PI, PI2 ) - PI ) ) );`).join("\n\t")}
	float montee = portee * local.y / plat;

	vec3 image = cielNuageux( r );
	float cimes = uLisiere * ( 0.75 + 0.5 * texture2D( uBruit, vec2( atan( r.z, r.x ) * 0.8, 0.7 ) ).r );
	vec3 bois = mix( uGras * 0.55 * ( uVoute + 0.35 * uPlein ), brumeVers( r ), 0.05 );
	image = mix( bois, image, smoothstep( cimes * 0.85, cimes * 1.1 + 0.002, r.y / length( r.xz ) ) );
	float face = max( 0.0, dot( normalize( vec3( - r.x, 0.7, - r.z ) ), uCielSoleil ) );
	vec3 herbe = uGras * 0.8 * ( uVoute * 0.7 + uPlein * face * 0.6 );
	image = mix( herbe, image, smoothstep( berge * 0.7, berge * 1.25, montee ) );

	float fresnel = 0.02 + 0.98 * pow( 1.0 - saturate( dot( n, vue ) ), 5.0 );
	float fond = vFond * 0.75;
	vec3 passe = exp( - vec3( 3.6, 2.7, 4.2 ) * fond * ( 1.0 + 1.0 / max( vue.y, 0.35 ) ) );
	vec3 vase = vec3( 0.085, 0.064, 0.038 ) * ( 0.6 + 0.8 * texture2D( uBruit, vMonde.xz / 1.7 ).r );
	vec3 corps = ( vase * passe + vec3( 0.011, 0.017, 0.009 ) * ( 1.0 - passe ) ) * ( uPlein * uCielSoleil.y + uVoute );
	vec3 couleur = mix( corps, image, fresnel );
	float eclat = max( 0.0, dot( r, uCielSoleil ) );
	couleur += uPlein * fresnel * ( 60.0 * pow( eclat, 2600.0 ) + 2.0 * pow( eclat, 260.0 ) ) * step( 0.0, uCielSoleil.y );
	gl_FragColor = vec4( mix( couleur, brumeVers( - versOeil ), epaisseurAir( loin ) ), 1.0 );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <dithering_fragment>
}
`

function Rives({ geo }: { geo: THREE.BufferGeometry }) {
  const [map, normalMap] = useLoader(THREE.TextureLoader, ["/models/terrain/terre-diff.jpg", "/models/terrain/terre-nor.jpg"])
  // Ces images servent aussi aux planches, avec une autre échelle : ici, des copies qui partagent leurs octets.
  const cartes = React.useMemo(() => [map, normalMap].map((t, i) => {
    const copie = t.clone()
    copie.wrapS = copie.wrapT = THREE.RepeatWrapping
    copie.repeat.setScalar(1)
    copie.colorSpace = i ? THREE.NoColorSpace : THREE.SRGBColorSpace
    copie.anisotropy = 4
    return copie
  }), [map, normalMap])
  React.useEffect(() => () => cartes.forEach(c => c.dispose()), [cartes])
  // La photo de terre donne son grain à la pierre ; la couleur vient des sommets.
  const grain = React.useCallback((shader: THREE.WebGLProgramParametersWithUniforms) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>",
      "diffuseColor.rgb *= 0.25 + 0.75 * min( 1.7, dot( texture2D( map, vMapUv ).rgb, vec3( 0.3, 0.6, 0.1 ) ) / 0.0731 );")
  }, [])
  return (
    <mesh geometry={geo} castShadow receiveShadow>
      <meshStandardMaterial vertexColors map={cartes[0]} normalMap={cartes[1]} normalScale={[0.8, 0.8]} roughness={0.9} envMapIntensity={0.5}
        onBeforeCompile={grain} customProgramCacheKey={cleRives} />
    </mesh>
  )
}
const cleRives = () => "rives"

export function Mare({ l, p, semaine = 28 }: { l: number; p: number; semaine?: number }) {
  const scene = useThree(s => s.scene)
  const etape = etapeRive(semaine)
  const { bassin, rives, planter } = React.useMemo(() => mare(l, p), [l, p])
  const plantes = React.useMemo(() => planter(etape), [planter, etape])
  React.useEffect(() => () => { bassin.dispose(); rives.dispose() }, [bassin, rives])
  React.useEffect(() => () => plantes.dispose(), [plantes])
  const surface = React.useMemo(() => {
    const { uBruit, uGras } = pre(scene)
    return new THREE.ShaderMaterial({
      uniforms: { ...atmosphere(scene), uBruit, uGras, uDemi: { value: new THREE.Vector2(l / 2, p / 2) }, uPousse: { value: new THREE.Vector2(1, 1) } },
      vertexShader: SOMMET, fragmentShader: FRAGMENT, dithering: true,
    })
  }, [scene, l, p])
  React.useEffect(() => () => surface.dispose(), [surface])
  React.useLayoutEffect(() => {
    const { vert, sec, roseau, glaive } = ETAPES[etape]
    surface.uniforms.uPousse.value.set(Math.max(vert, sec > 0.1 ? roseau : 0), Math.max(vert, sec > 0.1 ? glaive : 0))
  }, [surface, etape])
  const unies = <mesh geometry={rives} castShadow receiveShadow><meshStandardMaterial vertexColors roughness={0.9} /></mesh>
  return (
    <>
      <mesh geometry={bassin} material={surface} />
      <Ressource fallback={unies}><Rives geo={rives} /></Ressource>
      <mesh geometry={plantes} castShadow receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.75} envMapIntensity={0.6} side={THREE.DoubleSide} />
      </mesh>
    </>
  )
}
