import * as THREE from "three"

/**
 * Matières des modèles GLB du jardin. Les limbes laissent passer la lumière,
 * ont un revers plus clair et gardent leur densité de loin.
 *
 * Le canal bleu de la carte rugosité-métal porte la transparence du limbe :
 * une plante n'est jamais métallique (`metallicFactor` à 0), ce canal est libre.
 */
const DECLARATIONS = /* glsl */`
float traverseLimbe = 0.42;
float niveauLimbe = 0.0;
float brindille = 0.0;
vec3 teinteLimbe = vec3( 0.0 );
vec3 fuiteLimbe = vec3( 0.0 );
`

const REVERS = /* glsl */`
#ifdef USE_MAP
	// Les niveaux réduits d'une texture découpée s'éclaircissent : sans cette
	// correction, une couronne se vide quand elle s'éloigne.
	vec2 texelLimbe = vMapUv * vec2( textureSize( map, 0 ) );
	vec2 pasX = dFdx( texelLimbe ), pasY = dFdy( texelLimbe );
	niveauLimbe = max( 0.0, 0.5 * log2( max( dot( pasX, pasX ), dot( pasY, pasY ) ) ) );
	diffuseColor.a *= 1.0 + 0.25 * niveauLimbe;
#endif
// Part de vert de la teinte, la même au soleil et dans l'ombre de la couronne :
// une feuille d'automne ou une fleur garde sa couleur au travers.
float vertLimbe = smoothstep( 0.04, 0.4, 1.0 - max( diffuseColor.b, diffuseColor.r * 0.82 ) / max( diffuseColor.g, 0.001 ) );
if ( ! gl_FrontFacing ) {
	float clarteLimbe = dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) );
	diffuseColor.rgb = mix( diffuseColor.rgb, clarteLimbe * vec3( 1.06, 1.22, 0.86 ), REVERS_PALE * vertLimbe );
}
// Le vert des cartes est celui d'une feuille isolée, à plat : une couronne est plus sourde.
diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.95, 0.82, 1.1 ), vertLimbe );
// Au travers d'une feuille, le vert domine à peine le rouge : c'est ce qui la dore au couchant.
teinteLimbe = diffuseColor.rgb * mix( vec3( 1.0 ), vec3( 1.42, 1.34, 0.45 ), vertLimbe );
`

/** Lu dans les cartes : ce que chaque point laisse passer, et s'il s'agit de bois trop fin pour avoir un relief. */
const NATURE = /* glsl */`
// Taille d'un pixel sur la plante, en doublements depuis 0,7 mm : la même que le
// modèle soit détaillé ou léger, quelle que soit la définition de ses textures.
float reculLimbe = max( 0.0, log2( max( length( dFdx( vViewPosition ) ), length( dFdy( vViewPosition ) ) ) / 0.0007 ) );
#ifdef USE_METALNESSMAP
	traverseLimbe = texelMetalness.b;
	brindille = ( 1.0 - smoothstep( 0.04, 0.14, traverseLimbe ) ) * ( 1.0 - vertLimbe ) * smoothstep( 0.3, 1.8, reculLimbe );
#endif
// À l'ombre d'une autre feuille, il reste un peu de soleil verdi ; entre des feuilles
// d'or, et plus encore entre des pétales blancs, la lumière rebondit.
fuiteLimbe = mix( vec3( ( 0.4 + 0.6 * dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) ) ) * traverseLimbe ), vec3( 0.08, 0.077, 0.022 ), vertLimbe );
// De loin, un feuillage est mat : ses feuilles renvoient la lumière en tous sens. Le revers l'est toujours.
roughnessFactor = min( 1.0, roughnessFactor + MATITE * reculLimbe );
if ( ! gl_FrontFacing ) roughnessFactor = max( roughnessFactor, 0.85 );
roughnessFactor = mix( roughnessFactor, 1.0, brindille );
// L'écorce lisse d'un cylindre renvoie un peu de ciel sur toute sa largeur : d'où le gris des rameaux nus.
diffuseColor.rgb = mix( diffuseColor.rgb, 0.8 * diffuseColor.rgb + vec3( 0.034, 0.041, 0.05 ), brindille );
`

