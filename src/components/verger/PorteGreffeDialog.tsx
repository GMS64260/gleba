"use client"

/**
 * Fiche d'un porte-greffe personnel du référentiel du verger : création et
 * modification dans le même dialogue.
 *
 * Signalement du 2026-12-18 : le dialogue d'ajout ne demandait que le nom et
 * rien ne permettait de modifier l'entrée. Sans espèce compatible, un
 * porte-greffe n'est proposé pour aucun arbre (la fiche d'un arbre et
 * l'assistant de plantation filtrent par espèce) : le choix des espèces est
 * donc au centre de ce dialogue.
 */

import * as React from "react"
import { Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/hooks/use-toast"
import { normalizeReferentielKey } from "@/lib/normalize"

export interface PorteGreffeEditable {
  id: string
  nom: string
  vigueur: number
  precocite: number
  sensibilites: string[]
  drageonnement: boolean
  notes: string | null
  especesCompatibles: string[]
  especesCompatiblesLibelles?: string[]
}

interface OptionEspece {
  id: string
  libelle: string
}

const NOTES_SUR_CINQ = [1, 2, 3, 4, 5]

export function PorteGreffeDialog({
  open,
  onOpenChange,
  porteGreffe,
  sensibilitesProposees,
  libelleSensibilite,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Entrée à modifier ; null = création. */
  porteGreffe: PorteGreffeEditable | null
  sensibilitesProposees: string[]
  libelleSensibilite: (slug: string) => string
  onSaved: () => void
}) {
  const { toast } = useToast()
  const idChamp = React.useId()
  const [nom, setNom] = React.useState("")
  const [vigueur, setVigueur] = React.useState(3)
  const [precocite, setPrecocite] = React.useState(3)
  const [especes, setEspeces] = React.useState<string[]>([])
  const [sensibilites, setSensibilites] = React.useState<string[]>([])
  const [drageonnement, setDrageonnement] = React.useState(false)
  const [notes, setNotes] = React.useState("")
  const [proposer, setProposer] = React.useState(false)
  const [recherche, setRecherche] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  // null = chargement en cours ; "erreur" = lecture du référentiel impossible.
  const [catalogue, setCatalogue] = React.useState<OptionEspece[] | "erreur" | null>(null)

  // Le formulaire repart de l'entrée à chaque ouverture.
  React.useEffect(() => {
    if (!open) return
    setNom(porteGreffe?.nom ?? "")
    setVigueur(porteGreffe?.vigueur ?? 3)
    setPrecocite(porteGreffe?.precocite ?? 3)
    setEspeces(porteGreffe?.especesCompatibles ?? [])
    setSensibilites(porteGreffe?.sensibilites ?? [])
    setDrageonnement(porteGreffe?.drageonnement ?? false)
    setNotes(porteGreffe?.notes ?? "")
    setProposer(false)
    setRecherche("")
  }, [open, porteGreffe])

  React.useEffect(() => {
    if (!open) return
    let annule = false
    setCatalogue(null)
    fetch("/api/especes?type=all_arbres&pageSize=500")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((res) => {
        if (annule) return
        const liste = (Array.isArray(res?.data) ? res.data : []) as {
          id: string
          nom?: string | null
          userId?: string | null
        }[]
        const nomDe = (e: { id: string; nom?: string | null }) => e.nom?.trim() || e.id
        // Une espèce personnelle peut porter le nom d'une officielle : les deux
        // cases doivent se distinguer.
        const officielles = new Set(liste.filter((e) => e.userId == null).map((e) => normalizeReferentielKey(nomDe(e))))
        setCatalogue(
          liste
            .map((e) => ({
              id: e.id,
              libelle:
                e.userId != null && officielles.has(normalizeReferentielKey(nomDe(e)))
                  ? `${nomDe(e)} (votre catalogue)`
                  : nomDe(e),
            }))
            .sort((a, b) => a.libelle.localeCompare(b.libelle, "fr")),
        )
      })
      .catch(() => {
        if (!annule) setCatalogue("erreur")
      })
    return () => {
      annule = true
    }
  }, [open])

  // Les espèces déjà liées restent visibles même si le référentiel ne les rend
  // pas (lecture en échec, espèce d'un autre type) : on ne décoche pas à l'insu
  // de l'utilisateur.
  const options = React.useMemo<OptionEspece[]>(() => {
    const liste = Array.isArray(catalogue) ? [...catalogue] : []
    const connus = new Set(liste.map((o) => o.id))
    ;(porteGreffe?.especesCompatibles ?? []).forEach((id, i) => {
      if (!connus.has(id)) liste.push({ id, libelle: porteGreffe?.especesCompatiblesLibelles?.[i] ?? id })
    })
    return liste
  }, [catalogue, porteGreffe])

  const cle = normalizeReferentielKey(recherche)
  const optionsFiltrees = cle
    ? options.filter((o) => normalizeReferentielKey(o.libelle).includes(cle))
    : options

  const sensibilitesAffichees = React.useMemo(
    () => [...new Set([...sensibilitesProposees, ...(porteGreffe?.sensibilites ?? [])])],
    [sensibilitesProposees, porteGreffe],
  )

  const basculer = (liste: string[], valeur: string, coche: boolean) =>
    coche ? [...new Set([...liste, valeur])] : liste.filter((v) => v !== valeur)

  const submit = async () => {
    const nomSaisi = nom.trim()
    if (!nomSaisi) {
      toast({ variant: "destructive", title: "Champ requis", description: "Nom" })
      return
    }
    setSaving(true)
    try {
      const body: Record<string, unknown> = {
        nom: nomSaisi,
        vigueur,
        precocite,
        sensibilites,
        drageonnement,
        notes: notes.trim() || null,
        especesCompatibles: especes,
      }
      if (!porteGreffe) body.partageCommunaute = proposer
      const res = await fetch(
        porteGreffe
          ? `/api/verger/porte-greffes/${encodeURIComponent(porteGreffe.id)}`
          : "/api/verger/porte-greffes",
        {
          method: porteGreffe ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      )
      const p = await res.json().catch(() => null)
      if (res.ok) {
        toast({
          title: porteGreffe
            ? "Porte-greffe modifié"
            : proposer
              ? "Ajouté et proposé à la communauté"
              : "Ajouté à votre catalogue",
          description: `« ${nomSaisi} »`,
        })
        onOpenChange(false)
        onSaved()
      } else {
        toast({
          variant: "destructive",
          title: "Erreur",
          description: p?.error || (porteGreffe ? "Modification impossible" : "Création impossible"),
        })
      }
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "Erreur réseau" })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{porteGreffe ? "Modifier le porte-greffe" : "Ajouter un porte-greffe"}</DialogTitle>
          <DialogDescription>
            Le porte-greffe est proposé dans la fiche des arbres dont l&apos;espèce figure parmi ses espèces compatibles.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label htmlFor={`${idChamp}-nom`} className="text-sm">Nom *</Label>
            <Input
              id={`${idChamp}-nom`}
              className="mt-1"
              value={nom}
              maxLength={120}
              onChange={(e) => setNom(e.target.value)}
            />
          </div>

          <div>
            <div className="flex items-baseline justify-between gap-2">
              <Label htmlFor={`${idChamp}-recherche`} className="text-sm">Espèces compatibles</Label>
              <span className="text-xs text-muted-foreground">
                {especes.length === 0
                  ? "Aucune sélectionnée"
                  : `${especes.length} sélectionnée${especes.length > 1 ? "s" : ""}`}
              </span>
            </div>
            <Input
              id={`${idChamp}-recherche`}
              className="mt-1"
              value={recherche}
              placeholder="Rechercher une espèce…"
              onChange={(e) => setRecherche(e.target.value)}
            />
            <div className="mt-2 max-h-44 overflow-y-auto rounded-md border p-2 space-y-1">
              {catalogue === null ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Chargement des espèces…
                </p>
              ) : optionsFiltrees.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {catalogue === "erreur"
                    ? "Les espèces n'ont pas pu être chargées. Fermez puis rouvrez ce dialogue."
                    : recherche
                      ? "Aucune espèce ne correspond à cette recherche."
                      : "Aucune espèce d'arbre dans le référentiel."}
                </p>
              ) : (
                optionsFiltrees.map((o) => (
                  <label key={o.id} className="flex items-center gap-2 text-sm py-0.5 cursor-pointer">
                    <Checkbox
                      checked={especes.includes(o.id)}
                      onCheckedChange={(v) => setEspeces((liste) => basculer(liste, o.id, v === true))}
                    />
                    {o.libelle}
                  </label>
                ))
              )}
            </div>
            {especes.length === 0 && (
              <p className="mt-1 text-xs text-amber-700">
                Sans espèce compatible, ce porte-greffe ne sera proposé pour aucun arbre.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor={`${idChamp}-vigueur`} className="text-sm">Vigueur (1 faible, 5 forte)</Label>
              <SelectNatif
                id={`${idChamp}-vigueur`}
                className="mt-1"
                value={vigueur}
                onChange={(e) => setVigueur(Number(e.target.value))}
              >
                {NOTES_SUR_CINQ.map((n) => <option key={n} value={n}>{n}/5</option>)}
              </SelectNatif>
            </div>
            <div>
              <Label htmlFor={`${idChamp}-precocite`} className="text-sm">Précocité (1 tardive, 5 précoce)</Label>
              <SelectNatif
                id={`${idChamp}-precocite`}
                className="mt-1"
                value={precocite}
                onChange={(e) => setPrecocite(Number(e.target.value))}
              >
                {NOTES_SUR_CINQ.map((n) => <option key={n} value={n}>{n}/5</option>)}
              </SelectNatif>
            </div>
          </div>

          <fieldset>
            <legend className="text-sm font-medium">Sensibilités</legend>
            <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1">
              {sensibilitesAffichees.map((s) => (
                <label key={s} className="flex items-center gap-2 text-sm cursor-pointer">
                  <Checkbox
                    checked={sensibilites.includes(s)}
                    onCheckedChange={(v) => setSensibilites((liste) => basculer(liste, s, v === true))}
                  />
                  {libelleSensibilite(s)}
                </label>
              ))}
            </div>
          </fieldset>

          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <Checkbox checked={drageonnement} onCheckedChange={(v) => setDrageonnement(v === true)} />
            Drageonne
          </label>

          <div>
            <Label htmlFor={`${idChamp}-notes`} className="text-sm">Notes</Label>
            <Textarea
              id={`${idChamp}-notes`}
              className="mt-1"
              rows={2}
              maxLength={2000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          {!porteGreffe && (
            <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
              <Checkbox checked={proposer} onCheckedChange={(v) => setProposer(v === true)} />
              Proposer directement à la communauté Gleba
            </label>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Annuler</Button>
          <Button onClick={submit} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
            {porteGreffe ? "Enregistrer" : "Ajouter"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
