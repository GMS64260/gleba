import { afterAll } from 'vitest'

const posees = new Set<ReturnType<typeof setTimeout>>()

export function arreterMinuteries() {
  posees.forEach((minuterie) => clearTimeout(minuterie))
  posees.clear()
}

/**
 * Un toast démonté garde sa minuterie de 5 s (Radix ne l'annule pas). Elle tombait
 * après la fin du fichier, sans `document` : tous les essais verts, la CI en échec.
 * Les minuteries posées par un écran s'arrêtent donc avec son fichier.
 */
if (typeof window !== 'undefined') {
  const poser = globalThis.setTimeout
  globalThis.setTimeout = Object.assign(((...args: Parameters<typeof setTimeout>) => {
    const minuterie = poser(...args)
    posees.add(minuterie)
    return minuterie
  }) as typeof setTimeout, poser)
  afterAll(arreterMinuteries)
}