/** Le bord du découpage passe au milieu du pixel : three le rogne d'un demi-pixel, trop pour un feuillage lointain. */
const DECOUPE = /* glsl */`
#if defined( USE_ALPHATEST ) && defined( ALPHA_TO_COVERAGE )
	float alphaLimbe = diffuseColor.a, penteLimbe = fwidth( alphaLimbe );
	diffuseColor.a = clamp( ( alphaLimbe - alphaTest ) / max( penteLimbe, 0.0001 ) + 0.5, 0.0, 1.0 );
	#ifdef VOILE
		// Des aiguilles plus fines qu'un pixel voilent sans boucher : là où l'alpha est uni et moyen,
		// il dit la part couverte. Sans cela, un rameau de sapin devient une grande feuille pleine.
		float voileLimbe = smoothstep( 0.6, 2.2, niveauLimbe ) * ( 1.0 - smoothstep( 0.12, 0.4, penteLimbe ) );
		diffuseColor.a = mix( diffuseColor.a, min( 1.0, 1.2 * alphaLimbe / ( 1.0 + 0.25 * niveauLimbe ) ), voileLimbe );
	#endif
	#ifdef RAMEAUX
		// Un rameau peint sur une carte ne s'étire pas en lame quand on la voit par la tranche.
		vec3 planRameau = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
		diffuseColor.a *= smoothstep( 0.06, 0.32, abs( dot( planRameau, normalize( vViewPosition ) ) ) );
	#endif
	if ( diffuseColor.a == 0.0 ) discard;
#else
	#include <alphatest_fragment>
#endif
`

const TRANSMISSION = /* glsl */`
void RE_Direct_Limbe( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	float derriere = saturate( - dot( geometryNormal, directLight.direction ) );
	float face = pow( saturate( dot( geometryViewDir, - directLight.direction ) ), 3.0 );
	reflectedLight.directDiffuse += directLight.color * ( derriere * ( 0.75 + 0.9 * face ) * traverseLimbe ) * BRDF_Lambert( teinteLimbe );
	// Une brindille est ronde : sa part éclairée dépend du soleil et du regard, pas de la carte qui la porte.
	float phase = acos( clamp( dot( geometryViewDir, directLight.direction ), - 1.0, 1.0 ) );
	float ronde = 0.2 * ( ( PI - phase ) * cos( phase ) + sin( phase ) );
	reflectedLight.directDiffuse += directLight.color * brindille * ( ronde - saturate( dot( geometryNormal, directLight.direction ) ) ) * BRDF_Lambert( material.diffuseColor );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Limbe
`

/** Le ciel éclaire aussi l'autre face, et passe au travers. */
const CIEL_AU_TRAVERS = /* glsl */`
#if defined( USE_LIGHT_PROBES )
	vec3 cielDerriere = getLightProbeIrradiance( lightProbe, - geometryNormal );
	reflectedLight.indirectDiffuse += cielDerriere * ( 0.7 * traverseLimbe ) * BRDF_Lambert( teinteLimbe );
	reflectedLight.indirectDiffuse += 0.5 * brindille * ( cielDerriere - getLightProbeIrradiance( lightProbe, geometryNormal ) ) * BRDF_Lambert( material.diffuseColor );
#endif
`

/**
 * L'ombre propre peinte sur les sommets retire aussi les reflets : au cœur
 * d'une couronne, une feuille ou une branche ne reflète plus le ciel.
 */
const REFLETS_ABRITES = /* glsl */`
#if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR )
	reflectedLight.indirectSpecular *= smoothstep( 0.35, 1.0, max( vColor.r, vColor.g ) );
#endif
`

/**
 * three écarte l'ombre reçue le long de la normale. Une feuille éclairée par
 * derrière se trouverait alors dans sa propre ombre, et rien ne la traverserait :
 * l'écart se fait vers le soleil, quelle que soit la face.
 */
