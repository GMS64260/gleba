import * as React from "react"
import { useFrame, useThree } from "@react-three/fiber"

import type { Regie } from "./lots"
import { creerVeille } from "./veille"

/** Attente au plus (ms) : une carte graphique perdue ne déclare jamais ses programmes prêts. */
const PATIENCE = 6000

/**
 * Dessine la scène, une fois ses programmes prêts. La carte graphique les prépare
 * de front ; sans cela, chacun fige la page à sa première image, l'un après
 * l'autre. En attendant, l'image précédente reste affichée.
 */
export function Rendu({ regie }: { regie: Regie }) {
  const invalidate = useThree(state => state.invalidate)
  const [veille] = React.useState(creerVeille)
  const minuterie = React.useRef<ReturnType<typeof setTimeout>>(undefined)
  React.useEffect(() => () => {
    clearTimeout(minuterie.current)
    regie.prepare = false
  }, [regie])
  useFrame(({ gl, scene, camera }) => {
    if (regie.prepare) return
    const neufs = veille(scene)
    for (const o of neufs) gl.compile(o, camera, scene)
    const prets = () => (gl.info.programs as unknown as { isReady(): boolean }[] | null)?.every(p => p.isReady()) ?? true
    if (!neufs.length || prets()) { gl.render(scene, camera); return }
    regie.prepare = true
    const fin = performance.now() + PATIENCE
    const attendre = () => {
      if (!prets() && performance.now() < fin) { minuterie.current = setTimeout(attendre, 8); return }
      regie.prepare = false
      invalidate()
    }
    minuterie.current = setTimeout(attendre, 8)
  }, 1)
  return null
}
