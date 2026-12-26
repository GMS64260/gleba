"use client"

import * as React from "react"

import { GardenView } from "@/components/garden/GardenView"
import { useFondPlan } from "@/hooks/use-fond-plan"
import { useSettings } from "@/hooks/use-settings"
import type { PlanVignetteDonnees } from "@/lib/accueil/types"
import { croissanceCulture } from "@/lib/plan-croissance"

type Planches = React.ComponentProps<typeof GardenView>["planches"]

export interface PlanVivantProps {
  plan: PlanVignetteDonnees
  onPret?: () => void
}

/**
 * Le plan 2D en lecture seule. La composition contient déjà les positions,
 * les arbres et les objets. Seules les silhouettes des cultures demandent
 * le détail des planches. En cas d'échec, la vignette reste visible.
 */
export function PlanVivant({ plan, onPret }: PlanVivantProps) {
  const { fond, loading } = useFondPlan()
  const { plancheColor } = useSettings()
  const [detail, setDetail] = React.useState<Map<string, Planches[number]> | null>(null)
  const avecPlanches = plan.planches.length > 0

  React.useEffect(() => {
    if (!avecPlanches) return
    const controleur = new AbortController()
    fetch("/api/jardin", { signal: controleur.signal })
      .then(async (r) => {
        if (!r.ok) return
        const data: Planches = await r.json()
        const aujourdhui = new Date()
        const lignes = new Map<string, Planches[number]>()
        for (const p of data) {
          lignes.set(p.id, {
            ...p,
            cultures: (p.cultures ?? [])
              .map((c) => ({ ...c, croissance: croissanceCulture(c as unknown as Parameters<typeof croissanceCulture>[0], aujourdhui) }))
              .filter((c) => c.croissance !== null),
          })
        }
        if (!controleur.signal.aborted) setDetail(lignes)
      })
      .catch(() => { /* Repli sur la vignette de l'accueil. */ })
    return () => controleur.abort()
  }, [avecPlanches])

  const planches = React.useMemo(() => plan.planches.map(p => {
    const ligne = detail?.get(p.id)
    return { ...p, ilot: null, type: ligne?.type, cultures: ligne?.cultures ?? [] }
  }), [plan.planches, detail])
  const objets = React.useMemo(() => plan.objets.map(o => ({
    ...o, nom: null, couleur: o.couleur ?? null,
  })), [plan.objets])
  const arbres = React.useMemo(() => plan.arbres.map(a => ({
    ...a, nom: "", espece: null, variete: null, type: a.type ?? "fruitier", couleur: a.couleur ?? null,
  })), [plan.arbres])
  const pret = !loading && (!avecPlanches || !!detail) && (!plan.fondGlobal || !!fond?.image)
  React.useEffect(() => {
    if (pret) onPret?.()
  }, [pret, onPret])

  if (!pret) return null
  return (
    <div className="pointer-events-none h-full w-full" aria-hidden="true">
      <GardenView
        planches={planches}
        objets={objets}
        arbres={arbres}
        layers={{ fond: true, grille: false, etiquettes: false, projectionAdulte: false, associations: false }}
        cadreAffichageSeul
        plancheColor={plancheColor}
        backgroundImage={fond ?? undefined}
      />
    </div>
  )
}
