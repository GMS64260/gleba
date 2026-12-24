/** La scène exige WebGL 2 ; le contexte d'essai est rendu aussitôt (FB-RDWXH6). */
export function webglDisponible(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2")
    if (!gl) return false
    gl.getExtension("WEBGL_lose_context")?.loseContext()
    return true
  } catch {
    return false
  }
}
