"use client"

/**
 * Clôture d'un lot d'arbres arraché, mort ou vendu, et lots déjà clos. Une date
 * suffit : le lot garde tout son historique, il sort des effectifs, des tâches
 * et des listes de saisie. Se rouvre d'un geste.
 */

import * as React from "react"
import { Archive, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useToast } from "@/hooks/use-toast"
import { todayLocalISO } from "@/lib/format-utils"
import { formatJourPiece } from "@/lib/facture-regles"
import { nombreArbres } from "@/lib/verger/cible"
import { varieteDe } from "@/components/verger/ChoixCible"
import { SuiviLot } from "@/components/verger/SuiviLot"

interface LotAClore {
  id: number
  nom: string
  espece: string
  variete: string | null
  effectif: number
  closLe?: string | null
  parcelleGeo: { nom: string }
}

/** Envoie la clôture (ou `null` pour rouvrir) ; rend le refus du serveur, `null` si c'est fait. `effectif` : arbres retrouvés dans un lot vide. */
async function enregistrerCloture(id: number, closLe: string | null, effectif?: number): Promise<string | null> {
  try {
    const res = await fetch("/api/arbres/lots", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, closLe, ...(effectif === undefined ? {} : { effectif, effectifVu: 0 }) }) })
    if (res.ok) return null
    const corps = await res.json().catch(() => ({}))
    return typeof corps.error === "string" ? corps.error : `Erreur ${res.status}`
  } catch {
    return "Vérifiez votre connexion puis réessayez."
  }
}

