import * as THREE from "three"
import { pre } from "../prairie"
import { atmosphere, CIEL_NUAGEUX } from "../voute"

type Programme = Parameters<THREE.Material["onBeforeCompile"]>[0]

/** Réglages d'une paroi claire : verre de serre, vitre d'un bâtiment ou film. */
export interface Reglages {
  /** Force du reflet. 1 : une vitre propre. */
  miroir: number
  /** Éclat maximal du soleil : un pli de profil ne doit pas scintiller. */
  eclat: number
  /** Part de la lumière reçue de derrière qui ressort devant. */
  traverse: number
  /** Voile gagné sur les plis, puis en vue rasante. */
  plis: number
  voile: number
  /** Vitre d'un bâtiment : la pièce se devine derrière. Les sommets portent alors les cotes de la baie. */
  piece?: boolean
}

const DECLARATIONS = /* glsl */`
${CIEL_NUAGEUX}
uniform sampler2D uBruit;
uniform vec3 uGras;
uniform float uLisiere, uMiroir, uEclat, uTraverse, uPlis, uVoile, uPiece;

vec3 coder( vec3 l ) {
	#if defined( TONE_MAPPING )
		l = toneMapping( l );
	#endif
	return linearToOutputTexel( vec4( l, 1.0 ) ).rgb;
}

/** Le pré vu dans une vitre : ses touffes, plus sombre au pied du mur. Sans elles, le carreau serait un aplat vert. */
vec3 preReflete( vec3 d, vec3 p ) {
	float portee = max( p.y, 0.0 ) / max( - d.y, 1e-3 );
	vec2 m = p.xz + d.xz * portee;
	float flou = uPlis > 0.0 ? 5.0 : 0.0, grand = texture2D( uBruit, m / 7.0, flou ).r, petit = texture2D( uBruit, m / 1.3, flou ).g;
	vec3 seche = dot( uGras, vec3( 0.3, 0.6, 0.1 ) ) * vec3( 1.3, 1.08, 0.72 );
	return mix( uGras, seche, 0.3 + 0.5 * grand ) * ( 0.35 + 0.8 * petit ) * mix( 0.4, 1.0, smoothstep( 0.2, 3.5, portee * length( d.xz ) ) );
}

/** Ce que la paroi reflète en p : le ciel et les nuages de la scène, la lisière, le pré. */
vec3 paysage( vec3 d, vec3 p ) {
	float cimes = uLisiere * ( 0.7 + 0.6 * texture2D( uBruit, vec2( atan( d.z, d.x ) * 0.8, 0.7 ) ).r );
	vec3 bois = uGras * 0.6 * ( uVoute + 0.4 * uPlein );
	// Un film diffuse : il ne renvoie du ciel qu'une clarté, sans le dessin des nuages.
	float flou = uPlis > 0.0 ? 0.2 : 0.0;
	vec3 ciel = uPlis > 0.0 ? mix( couleurCiel( vec3( d.x, max( d.y, 0.0 ), d.z ), 1.0 ), uVoute * 1.25 + uPlein * 0.35, 0.4 * uCouvert ) : cielNuageux( d );
	vec3 image = mix( bois, ciel, smoothstep( cimes - 0.006 - flou, cimes + 0.012 + flou, d.y ) );
	return mix( preReflete( d, p ) * ( uVoute + uPlein * max( uCielSoleil.y, 0.0 ) ), image, smoothstep( - 0.02 - flou, 0.003 + flou * 0.5, d.y ) );
}

/**
 * Pièce de trois mètres et demi derrière une vitre : murs à la chaux, terre
 * battue, plafond de bois. Le jour n'y entre que par la baie ; quand le soleil la
 * prend de face, il dessine sa tache au sol ou sur un mur.
 */
vec3 piece( vec2 ici, vec2 baie, float allege, vec3 d, vec3 soleil ) {
	vec3 bas = vec3( - 1.75, - allege, 0.0 ), haut = vec3( 1.75, max( 2.45 - allege, baie.y + 0.25 ), 3.4 );
	vec3 p = vec3( ici, 0.0 );
	vec3 t = ( mix( bas, haut, step( 0.0, d ) ) - p ) / ( abs( d ) + 1e-4 ) * sign( d + 1e-6 );
	float portee = min( t.x, min( t.y, t.z ) );
	vec3 q = p + d * portee, n;
	vec3 teinte = vec3( 0.40, 0.37, 0.31 ) * ( 0.7 + 0.6 * texture2D( uBruit, ( q.xy + q.zz ) * 0.21 ).r );
	if ( t.x <= portee ) n = vec3( - sign( d.x ), 0.0, 0.0 );
	else if ( t.z <= portee ) n = vec3( 0.0, 0.0, - 1.0 );
	else { n = vec3( 0.0, - sign( d.y ), 0.0 ); teinte = d.y < 0.0 ? vec3( 0.15, 0.115, 0.08 ) : vec3( 0.085, 0.06, 0.04 ); }
	vec3 vers = vec3( 0.0, baie.y * 0.5, 0.0 ) - q;
	float r2 = dot( vers, vers ) + 0.25;
	vers /= sqrt( r2 );
	float jour = baie.x * baie.y * ( 0.9 * max( 0.0, - vers.z ) * max( 0.0, dot( n, vers ) ) / r2 + 0.05 );
	vec3 image = teinte * ( uVoute + 0.25 * uPlein ) * jour;
	if ( soleil.z > 0.02 ) {
		vec2 trou = q.xy + soleil.xy * q.z / soleil.z, bord = 0.012 + 0.02 * vec2( q.z );
		vec2 dedans = smoothstep( - bord, bord, vec2( baie.x * 0.5 - abs( trou.x ), min( trou.y, baie.y - trou.y ) ) );
		image += teinte * uPlein * 0.8 * dedans.x * dedans.y * max( 0.0, dot( n, vec3( soleil.xy, - soleil.z ) ) );
	}
	return image;
}
`

