"use client"

/**
 * Récoltes pesées pendant un travail « Récolte ». Cocher la tâche ne met rien en
 * stock : ici, on saisit une pesée (tout de suite ou plus tard, en plusieurs
 * passages) ou on relie une récolte déjà notée, qui n'entre pas deux fois.
 */

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { useToast } from "@/hooks/use-toast"
import { formatNombre, todayLocalISO } from "@/lib/format-utils"
import { jourAffiche, jourCivilStocke } from "@/lib/jour-civil"
import { lireNombreSaisi } from "@/lib/saisie/nombre"

export interface RecolteLiee { id: number; date: string; quantite: number; numLot: string | null }
interface Lecture { liees: RecolteLiee[]; libres: RecolteLiee[] }

export interface TravailDeRecolte { id: number; date: string; arbreId: number | null; lotArbresId?: number | null; effectifConcerne?: number | null }

const nomRecolte = (r: RecolteLiee) => `${formatNombre(r.quantite, 3)} kg le ${jourAffiche(r.date)}${r.numLot ? `, lot ${r.numLot}` : ""}`

export function RecoltesDuTravail({ operation, onChange }: {
  operation: TravailDeRecolte
  /** Récoltes liées après chaque geste : la liste derrière affiche leur poids. */
  onChange?: (recoltes: { id: number; quantite: number }[]) => void
}) {
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const [lecture, setLecture] = React.useState<Lecture | null>(null)
  const [echec, setEchec] = React.useState(false)
  const [tentative, setTentative] = React.useState(0)
  const [quantite, setQuantite] = React.useState("")
  const [jour, setJour] = React.useState(() => jourCivilStocke(operation.date) ?? todayLocalISO())
  const [recolteId, setRecolteId] = React.useState("")
  const [envoi, setEnvoi] = React.useState(false)
  const [erreur, setErreur] = React.useState<string | null>(null)
  const id = React.useId()
  const url = `/api/arbres/operations/${operation.id}/recoltes`

  React.useEffect(() => {
    let perimee = false
    setEchec(false)
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((lu: Lecture) => { if (!perimee) setLecture(lu) })
      .catch(() => { if (!perimee) setEchec(true) })
    return () => { perimee = true }
  }, [url, tentative])

  const accepter = (lu: Lecture) => {
    setLecture(lu)
    onChange?.(lu.liees.map(({ id, quantite }) => ({ id, quantite })))
  }

  const envoyer = async (faire: () => Promise<Response>, reussi: (corps: { warnings?: string[]; avertissements?: string[] } & Partial<Lecture>) => void) => {
    if (envoi) return
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await faire()
      const corps = await res.json().catch(() => null)
      if (!res.ok) setErreur(corps?.error || "Enregistrement refusé. Réessayez.")
      else reussi(corps ?? {})
    } catch {
      setErreur("Enregistrement impossible. Vérifiez votre connexion, puis réessayez.")
    } finally {
      setEnvoi(false)
    }
  }

  const peser = (e: React.FormEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const kg = lireNombreSaisi(quantite)
    if (kg === null || !(kg > 0)) {
      setErreur("Indiquez le poids récolté, en kilos.")
      return
    }
    void envoyer(
      () => fetch("/api/arbres/recoltes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(operation.lotArbresId != null ? { lotArbresId: operation.lotArbresId, ...(operation.effectifConcerne ? { effectifConcerne: operation.effectifConcerne } : {}) } : { arbreId: operation.arbreId }),
          operationArbreId: operation.id, quantite: kg, date: jour,
        }),
      }),
      (corps) => {
        toast({ title: `${formatNombre(kg, 3)} kg ajoutés au stock`, description: [...(corps.warnings ?? []), ...(corps.avertissements ?? [])].join(" ") || undefined })
        setQuantite("")
        setTentative((n) => n + 1)
        onChange?.([...(lecture?.liees ?? []).map(({ id, quantite }) => ({ id, quantite })), { id: 0, quantite: kg }])
      },
    )
  }

  if (echec) return <EchecChargement message="Les récoltes de ce travail n’ont pas pu être lues." onReessayer={() => setTentative((n) => n + 1)} />
  if (!lecture) return <p className="text-sm text-muted-foreground">Lecture des récoltes…</p>

  return (
    <div className="space-y-4">
      {lecture.liees.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aucun poids noté pour ce travail.</p>
      ) : (
        <ul className="divide-y rounded-md border text-sm">
          {lecture.liees.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
              <span className="min-w-0 break-words">{nomRecolte(r)}</span>
              {peutEcrire && (
                <Button type="button" variant="ghost" size="sm" className="h-11" disabled={envoi}
                  aria-label={`Séparer de ce travail : ${nomRecolte(r)}`}
                  title="La récolte reste en stock"
                  onClick={() => void envoyer(() => fetch(`${url}?recolteId=${r.id}`, { method: "DELETE" }), (corps) => accepter(corps as Lecture))}>
                  Séparer
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {peutEcrire && (
        <form onSubmit={peser} className="space-y-2">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor={`${id}-kg`}>Poids récolté (kg)</Label>
              <ChampNombre id={`${id}-kg`} className="h-11" step="any" min="0" value={quantite} onChange={(e) => setQuantite(e.target.value)} />
            </div>
            <div>
              <Label htmlFor={`${id}-jour`}>Récolté le</Label>
              <Input id={`${id}-jour`} className="h-11" type="date" required max={todayLocalISO()} value={jour} onChange={(e) => setJour(e.target.value)} />
            </div>
          </div>
          <Button type="submit" className="h-11 w-full" disabled={envoi}>
            {lecture.liees.length > 0 ? "Ajouter ce passage au stock" : "Saisir la récolte"}
          </Button>
        </form>
      )}
      {peutEcrire && lecture.libres.length > 0 && (
        <div className="space-y-2 border-t pt-4">
          <Label htmlFor={`${id}-libre`}>Récolte déjà notée</Label>
          <SelectNatif id={`${id}-libre`} value={recolteId} onChange={(e) => setRecolteId(e.target.value)}>
            <option value="">— Choisir une récolte de cet arbre —</option>
            {lecture.libres.map((r) => <option key={r.id} value={String(r.id)}>{nomRecolte(r)}</option>)}
          </SelectNatif>
          <Button type="button" variant="outline" className="h-11 w-full" disabled={envoi || !recolteId}
            onClick={() => void envoyer(
              () => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ recolteId: Number(recolteId) }) }),
              (corps) => { setRecolteId(""); accepter(corps as Lecture) },
            )}>
            Lier cette récolte
          </Button>
        </div>
      )}
      {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
    </div>
  )
}
