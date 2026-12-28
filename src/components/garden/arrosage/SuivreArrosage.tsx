"use client"

import * as React from "react"

import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { useToast } from "@/hooks/use-toast"
import { suivreArrosage } from "@/lib/irrigation/noter-arrosage"
import type { EauPlanche } from "@/lib/jardin/arrosage-plan"

/** Démarre le suivi d'une planche que le conseil ne calcule pas : la page Irriguer ne la montre qu'ensuite. */
export function SuivreArrosage({ eau, nommee = false }: { eau: EauPlanche; nommee?: boolean }) {
  const { toast } = useToast()
  const [enCours, setEnCours] = React.useState(false)
  if (!usePeutEcrire() || eau.cultureIds.length === 0) return null

  async function suivre() {
    setEnCours(true)
    const resultat = await suivreArrosage(eau.cultureIds, "plan-jardin")
    setEnCours(false)
    if (!resultat.ok) {
      toast({ variant: "destructive", title: "Suivi non démarré", description: resultat.erreur })
      return
    }
    toast({
      title: `Arrosage suivi : ${eau.nom}`,
      description: resultat.demarree
        ? "Son besoin en eau est calculé sur ce plan et sur la page Irriguer."
        : "Son besoin en eau sera calculé dès que son semis ou sa plantation sera noté comme fait.",
    })
  }

  return (
    <Button size="sm" variant="outline" className="min-h-11 shrink-0" disabled={enCours} aria-label={nommee ? `Suivre l'arrosage : ${eau.nom}` : undefined} onClick={() => { void suivre() }}>
      {enCours ? "Un instant…" : nommee ? "Suivre" : "Suivre l'arrosage"}
    </Button>
  )
}

/** Planches sans calcul, une par ligne, repliées : le résumé reste court. */
export function PlanchesASuivre({ planches }: { planches: readonly EauPlanche[] }) {
  if (!usePeutEcrire()) return null
  return (
    <details>
      <summary className="flex min-h-11 w-fit cursor-pointer items-center font-medium text-foret underline underline-offset-2 hover:text-encre">
        Choisir celles à suivre
      </summary>
      <ul aria-label="Planches dont l'arrosage n'est pas suivi" className="divide-y divide-lin text-sm text-encre">
        {planches.map((eau) => (
          <li key={eau.plancheId} className="flex items-center justify-between gap-3 py-1">
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="font-medium">{eau.nom}</span>
              {eau.especes && <span className="text-ardoise"> · {eau.especes}</span>}
            </span>
            <SuivreArrosage eau={eau} nommee />
          </li>
        ))}
      </ul>
    </details>
  )
}
