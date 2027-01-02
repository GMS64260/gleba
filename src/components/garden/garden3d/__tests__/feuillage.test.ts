import { describe, expect, it } from "vitest"
import * as THREE from "three"
import "../voute"
import { preparerMateriau } from "../feuillage"
import { preparerFondu } from "../fondu"

/** Le shader tel que three le compilera : retouches appliquées, morceaux inclus. */
function compiler(m: THREE.Material, antialias = true) {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.physical
  const shader = { vertexShader, fragmentShader, uniforms: {} }
  m.onBeforeCompile(shader as never, { getContextAttributes: () => ({ antialias }) } as never)
  const inclure = (texte: string): string => texte.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (_, nom: keyof typeof THREE.ShaderChunk) => inclure(THREE.ShaderChunk[nom]))
  return { sommets: inclure(shader.vertexShader), pixels: inclure(shader.fragmentShader) }
}
const matiere = (name: string) => new THREE.MeshStandardMaterial({ name, alphaTest: 0.42, vertexColors: true })

describe("matière des limbes", () => {
  it("s’accroche à three et à l’éclairage de la scène", () => {
    // Chaque retouche remplace un passage précis : s'il change ailleurs, l'effet disparaîtrait sans erreur.
    const m = matiere("Limbes • essai")
    preparerMateriau(m, true)
    const { sommets, pixels } = compiler(m)
    expect(sommets).toContain("versSoleil")
    for (const extrait of [
      "float traverseLimbe = 0.42;", "vertLimbe = smoothstep", "traverseLimbe = texelMetalness.b;", "planRameau",
      "#define RE_Direct RE_Direct_Limbe", "mix( fuiteLimbe, vec3( 1.0 ), ombreSoleil() )", "cielDerriere", "indirectSpecular *= smoothstep",
    ]) expect(pixels).toContain(extrait)
    // La transmission doit être connue avant l'éclairage, et la nature du point avant sa rugosité.
    const ordre = ["float traverseLimbe", "vertLimbe = smoothstep", "traverseLimbe = texelMetalness.b", "material.diffuseColor = diffuseColor", "fuiteLimbe, vec3( 1.0 )", "cielDerriere"].map(e => pixels.indexOf(e))
    expect(ordre).toEqual([...ordre].sort((a, b) => a - b))
  })

  it("s’accroche aussi aux ombres ordinaires de three", () => {
    const morceau = THREE.ShaderChunk.lights_fragment_begin
    THREE.ShaderChunk.lights_fragment_begin = "directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], 1.0 ) : 1.0;"
    try {
      const m = matiere("Limbes • essai")
      preparerMateriau(m)
      expect(compiler(m).pixels).toContain("? mix( fuiteLimbe, vec3( 1.0 ), getShadow( directionalShadowMap[ i ], 1.0 ) ) : vec3( 1.0 );")
    } finally {
      THREE.ShaderChunk.lights_fragment_begin = morceau
    }
  })

  it("ne voile les aiguilles lointaines que si la carte graphique lisse les bords", () => {
    // Sans anticrénelage, une couverture partielle se dessine pleine : chaque rameau deviendrait un carton.
    const m = matiere("Limbes • essai")
    preparerMateriau(m)
    expect([true, false].map(lisse => compiler(m, lisse).pixels.includes("#define VOILE"))).toEqual([true, false])
  })

  it("laisse le bois et les fruits opaques", () => {
    for (const nom of ["Bois • essai", "Fruits • essai"]) {
      const m = matiere(nom)
      preparerMateriau(m)
      expect(m.side).toBe(THREE.FrontSide)
      expect(compiler(m).pixels).not.toContain("traverseLimbe")
      expect(compiler(m).pixels).toContain("indirectSpecular *= smoothstep")
    }
  })

  it("adoucit le bord des crins et des plumes, sans les laisser traverser par la lumière", () => {
    for (const nom of ["Franges", "Plumes"]) {
      const m = matiere(nom), feuille = matiere("Limbes • essai")
      preparerMateriau(m)
      preparerMateriau(feuille)
      expect([m.side, m.alphaToCoverage, m.blending, m.blendDst]).toEqual([feuille.side, feuille.alphaToCoverage, feuille.blending, feuille.blendDst])
      expect(m.alphaToCoverage).toBe(true)
      expect(compiler(m).pixels).not.toContain("traverseLimbe")
    }
  })

  it("garde ses réglages d’arbre dans une copie, sauf demande contraire", () => {
    const m = matiere("Limbes • essai")
    preparerMateriau(m, true)
    const copie = m.clone(), haie = m.clone()
    preparerMateriau(copie)
    preparerMateriau(haie, false)
    expect([m, copie, haie].map(x => "RAMEAUX" in x.defines!)).toEqual([true, true, false])
  })

  it("compile à part un matériau qui sait se fondre, une seule fois", () => {
    const m = matiere("Limbes • essai")
    preparerMateriau(m)
    preparerFondu(m)
    preparerFondu(m)
    expect(m.customProgramCacheKey()).toBe("limbe/fondu")
    const { sommets, pixels } = compiler(m)
    expect(sommets.split("varying float vFondu;")).toHaveLength(2)
    expect(sommets).toContain("floor( instanceColor.r / 4.0 )")
    expect(pixels.split("float trame =")).toHaveLength(2)
    expect(pixels).toContain("RE_Direct_Limbe")
  })
})
