"use client"

/**
 * « Préparer la saison » : l'entretien d'une année pour des arbres cochés, une
 * parcelle ou tout le verger. L'aperçu dit ce qui sera ajouté ; rien ne s'écrit
 * avant la confirmation, et relancer n'ajoute rien.
 */

import * as React from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { useToast } from "@/hooks/use-toast"
import { saisonAPreparer } from "@/lib/verger/annee-calendrier"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { libelleOperationArbre } from "@/lib/verger/operation-label"
import type { BilanSaison } from "@/lib/verger/preparer-saison"

const COCHES = "coches"
const TOUT = "tout"
const pluriel = (n: number, un: string, plusieurs = `${un}s`) => `${n} ${n > 1 ? plusieurs : un}`

export function PreparerSaisonDialog({ ouvert, onClose, arbreIds = [], onFait }: {
  ouvert: boolean
  onClose: () => void
  /** Arbres cochés dans la liste, s'il y en a. */
  arbreIds?: readonly number[]
  onFait: () => void
}) {
  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">{ouvert && <Formulaire arbreIds={arbreIds} onClose={onClose} onFait={onFait} />}</DialogContent>
    </Dialog>
  )
}

function Formulaire({ arbreIds, onClose, onFait }: { arbreIds: readonly number[]; onClose: () => void; onFait: () => void }) {
  const { toast } = useToast()
  const cetteAnnee = new Date().getFullYear()
  const [annee, setAnnee] = React.useState(() => saisonAPreparer())
  const [perimetre, setPerimetre] = React.useState(arbreIds.length > 0 ? COCHES : TOUT)
  const [parcelles, setParcelles] = React.useState<{ id: string; nom: string }[]>([])
  const [bilan, setBilan] = React.useState<BilanSaison | null>(null)
  const [envoi, setEnvoi] = React.useState<"apercu" | "ecriture" | null>(null)
  const [erreur, setErreur] = React.useState<string | null>(null)
  const id = React.useId()

  // Seules les parcelles qui portent des arbres : une liste vide ne se propose pas.
  const listes = useListesDeChoix(React.useCallback((encoreUtile) => lireListesDeChoix({
    "parcelles": {
      url: "/api/arbres",
      recevoir: (json) => {
        const vues = new Map(lignesDe<{ parcelleGeo?: { id: string; nom: string } | null }>(json).flatMap((a) => (a.parcelleGeo ? [[a.parcelleGeo.id, a.parcelleGeo] as const] : [])))
        setParcelles([...vues.values()].sort((a, b) => a.nom.localeCompare(b.nom, "fr", { numeric: true })))
      },
    },
  }, encoreUtile), []))

  const demander = async (simuler: boolean) => {
    if (envoi) return
    setEnvoi(simuler ? "apercu" : "ecriture")
    setErreur(null)
    try {
      const res = await fetch("/api/arbres/preparer-saison", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ annee, simuler, ...(perimetre === COCHES ? { arbreIds } : perimetre === TOUT ? {} : { parcelleGeoId: perimetre }) }),
      })
      const lu = await res.json().catch(() => null)
      if (!res.ok) {
        setErreur(lu?.error || "Préparation refusée. Réessayez.")
        return
      }
      if (simuler) {
        setBilan(lu)
        return
      }
      toast({ title: `Saison ${annee} préparée`, description: `${pluriel(lu.ajoutees, "travail ajouté", "travaux ajoutés")} pour ${pluriel(lu.couverts, "arbre")}.` })
      onFait()
      onClose()
    } catch {
      setErreur(simuler ? "Aperçu impossible. Vérifiez votre connexion, puis réessayez." : "Connexion coupée. Relancez la préparation : rien ne sera ajouté deux fois.")
    } finally {
      setEnvoi(null)
    }
  }

  const changer = (faire: () => void) => { faire(); setBilan(null); setErreur(null) }
  const laisses = bilan ? [
    bilan.sansCalendrier.length > 0 && `Pas de calendrier connu : ${bilan.sansCalendrier.map((s) => `${s.espece} (${s.arbres})`).join(", ")}`,
    bilan.sansEspece > 0 && `Espèce à renseigner : ${pluriel(bilan.sansEspece, "arbre")}`,
    bilan.plantesPlusTard > 0 && `Plantés après ${annee} : ${pluriel(bilan.plantesPlusTard, "arbre")}`,
    bilan.retirees > 0 && `Le calendrier de l’espèce ne les prévoit plus : ${pluriel(bilan.retirees, "travail automatique retiré", "travaux automatiques retirés")}`,
    bilan.morts > 0 && `Classés morts : ${pluriel(bilan.morts, "arbre")}`,
  ].filter((v): v is string => Boolean(v)) : []

  return (
    <>
      <DialogHeader>
        <DialogTitle>Préparer la saison</DialogTitle>
        <DialogDescription>L’entretien connu de chaque espèce, pour l’année choisie. Ce que vous avez déjà saisi, fait ou soldé ne change pas.</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor={`${id}-annee`}>Saison</Label>
          <SelectNatif id={`${id}-annee`} value={String(annee)} onChange={(e) => changer(() => setAnnee(Number(e.target.value)))}>
            {[cetteAnnee, cetteAnnee + 1, cetteAnnee + 2].map((a) => <option key={a} value={a}>{a}</option>)}
          </SelectNatif>
        </div>
        <div>
          <Label htmlFor={`${id}-perimetre`}>Arbres</Label>
          <SelectNatif id={`${id}-perimetre`} value={perimetre} onChange={(e) => changer(() => setPerimetre(e.target.value))}>
            {arbreIds.length > 0 && <option value={COCHES}>{arbreIds.length > 1 ? `Les ${arbreIds.length} cochés` : "L’arbre coché"}</option>}
            <option value={TOUT}>Tout le verger</option>
            {parcelles.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
          </SelectNatif>
        </div>
      </div>

      <ListesNonLues listes={listes} suite="Tout le verger reste proposé." />
      {bilan && (
        <div className="space-y-3 rounded-md border border-lin bg-papier p-3 text-sm" aria-live="polite">
          <p className="font-medium">
            {bilan.couverts === 0
              ? "Aucun de ces arbres n’a de calendrier à préparer."
              : bilan.ajoutees === 0
                ? `Rien à ajouter : la saison ${bilan.annee} est déjà prête pour ${pluriel(bilan.couverts, "arbre")}.`
                : `${pluriel(bilan.ajoutees, "travail à ajouter", "travaux à ajouter")} pour ${pluriel(bilan.couverts, "arbre")}`}
            {bilan.reconduites > 0 && bilan.ajoutees > 0 ? `, ${bilan.reconduites} déjà en place` : ""}
          </p>
          {bilan.gestes.length > 0 && (
            <ul className="max-h-56 divide-y divide-lin overflow-y-auto">
              {bilan.gestes.map((g) => (
                <li key={`${g.type}:${g.libelle}`} className="flex flex-wrap justify-between gap-x-3 py-1.5">
                  <span className="min-w-0 break-words">{libelleOperationArbre(g.type)} : {g.libelle}</span>
                  <span className="text-muted-foreground">{pluriel(g.arbres, "arbre")}{g.aConfirmer ? ", à décider" : ""}</span>
                </li>
              ))}
            </ul>
          )}
          {bilan.gestes.some((g) => g.aConfirmer) && <p className="text-xs text-muted-foreground">Greffes et traitements sont proposés, pas planifiés : vous décidez dans le calendrier.</p>}
          {laisses.length > 0 && <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">{laisses.map((l) => <li key={l}>{l}</li>)}</ul>}
        </div>
      )}
      {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
      <DialogFooter className="gap-2">
        <Button type="button" variant="outline" className="h-11" disabled={envoi !== null} onClick={onClose}>Annuler</Button>
        {bilan && bilan.ajoutees > 0
          ? <Button type="button" className="h-11" disabled={envoi !== null} onClick={() => void demander(false)}>{envoi === "ecriture" ? "Préparation…" : `Préparer ${annee}`}</Button>
          : <Button type="button" className="h-11" disabled={envoi !== null} onClick={() => void demander(true)}>{envoi === "apercu" ? "Lecture…" : "Voir ce qui sera ajouté"}</Button>}
      </DialogFooter>
    </>
  )
}
