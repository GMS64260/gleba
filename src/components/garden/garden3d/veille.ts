import type * as THREE from "three"

/**
 * Objets dont la matière n'a encore jamais été dessinée. Les reflets et le nombre
 * d'ombres changent tous les programmes : la scène entière est alors à refaire.
 */
export function creerVeille() {
  const vues = new WeakSet<THREE.Material>()
  let reglage = ""
  return (scene: THREE.Scene): THREE.Object3D[] => {
    const neufs: THREE.Object3D[] = []
    let ombres = 0
    scene.traverse(o => {
      if (o.castShadow && (o as THREE.Light).isLight) ombres++
      const { material } = o as Partial<THREE.Mesh>
      if (!material) return
      let neuve = false
      for (const m of Array.isArray(material) ? material : [material]) {
        if (vues.has(m)) continue
        vues.add(m)
        neuve = true
      }
      if (neuve) neufs.push(o)
    })
    const avant = reglage
    reglage = `${ombres}/${scene.environment !== null}`
    return reglage === avant ? neufs : [scene]
  }
}
