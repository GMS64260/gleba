"use client"

import * as React from "react"

const CLE = "gleba:verger:decisions-reportees"

/** Clé d'une seule proposition, quand on n'en remet qu'une partie à plus tard. */
export const cleDecision = (operationId: number) => `op:${operationId}`

/**
 * Propositions du calendrier remises à plus tard sur cet appareil. Rien n'est
 * décidé pour autant : ailleurs, elles restent à décider. La clé d'un lot porte
 * son échéance, la saison suivante revient donc d'elle-même.
 */
export function useDecisionsReportees() {
  const [reportes, setReportes] = React.useState<ReadonlySet<string>>(() => new Set())
  React.useEffect(() => {
    try {
      const lues: unknown = JSON.parse(window.localStorage.getItem(CLE) ?? "[]")
      if (Array.isArray(lues)) setReportes(new Set(lues.filter((c): c is string => typeof c === "string")))
    } catch {
      // Stockage refusé ou illisible : tout reste à décider.
    }
  }, [])
  const reporter = React.useCallback((cles: readonly string[]) => {
    setReportes((avant) => {
      const apres = new Set([...avant, ...cles])
      try {
        window.localStorage.setItem(CLE, JSON.stringify([...apres].slice(-1000)))
      } catch {
        // Sans stockage, le report vaut pour cette visite.
      }
      return apres
    })
  }, [])
  return { reportes, reporter }
}
