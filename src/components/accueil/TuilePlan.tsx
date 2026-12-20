"use client"

import * as React from "react"
import Link from "next/link"
import dynamic from "next/dynamic"

import { compterEtats } from "@/lib/accueil/plan-vignette"
import type { PlanVignetteDonnees } from "@/lib/accueil/types"
import { cn } from "@/lib/utils"

import { CLASSES_LIEN_DISCRET } from "./boutons"
import { ParcellesVignette } from "./ParcellesVignette"
import { PlanVignette } from "./PlanVignette"
import { Tuile } from "./Tuile"

const PlanVivant = dynamic(() => import("./PlanVivant").then((m) => m.PlanVivant), { ssr: false })

export interface TuilePlanProps {
  plan: PlanVignetteDonnees | null
  nomFerme: string | null
  chargement: boolean
  erreur?: boolean
  rang?: number
}

function quantite(n: number, nom: string) {
  return n > 0 ? `${n.toLocaleString("fr-FR")} ${nom}${n > 1 ? "s" : ""}` : null
}

function ApercuPlan({ plan }: { plan: PlanVignetteDonnees }) {
  const [pret, setPret] = React.useState(false)
  const marquerPret = React.useCallback(() => setPret(true), [])
  return (
    <>
      {!pret && (plan.fondGlobal
        ? <p className="p-4 text-sm text-[#27452f]">Fond de plan enregistré</p>
        : <PlanVignette plan={plan} className="absolute inset-0 h-full w-full" />)}
      <div className={cn("absolute inset-0", !pret && "invisible")}>
        <PlanVivant plan={plan} onPret={marquerPret} />
      </div>
    </>
  )
}

export function TuilePlan({ plan, nomFerme, chargement, erreur, rang }: TuilePlanProps) {
  const style = rang !== undefined ? ({ "--rang": rang } as React.CSSProperties) : undefined
  if (chargement) {
    return (
      <section
        data-tuile="plan"
        aria-label="Plan de la ferme, chargement"
        className={cn("col-span-1 min-h-[220px] rounded-2xl border border-lin bg-herbe/60 lg:col-span-5", rang !== undefined && "accueil-entree")}
        style={style}
      />
    )
  }

  if (!plan || (!plan.planches.length && !plan.arbres.length && !plan.objets.length && !plan.fondGlobal && !plan.carte)) {
    return <TuilePlanVide rang={rang} erreur={erreur || !plan} />
  }

  const { carte, planches, arbres, objets } = plan
  const inventaire = [
    quantite(planches.length, "planche"),
    quantite(arbres.length, "arbre"),
    quantite(objets.length, "aménagement"),
    carte && quantite(carte.nbParcelles, "parcelle"),
  ].filter(Boolean).join(" · ")
  const etats = compterEtats(plan)
  const actions = [
    etats.arroser > 0 && `${etats.arroser} à arroser`,
    etats.recolter > 0 && `${etats.recolter} à récolter`,
    !etats.arroser && !etats.recolter && etats.enPlace > 0 && `${etats.enPlace} en place`,
  ].filter(Boolean).join(" · ")

  return (
    <section
      data-tuile="plan"
      aria-label="Plan de la ferme"
      className={cn("relative col-span-1 flex min-h-[220px] min-w-0 flex-col overflow-hidden rounded-2xl border border-lin bg-craie lg:col-span-5", rang !== undefined && "accueil-entree")}
      style={style}
    >
      <div className="relative min-h-40 flex-1 bg-[#edf4e5]">
        {!carte ? <ApercuPlan key={plan.planches.length ? "planches" : "terrain"} plan={plan} /> : carte.vignette.formes.length ? (
          <ParcellesVignette vignette={carte.vignette} className="absolute inset-0 h-full w-full" />
        ) : (
          <p className="p-4 text-sm text-[#27452f]">Les contours des parcelles ne sont pas disponibles.</p>
        )}
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-lin px-3 py-2">
        <div className="min-w-0 text-xs tabular-nums text-ardoise">
          <p className="truncate font-semibold text-encre">{nomFerme || "Plan de la ferme"}</p>
          {inventaire && <p>{inventaire}</p>}
          {actions && <p>{actions}</p>}
          {!!plan.placementsAutomatiques && <p>Placement automatique de {quantite(plan.placementsAutomatiques, "planche")}</p>}
          {(erreur || (carte && carte.vignette.formes.length < carte.nbParcelles)) && <p>Aperçu incomplet</p>}
        </div>
        <Link
          href={carte ? "/jardin/carte" : "/jardin"}
          className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-encre px-3 text-xs font-semibold text-craie after:absolute after:inset-0 hover:bg-foret focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sauge"
        >
          {carte ? "Ouvrir la carte" : "Ouvrir le plan"}
        </Link>
      </div>
    </section>
  )
}

export function TuilePlanVide({ rang, erreur }: { rang?: number; erreur?: boolean }) {
  return (
    <Tuile
      idTuile="plan"
      titre="Plan de la ferme"
      largeur={5}
      rang={rang}
      vide
      messageVide={erreur ? "Aperçu indisponible pour le moment." : "Ajoutez une planche, un arbre ou un aménagement pour voir le plan ici."}
      actionVide={
        <Link href="/jardin" className={CLASSES_LIEN_DISCRET}>
          {erreur ? "Ouvrir le plan" : "Dessiner la ferme"}
        </Link>
      }
    />
  )
}