export function CloreLot({ lot, onFait }: { lot: LotAClore; onFait: () => void | Promise<void> }) {
  const { toast } = useToast()
  const id = React.useId()
  const [ouvert, setOuvert] = React.useState(false)
  const [date, setDate] = React.useState("")
  const [refus, setRefus] = React.useState<string | null>(null)
  const [enCours, setEnCours] = React.useState(false)

  const ouvrir = (o: boolean) => {
    if (enCours) return
    if (o) { setDate(todayLocalISO()); setRefus(null) }
    setOuvert(o)
  }
  const clore = async (e: React.FormEvent) => {
    e.preventDefault()
    if (enCours) return
    if (!date) { setRefus("Indiquez le jour où le lot a quitté la parcelle."); return }
    setEnCours(true)
    const erreur = await enregistrerCloture(lot.id, date)
    setEnCours(false)
    if (erreur) { setRefus(erreur); return }
    setOuvert(false)
    toast({ title: `Lot « ${lot.nom} » clos`, description: "Il reste consultable sous « Lots clos », avec son historique." })
    await onFait()
  }

  return (
    <>
      <Button size="sm" variant="ghost" className="min-h-11" aria-label={`Clore le lot ${lot.nom}`} onClick={() => ouvrir(true)}>
        <Archive className="mr-1 h-4 w-4" aria-hidden="true" />Clore le lot
      </Button>
      <Dialog open={ouvert} onOpenChange={ouvrir}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Clore le lot « {lot.nom} »</DialogTitle>
            <DialogDescription>
              Pour un lot arraché, mort ou vendu en entier. Ses {nombreArbres(lot.effectif)} ne comptent plus dans le verger et ses travaux prévus sortent des tâches. Récoltes, travaux, traitements et bois sont conservés.
            </DialogDescription>
          </DialogHeader>
          <form onChange={() => setRefus(null)} onSubmit={clore} noValidate className="space-y-4">
            <div>
              <Label htmlFor={id}>Dernier jour en place *</Label>
              <Input id={id} type="date" required max={todayLocalISO()} value={date} aria-invalid={refus ? true : undefined} aria-describedby={refus ? `${id}-refus ${id}-aide` : `${id}-aide`}
                onChange={(e) => { setDate(e.target.value); setRefus(null) }} />
              {refus && <p id={`${id}-refus`} role="alert" className="mt-1.5 text-sm text-red-700">{refus}</p>}
              <p id={`${id}-aide`} className="mt-1.5 text-xs text-muted-foreground">
                Notez d’abord les dernières récoltes et les derniers travaux. Le bois d’arrachage, lui, se note aussi après.
              </p>
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" className="min-h-11" disabled={enCours} onClick={() => ouvrir(false)}>Annuler</Button>
              <Button type="submit" className="min-h-11" disabled={enCours}>{enCours ? "Clôture…" : "Clore le lot"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Lots clos, repliés : `ouvert` les déplie quand un lien mène à l'un d'eux. */
export function LotsClos({ lots, peutEcrire, ouvert, onOuvert, onFait }: {
  lots: readonly LotAClore[]
  peutEcrire: boolean
  ouvert: boolean
  onOuvert: (ouvert: boolean) => void
  onFait: () => void | Promise<void>
}) {
  const { toast } = useToast()
  const [enCours, setEnCours] = React.useState<number | null>(null)
  // Un lot vide ne se rouvre qu'avec le nombre d'arbres qui y sont.
  const [aCompter, setACompter] = React.useState<{ lot: LotAClore; effectif: string; refus: string | null } | null>(null)
  if (lots.length === 0) return null
  const rouvrir = async (lot: LotAClore, effectif?: number) => {
    setEnCours(lot.id)
    const erreur = await enregistrerCloture(lot.id, null, effectif)
    setEnCours(null)
    if (erreur) {
      if (effectif === undefined) toast({ variant: "destructive", title: "Le lot n’a pas été rouvert", description: erreur })
      else setACompter((c) => c && { ...c, refus: erreur })
      return
    }
    setACompter(null)
    toast({ title: `Lot « ${lot.nom} » rouvert` })
    await onFait()
  }
  return (
    <details open={ouvert} onToggle={(e) => onOuvert(e.currentTarget.open)} className="rounded-lg border bg-white">
      <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium">Lots clos ({lots.length})</summary>
      <ul className="divide-y border-t">
        {lots.map((lot) => (
          <li key={lot.id} id={`lot-${lot.id}`} tabIndex={-1} className="flex scroll-mt-24 flex-wrap items-center justify-between gap-2 px-3 py-2 focus:outline-none focus:ring-1 focus:ring-sauge">
            <div className="min-w-0 text-sm">
              <p className="font-medium [overflow-wrap:anywhere]">{lot.nom}</p>
              <p className="text-xs text-muted-foreground">{varieteDe(lot)}, {nombreArbres(lot.effectif)}, {lot.parcelleGeo.nom}. Clos le {formatJourPiece(lot.closLe)}.</p>
            </div>
            <SuiviLot lot={lot} peutEcrire={peutEcrire} onFait={onFait} />
            {peutEcrire && (
              <Button size="sm" variant="outline" className="min-h-11" disabled={enCours !== null} aria-label={`Rouvrir le lot ${lot.nom}`} onClick={() => (lot.effectif > 0 ? void rouvrir(lot) : setACompter({ lot, effectif: "", refus: null }))}>
                <RotateCcw className="mr-1 h-4 w-4" aria-hidden="true" />{enCours === lot.id ? "Réouverture…" : "Rouvrir"}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Dialog open={aCompter !== null} onOpenChange={(o) => !o && enCours === null && setACompter(null)}>
        {aCompter && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Rouvrir le lot « {aCompter.lot.nom} »</DialogTitle>
              <DialogDescription>Ce lot est vide. Indiquez combien d’arbres y sont en place : l’écart est noté dans ses mouvements.</DialogDescription>
            </DialogHeader>
            <form onSubmit={(e) => { e.preventDefault(); void rouvrir(aCompter.lot, Number(aCompter.effectif)) }} className="space-y-4">
              <div>
                <Label htmlFor="rouvrir-effectif">Arbres en place *</Label>
                <ChampNombre id="rouvrir-effectif" entier required min="1" className="h-11" value={aCompter.effectif} onChange={(e) => setACompter({ ...aCompter, effectif: e.target.value, refus: null })} />
                {aCompter.refus && <p role="alert" className="mt-1.5 text-sm text-red-700">{aCompter.refus}</p>}
              </div>
              <DialogFooter className="gap-2">
                <Button type="button" variant="outline" className="min-h-11" disabled={enCours !== null} onClick={() => setACompter(null)}>Annuler</Button>
                <Button type="submit" className="min-h-11" disabled={enCours !== null}>{enCours !== null ? "Réouverture…" : "Rouvrir le lot"}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </details>
  )
}
