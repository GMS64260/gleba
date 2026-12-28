"use client"

/** Lots bloqués de l'exploitation et leur journal, en tête de la traçabilité. */

import * as React from "react"
import { GesteBlocage } from "@/components/blocage/GesteBlocage"
import { LigneJournal } from "@/components/blocage/TraceDuLot"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import type { EvenementBlocage } from "@/lib/blocage/trace"

export function LotsBloques() {
  const peutEcrire = usePeutEcrire()
  const [aLever, setALever] = React.useState<EvenementBlocage | null>(null)
  const { donnees, erreur, recharger } = useChargement<EvenementBlocage[]>("blocages", (signal) => lireJson<{ data: EvenementBlocage[] }>("/api/tracabilite/blocages", signal).then((r) => r.data))
  if (erreur) return <div className="mb-4 no-print"><EchecChargement message="Les lots bloqués n’ont pas pu être chargés." onReessayer={() => void recharger()} /></div>
  if (!donnees?.length) return null
  const actifs = donnees.filter((b) => !b.leveLe), leves = donnees.filter((b) => b.leveLe)
  return (
    <Card className="mb-4 no-print">
      <CardHeader className="pb-3"><CardTitle className="text-lg">{actifs.length ? `${actifs.length} ${actifs.length > 1 ? "lots bloqués" : "lot bloqué"}` : "Aucun lot bloqué"}</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {actifs.length > 0 && <ul className="divide-y">{actifs.map((b) => (
          // Le lot supprimé n’a plus de page : son blocage se clôt d’ici.
          <LigneJournal key={b.id} b={b}>{peutEcrire && !b.lot && <Button variant="outline" size="sm" className="min-h-11 sm:min-h-0" onClick={() => setALever(b)}>Clore ce blocage</Button>}</LigneJournal>
        ))}</ul>}
        {leves.length > 0 && <details><summary className="min-h-11 cursor-pointer content-center text-sm text-primary sm:min-h-0">Blocages levés ({leves.length})</summary><ul className="mt-2 divide-y">{leves.map((b) => <LigneJournal key={b.id} b={b} />)}</ul></details>}
      </CardContent>
      {aLever && <GesteBlocage geste={{ genre: "lever", blocageId: aLever.id, depuis: aLever.date, supprime: true }} nom={aLever.nom} onClose={() => setALever(null)} onFait={() => void recharger()} />}
    </Card>
  )
}
