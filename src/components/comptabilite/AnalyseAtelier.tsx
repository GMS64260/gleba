"use client"

/** Marge d'un atelier : avant le partage des charges communes, par heure, une fois votre temps valorisé, et jusqu'aux pièces. */

import * as React from "react"
import Link from "next/link"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { AfficherPlus } from "@/components/ui/afficher-plus"
import { Button } from "@/components/ui/button"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { useAffichageProgressif } from "@/hooks/use-affichage-progressif"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { useToast } from "@/hooks/use-toast"
import { CODE_FICHE_CHANGEE } from "@/lib/api/etat-vu"
import type { LigneCoutAtelier } from "@/lib/comptabilite/couts-production"
import type { ModuleCompta } from "@/lib/comptabilite/modules"
import { formatNombre } from "@/lib/format-utils"
import { jourAffiche } from "@/lib/jour-civil"
import { lireNombreSaisi } from "@/lib/saisie/nombre"

export interface MargeAtelier {
  marge: number
  margeAvantPartage?: number
  chargesPartagees?: number
  margeParHeure?: number | null
  heuresPayees?: number
  heuresSansSalaire?: number
  tempsValorise?: number | null
  margeApresTemps?: number | null
}

const heures = (n: number) => `${formatNombre(n, 1)} h`
const Ligne = ({ nom, children }: { nom: string; children: React.ReactNode }) => (
  <div className="flex items-baseline justify-between gap-3"><dt className="min-w-0 text-muted-foreground">{nom}</dt><dd className="shrink-0 tabular-nums">{children}</dd></div>
)

export function AnalyseAtelier({ atelier, nom, annee, donnees: d, formatMontant }: { atelier: ModuleCompta; nom: string; annee: number; donnees: MargeAtelier; formatMontant: (n: number) => string }) {
  const [ouvert, setOuvert] = React.useState(false)
  const temps = (d.heuresPayees ?? 0) + (d.heuresSansSalaire ?? 0)
  return (
    <>
      <dl className="space-y-1 border-t pt-1">
        {!!d.chargesPartagees && <Ligne nom="Marge avant partage">{formatMontant(d.margeAvantPartage ?? d.marge)}</Ligne>}
        {!!d.chargesPartagees && <Ligne nom="Charges communes">{d.chargesPartagees > 0 ? "−" : "+"}{formatMontant(Math.abs(d.chargesPartagees))}</Ligne>}
        {temps > 0 && <Ligne nom="Heures payées">{heures(d.heuresPayees ?? 0)}</Ligne>}
        {temps > 0 && <Ligne nom="Heures sans salaire">{heures(d.heuresSansSalaire ?? 0)}</Ligne>}
        {d.margeParHeure != null && <Ligne nom="Marge par heure">{formatMontant(d.margeParHeure)}</Ligne>}
        {!!d.tempsValorise && <Ligne nom="Votre temps, valorisé">{formatMontant(d.tempsValorise)}</Ligne>}
        {!!d.tempsValorise && d.margeApresTemps != null && <Ligne nom="Marge après votre temps">{formatMontant(d.margeApresTemps)}</Ligne>}
      </dl>
      <Dialog open={ouvert} onOpenChange={setOuvert}>
        <DialogTrigger asChild><Button variant="outline" size="sm" className="mt-2" aria-label={`Voir les coûts, ${nom}`}>Voir les coûts</Button></DialogTrigger>
        {ouvert && <Pieces atelier={atelier} nom={nom} annee={annee} formatMontant={formatMontant} />}
      </Dialog>
    </>
  )
}

