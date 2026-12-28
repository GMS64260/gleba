"use client"

/** Inventaires de stock au coût : la liste, et l'ouverture d'un comptage. */

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { useDevise } from "@/hooks/use-devise"
import type { ResumeInventaire } from "@/lib/comptabilite/inventaire-stocks.server"
import { todayLocalISO } from "@/lib/format-utils"
import { jourAffiche } from "@/lib/jour-civil"
import { Champ, montantEn, Refus, useEnvoi } from "./patrimoine-commun"

/** Dernier 31 décembre passé : la date que demande une clôture. */
export const finDExercice = (aujourdhui: string) => (aujourdhui.endsWith("-12-31") ? aujourdhui : `${Number(aujourdhui.slice(0, 4)) - 1}-12-31`)

export function Inventaires() {
  const { donnees, erreur, recharger } = useChargement<ResumeInventaire[]>("inventaires", (signal) => lireJson<{ data: ResumeInventaire[] }>("/api/comptabilite/inventaires", signal).then((r) => r.data))
  const [ouvrir, setOuvrir] = React.useState(false)
  const peutEcrire = usePeutEcrire(), devise = useDevise() ?? "EUR"
  const actifs = donnees?.filter((i) => i.statut !== "remplace") ?? [], remplaces = donnees?.filter((i) => i.statut === "remplace") ?? []
  return (
    <main className="container mx-auto max-w-4xl space-y-5 px-4 py-6">
      <div>
        <Link href="/comptabilite/stocks" className="text-sm text-primary underline">Stocks</Link>
        <h1 className="text-2xl font-bold">Inventaires</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">Ce qui reste à la ferme un jour donné, compté et valorisé à ce qu’il a coûté. Le premier sert de stock d’ouverture ; les suivants expliquent la variation et la portent au bilan.</p>
      </div>
      {peutEcrire && <Button onClick={() => setOuvrir(true)}>Commencer un inventaire</Button>}
      {!!erreur && <EchecChargement message="Les inventaires n’ont pas pu être lus." onReessayer={() => void recharger()} />}
      {!donnees && !erreur && <Skeleton className="h-40 w-full" />}
      {donnees && (
        <Card>
          <CardHeader className="pb-1"><CardTitle className="text-lg">Vos inventaires</CardTitle></CardHeader>
          <CardContent>
            {actifs.length === 0 && <p className="py-2 text-sm text-muted-foreground">Aucun inventaire. Pour connaître la variation de l’année, il en faut deux : celui du 31 décembre dernier et celui de l’année d’avant.</p>}
            <ul className="divide-y">{actifs.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0"><p className="font-medium"><Link href={`/comptabilite/inventaires/${i.id}`} className="text-primary underline underline-offset-2">Stock au {jourAffiche(i.date)}</Link></p><p className="break-words text-sm text-muted-foreground">{i.statut === "valide" ? `Validé le ${jourAffiche(i.valideLe)}${i.validePar ? ` par ${i.validePar}` : ""}` : i.edition > 1 ? `Correction en cours : ${i.motif}` : "En cours de comptage"}{i.statut === "valide" && i.edition > 1 && `, édition ${i.edition}`}</p></div>
                <p className="shrink-0 font-medium tabular-nums">{montantEn(i.valeur, devise)}</p>
              </li>
            ))}</ul>
            {remplaces.length > 0 && <details className="text-sm"><summary className="cursor-pointer py-2 text-primary">Éditions remplacées ({remplaces.length})</summary><ul className="space-y-1 text-muted-foreground">{remplaces.map((i) => <li key={i.id}><Link href={`/comptabilite/inventaires/${i.id}`} className="text-primary underline underline-offset-2">Stock au {jourAffiche(i.date)}, édition {i.edition}</Link>, {montantEn(i.valeur, devise)}, remplacée le {jourAffiche(i.remplaceLe)}</li>)}</ul></details>}
          </CardContent>
        </Card>
      )}
      <Dialog open={ouvrir} onOpenChange={setOuvrir}>{ouvrir && <Ouverture premier={actifs.length === 0} />}</Dialog>
    </main>
  )
}

function Ouverture({ premier }: { premier: boolean }) {
  const id = React.useId(), routeur = useRouter(), auj = todayLocalISO(), { erreur, setErreur, envoi, envoyer } = useEnvoi()
  const [jour, setJour] = React.useState(finDExercice(auj)), [vide, setVide] = React.useState(false)
  const commencer = () => {
    if (!jour || jour > auj) return setErreur("Choisissez un jour passé, ou aujourd’hui.")
    void envoyer(async () => {
      const r = await fetch("/api/comptabilite/inventaires", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jour, vide }) }), lu = await r.json().catch(() => null)
      if (!r.ok || !lu?.data?.id) throw new Error(lu?.error || "L’enregistrement a été refusé.")
      routeur.push(`/comptabilite/inventaires/${lu.data.id}`)
    })
  }
  return (
    <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
      <DialogHeader><DialogTitle>Commencer un inventaire</DialogTitle><DialogDescription>Gleba prépare la liste de vos stocks. Vous comptez, vous corrigez, puis vous validez.</DialogDescription></DialogHeader>
      <form noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); commencer() }}>
        <Champ id={`${id}-jour`} label="Stock au soir du"><Input id={`${id}-jour`} type="date" required max={auj} value={jour} onChange={(e) => setJour(e.target.value)} /></Champ>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={vide} onChange={(e) => setVide(e.target.checked)} /><span>Partir d’une liste vide{premier && ", par exemple pour noter le stock d’ouverture donné par votre comptable"}</span></label>
        <Refus message={erreur} />
        <DialogFooter><Button type="submit" disabled={envoi}>{envoi ? "Préparation…" : "Commencer"}</Button></DialogFooter>
      </form>
    </DialogContent>
  )
}