const IMAGE = /* glsl */`
	vec3 oeil = normalize( vViewPosition );
	float ombre = 1.0 - clamp( dot( oeil, normal ), 0.0, 1.0 ), biais = ombre * ombre;
	float schlick = 0.04 + 0.96 * biais * biais * ombre;
	// Les deux faces de la paroi renvoient chacune leur part.
	float reflet = min( 1.0, uMiroir * 2.0 * schlick / ( 1.0 + schlick ) );
	vec3 vers = - inverseTransformDirection( oeil, viewMatrix ), place = cameraPosition + vers * length( vViewPosition );
	vec3 eclat = paysage( inverseTransformDirection( reflect( - oeil, normal ), viewMatrix ), place ) * reflet + min( reflectedLight.directSpecular, vec3( uEclat ) );
	float corps = diffuseColor.a, pli = clamp( ( 1.0 - abs( dot( normal, nonPerturbedNormal ) ) ) * uPlis, 0.0, 0.3 );
	corps += ( 1.0 - corps ) * pli;
	corps += ( 1.0 - corps ) * biais * uVoile;
	vec3 matiere = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
	// Un film renvoie mieux le bleu : sous un soleil bas, il reste plus blanc que les murs.
	if ( uPlis > 0.0 ) matiere = mix( matiere, dot( matiere, vec3( 0.3, 0.6, 0.1 ) ) * vec3( 0.98, 1.0, 1.03 ), 0.5 );
	if ( uPiece > 0.5 ) {
		vec3 dehors = inverseTransformDirection( nonPerturbedNormal, viewMatrix );
		vec3 droite = normalize( cross( vec3( 0.0, 1.0, 0.0 ), dehors ) );
		float allege = place.y - vNormalMapUv.y;
		matiere = piece( vNormalMapUv, vColor.rg, allege, vec3( dot( vers, droite ), vers.y, - dot( vers, dehors ) ),
			vec3( dot( uCielSoleil, droite ), uCielSoleil.y, dot( uCielSoleil, dehors ) ) ) * vColor.b * ( 1.0 - reflet );
		// Poussière des vieilles vitres, amassée dans les angles.
		vec2 bord = vec2( vColor.r * 0.5 - abs( vNormalMapUv.x ), min( vNormalMapUv.y, vColor.g - vNormalMapUv.y ) );
		float sale = texture2D( uBruit, vNormalMapUv * vec2( 0.9, 0.35 ) + place.xz * 0.13 ).b;
		matiere += ( 0.012 + 0.014 * sale + 0.05 * sale * smoothstep( 0.12, 0.0, min( bord.x, bord.y ) ) ) * vec3( 1.0, 0.97, 0.9 ) * ( uVoute + 0.35 * uPlein );
	}
	// L'écran mélange des couleurs déjà développées. On développe donc la paroi posée
	// sur un fond moyen, puis on en retire ce fond : un reflet de quelques pour cent
	// garde sa vraie force au lieu de blanchir ce qu'on voit au travers.
	float opacite = corps + ( 1.0 - corps ) * reflet;
	const vec3 FOND = vec3( 0.11 );
	vec3 couleur = coder( matiere * corps + eclat + ( 1.0 - opacite ) * FOND ) - ( 1.0 - opacite ) * coder( FOND );
	couleur = max( couleur, vec3( 0.0 ) );
	// Très éclairée, la paroi cache le fond au lieu de s'y ajouter : devant un nuage, tout virerait au blanc pur.
	gl_FragColor = vec4( couleur, min( 1.0, max( opacite, max( couleur.r, max( couleur.g, couleur.b ) ) / 0.93 ) ) );
`

/** La lumière traverse un film : un pli éclairé par derrière reste clair. Le soleil ne s'y mire que devant. */
const LUMIERE = THREE.ShaderChunk.lights_phong_pars_fragment
  .replace("float dotNL = saturate( dot( geometryNormal, directLight.direction ) );",
    "float versSoleil = dot( geometryNormal, directLight.direction );\n\tfloat dotNL = max( versSoleil, - uTraverse * versSoleil );")
  .replace("reflectedLight.directSpecular += irradiance", "reflectedLight.directSpecular += step( 0.0, versSoleil ) * irradiance")

/** Un seul programme pour le verre, les vitres et le film : seuls leurs réglages changent. */
export function refleter(scene: THREE.Scene, { miroir, eclat, traverse, plis, voile, piece = false }: Reglages) {
  const { uBruit, uGras } = pre(scene)
  return (shader: Programme) => {
    Object.assign(shader.uniforms, atmosphere(scene), {
      uBruit, uGras, uMiroir: { value: miroir }, uEclat: { value: eclat }, uTraverse: { value: traverse },
      uPlis: { value: plis }, uVoile: { value: voile }, uPiece: { value: piece ? 1 : 0 },
    })
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <lights_phong_pars_fragment>", DECLARATIONS + LUMIERE)
      .replace("#include <envmap_fragment>", "")
      .replace("#include <opaque_fragment>", IMAGE)
      .replace("#include <tonemapping_fragment>", "")
      .replace("#include <colorspace_fragment>", "")
      .replace("#include <premultiplied_alpha_fragment>", "")
  }
}
export const cleParoi = () => "bati-paroi"