function Pieces({ atelier, nom, annee, formatMontant }: { atelier: ModuleCompta; nom: string; annee: number; formatMontant: (n: number) => string }) {
  const cle = `couts:${annee}:${atelier}`
  const { donnees, erreur, recharger } = useChargement<{ data: LigneCoutAtelier[]; total: number }>(cle, (signal) => lireJson(`/api/comptabilite/couts-production?annee=${annee}&detail=${atelier}`, signal))
  const affichage = useAffichageProgressif(donnees?.data ?? [], cle)
  return (
    <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Coûts {annee}, {nom}</DialogTitle>
        <DialogDescription>{donnees ? `${formatMontant(donnees.total)} au total. ` : ""}{atelier === "autre" ? "Une charge partagée n’y figure que pour la part restée en frais généraux." : "Une charge partagée n’y figure que pour la part de l’atelier."}</DialogDescription>
      </DialogHeader>
      {!!erreur && <EchecChargement message="Ces coûts n’ont pas pu être lus." onReessayer={() => void recharger()} />}
      {!donnees && !erreur && <Skeleton className="h-40 w-full" />}
      {donnees?.data.length === 0 && <p className="text-sm text-muted-foreground">Aucun coût noté sur cet exercice.</p>}
      {donnees && donnees.data.length > 0 && (
        <>
          <Link className="text-sm text-primary underline underline-offset-2" href={`/comptabilite/transactions?tab=depenses&module=${atelier}`}>Corriger ou partager une dépense</Link>
          <ul className="divide-y text-sm">
            {affichage.visibles.map((l, i) => (
              <li key={i} className="flex items-baseline justify-between gap-3 py-2">
                <span className="min-w-0 break-words">
                  {l.date && <span className="tabular-nums text-muted-foreground">{jourAffiche(l.date)} </span>}
                  {l.piece?.numero ? l.libelle.replace(/\.$/, "") : l.libelle}{l.piece?.numero && <span className="text-muted-foreground">, pièce {l.piece.numero}</span>}
                  {l.piece?.url && <> <a className="text-primary underline underline-offset-2" href={l.piece.url} target="_blank" rel="noopener noreferrer" aria-label={`Ouvrir le justificatif de « ${l.libelle} »`}>Justificatif</a></>}
                </span>
                <span className="shrink-0 text-right tabular-nums">{formatMontant(l.montant)}{l.total !== undefined && <span className="block text-xs text-muted-foreground">sur {formatMontant(l.total)}</span>}</span>
              </li>
            ))}
          </ul>
          <AfficherPlus {...affichage} nom="coûts" />
        </>
      )}
    </DialogContent>
  )
}

/** Prix que l'exploitant donne à son temps. Ce n'est pas une charge : la marge des ateliers ne le retire pas, elle le montre à côté. */
export function ValeurDuTemps({ taux, onChange }: { taux: number | null; onChange: () => void }) {
  const { toast } = useToast()
  const id = React.useId(), peutEcrire = usePeutEcrire()
  const [saisie, setSaisie] = React.useState(taux === null ? "" : String(taux).replace(".", ","))
  const [envoi, setEnvoi] = React.useState(false)
  // La valeur que ce champ montrait, puis celle qu'un refus vient de dire : seule une valeur lue se remplace.
  const vu = React.useRef(taux)
  if (!peutEcrire) return null
  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault()
    const valeur = lireNombreSaisi(saisie)
    if (envoi || (valeur !== null && !(valeur >= 0 && valeur <= 10_000))) return void (envoi || toast({ variant: "destructive", title: "Indiquez un montant par heure" }))
    setEnvoi(true)
    try {
      const res = await fetch("/api/comptabilite/couts-production", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tauxHoraireFamilial: valeur || null, vu: vu.current }) })
      if (!res.ok) {
        const refus = await res.json().catch(() => null)
        if (refus?.code === CODE_FICHE_CHANGEE) vu.current = refus.actuel.tauxHoraireFamilial
        throw new Error(refus?.error || "L’enregistrement a été refusé.")
      }
      vu.current = valeur || null
      toast({ title: valeur ? "Valeur de votre temps enregistrée" : "Votre temps n’est plus valorisé" })
      onChange()
    } catch (err) {
      toast({ variant: "destructive", title: "Rien n’a été enregistré", description: err instanceof TypeError ? "Pas de connexion. Réessayez." : err instanceof Error ? err.message : undefined })
    } finally {
      setEnvoi(false)
    }
  }
  return (
    <form noValidate onSubmit={enregistrer} className="mb-6 flex flex-wrap items-end gap-3">
      <div className="w-44"><Label htmlFor={id}>Valeur d’une heure de votre temps</Label><ChampDecimal id={id} value={saisie} onValeur={setSaisie} /></div>
      <Button type="submit" variant="outline" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer"}</Button>
      <p className="min-w-60 flex-1 text-sm text-muted-foreground">Pour comparer les ateliers seulement : ce n’est pas une charge, et les comptes ne changent pas.</p>
    </form>
  )
}
