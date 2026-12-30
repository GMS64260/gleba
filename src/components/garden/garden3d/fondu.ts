import type * as THREE from "three"

/**
 * Passage d'un modèle à l'autre, pour un pied vu de plus près ou qui change de
 * stade. Les deux sont dessinés un instant, chacun sur ses pixels : la trame de
 * l'un est le complément de celle de l'autre, sans trou ni superposition.
 *
 * L'avancement voyage dans la teinte de l'instance, seule donnée que three garde
 * par InstancedMesh : par pas de 4, bien au-dessus d'une teinte.
 */
const PAS = 4, CRANS = 63

/** À ajouter au rouge de la teinte ; 0 pour un pied entier. */
export function coderFondu(presence: number, arrive: boolean) {
  if (presence >= 1) return 0
  // 1 à 64 : arrive ; 65 à 128 : se retire devant ce qui arrive.
  return PAS * (1 + Math.round(CRANS * (arrive ? presence : 1 - presence)) + (arrive ? 0 : CRANS + 1))
}

const DECODER = /* glsl */`
vFondu = 0.0;
#ifdef USE_INSTANCING_COLOR
	vFondu = floor( instanceColor.r / ${PAS}.0 );
	vColor.r *= 1.0 - ${PAS}.0 * vFondu / instanceColor.r;
#endif
`

const TRAME = /* glsl */`
if ( vFondu > 0.5 ) {
	float trame = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
	bool part = vFondu > ${CRANS + 1}.5;
	float montre = ( vFondu - ( part ? ${CRANS + 2}.0 : 1.0 ) ) / ${CRANS}.0;
	if ( part ? trame < montre : trame >= montre ) discard;
}
`

const prets = new WeakSet<THREE.Material>()

/** À appeler sur tout matériau d'un InstancedMesh dont la teinte porte un fondu, avant son premier dessin. */
export function preparerFondu(m: THREE.Material) {
  if (prets.has(m)) return
  prets.add(m)
  const avant = m.onBeforeCompile, cle = m.customProgramCacheKey()
  m.onBeforeCompile = (shader, rendu) => {
    avant.call(m, shader, rendu)
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vFondu;")
      .replace("#include <color_vertex>", "#include <color_vertex>" + DECODER)
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vFondu;")
      .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>" + TRAME)
  }
  m.customProgramCacheKey = () => cle + "/fondu"
}