const ECART_OMBRE = /* glsl */`
#if NUM_DIR_LIGHT_SHADOWS > 0
	vec3 versSoleil = - normalize( vec3( directionalShadowMatrix[ 0 ][ 0 ].z, directionalShadowMatrix[ 0 ][ 1 ].z, directionalShadowMatrix[ 0 ][ 2 ].z ) );
	shadowWorldNormal = normalize( shadowWorldNormal * ( dot( shadowWorldNormal, versSoleil ) < 0.0 ? - 1.0 : 1.0 ) + versSoleil ) * 1.2;
#endif
vec4 shadowWorldPosition;`

type Compilation = THREE.Material["onBeforeCompile"]

const abriter: Compilation = shader => {
  shader.fragmentShader = shader.fragmentShader.replace("#include <aomap_fragment>", "#include <aomap_fragment>" + REFLETS_ABRITES)
}

const eclairer: Compilation = (shader, rendu) => {
  abriter(shader, rendu)
  shader.vertexShader = shader.vertexShader
    .replace("#include <shadowmap_vertex>", () => THREE.ShaderChunk.shadowmap_vertex.replace("vec4 shadowWorldPosition;", ECART_OMBRE))
  // Selon l'éclairage de la scène, l'ombre du soleil vient d'une carte ou de deux.
  const lumieres = THREE.ShaderChunk.lights_fragment_begin
    .replace("directLight.color *= ombreSoleil();", "directLight.color *= mix( fuiteLimbe, vec3( 1.0 ), ombreSoleil() );")
    .replace(/directLight\.color \*= (\( directLight\.visible && receiveShadow \)) \? (getShadow\( directionalShadowMap[^;]*) : 1\.0;/,
      "directLight.color *= $1 ? mix( fuiteLimbe, vec3( 1.0 ), $2 ) : vec3( 1.0 );")
  shader.fragmentShader = shader.fragmentShader
    // Sur une carte graphique sans anticrénelage, une couverture partielle se dessine pleine : pas de voile.
    .replace("#include <common>", "#include <common>" + (rendu?.getContextAttributes?.()?.antialias === false ? "" : "\n#define VOILE") + DECLARATIONS)
    .replace("#include <color_fragment>", "#include <color_fragment>" + REVERS)
    .replace("#include <alphatest_fragment>", DECOUPE)
    .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>" + NATURE)
    .replace("#include <lights_physical_pars_fragment>", "#include <lights_physical_pars_fragment>" + TRANSMISSION)
    .replace("#include <lights_fragment_begin>", () => lumieres)
    .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>" + CIEL_AU_TRAVERS)
}

export const estLimbe = (m: THREE.Material) => m.name.startsWith("Limbes")
/** Crinières et grandes plumes : découpées comme des feuilles, mais opaques à la lumière. */
const estPhanere = (m: THREE.Material) => /^(Franges|Plumes)/.test(m.name)

/**
 * À appliquer une fois à chaque matériau d'un modèle chargé.
 * `rameaux` : le feuillage d'un arbre, peint par rameaux entiers sur des cartes ;
 * une copie garde celui de son modèle.
 */
export function preparerMateriau(m: THREE.Material, rameaux: boolean = m.userData.rameaux === true) {
  if (!(m instanceof THREE.MeshStandardMaterial)) return
  m.userData.rameaux = rameaux
  for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = 4
  m.onBeforeCompile = abriter
  m.customProgramCacheKey = () => "plante"
  if (!estLimbe(m) && !estPhanere(m)) return
  m.side = THREE.DoubleSide
  m.alphaToCoverage = m.alphaTest > 0
  // La couverture se règle par l'alpha écrit : sans ce mélange, il resterait dans
  // l'image et le fond de la page passerait au travers des bords de feuille.
  m.blending = THREE.CustomBlending
  m.blendSrc = THREE.OneFactor
  m.blendDst = THREE.ZeroFactor
  m.blendSrcAlpha = THREE.ZeroFactor
  m.blendDstAlpha = THREE.OneFactor
  if (!estLimbe(m)) return
  // Des cartes tournées en tous sens montrent trop de revers : l'arbre vrai tend ses feuilles au jour.
  m.defines = { ...m.defines, REVERS_PALE: rameaux ? "0.2" : "0.5", MATITE: rameaux ? "0.14" : "0.06", ...(rameaux && { RAMEAUX: "" }) }
  m.onBeforeCompile = eclairer
  m.customProgramCacheKey = () => "limbe"
}
