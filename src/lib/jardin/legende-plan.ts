/**
 * Légende du plan et sélection par espèce. À appeler avec les planches
 * PROJETÉES à la date affichée, jamais avec la campagne entière (FB-FUFTFD).
 */
interface PlancheLegende {
  id: string
  cultures: readonly {
    espece: {
      id: string
      nom?: string | null
      couleur?: string | null
      famille?: { couleur?: string | null } | null
    }
  }[]
}

export interface EntreeLegende {
  especeId: string
  color: string
  name: string
  count: number
}

/** Espèces en place, de la plus fréquente à la moins fréquente. */
export function legendePlan(planches: readonly PlancheLegende[]): EntreeLegende[] {
  const entrees = new Map<string, EntreeLegende>()
  for (const { cultures } of planches) {
    for (const { espece } of cultures) {
      const existante = entrees.get(espece.id)
      if (existante) existante.count++
      else entrees.set(espece.id, {
        especeId: espece.id,
        color: espece.couleur || espece.famille?.couleur || "#22c55e",
        name: espece.nom ?? espece.id,
        count: 1,
      })
    }
  }
  return Array.from(entrees.values()).sort((a, b) => b.count - a.count)
}

/** Identifiants des planches portant chaque espèce. */
export function planchesParEspece(planches: readonly PlancheLegende[]): Map<string, string[]> {
  const parEspece = new Map<string, string[]>()
  for (const planche of planches) {
    for (const { espece } of planche.cultures) {
      const ids = parEspece.get(espece.id) ?? []
      if (!ids.includes(planche.id)) ids.push(planche.id)
      parEspece.set(espece.id, ids)
    }
  }
  return parEspece
}
