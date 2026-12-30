"use client"

/** Ajoute un bâtiment au plan par ses mesures, sans le dessiner. */

import * as React from "react"
import Link from "next/link"

import { ChoixCheptel, type LigneCheptel } from "@/components/elevage/ChoixCheptel"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { useSignalerSaisie } from "@/hooks/use-suivi-des-saisies"
import { useToast } from "@/hooks/use-toast"
import type { BatimentDeLaCarte } from "@/lib/elevage/batiments"
import { envoyerBatiment } from "@/lib/elevage/envoyer-placement"
import { labelTypeObjet } from "@/lib/jardin/objets-plan"
import { TYPES_BATIMENT } from "@/lib/jardin/ouvrages-plan"
import { LIEN_AJOUT_BATIMENT } from "@/lib/jardin/url-plan"
import { lireNombreSaisi } from "@/lib/saisie/nombre"

const SANS_PARCELLE = "aucune"
const champ = "h-11 text-base sm:text-sm"

export function AjouterBatiment({ parcelles, ici, proposee, pourLot, lots = [], onAjoute, onAnnuler }: {
  parcelles: ReadonlyArray<{ id: string; nom: string }>
  /** Parcelle où le poser, quand on part de sa fiche. */
  ici?: string | null
  /** Parcelle proposée d'avance, à confirmer : un lot au pré peut loger ailleurs. */
  proposee?: string | null
  /** Le lot dont on vient : il y loge. */
  pourLot?: { id: number; nom: string }
  /** Lots à qui proposer d'y loger. */
  lots?: readonly LigneCheptel[]
  onAjoute: (batiment: BatimentDeLaCarte) => void | Promise<void>
  onAnnuler: () => void
}) {
  const { toast } = useToast()
  const peutEcrire = usePeutEcrire()
  const id = React.useId()
  const premier = React.useRef<HTMLInputElement>(null)
  const [saisie, setSaisie] = React.useState({ nom: "", type: TYPES_BATIMENT[0] as (typeof TYPES_BATIMENT)[number], largeur: "", longueur: "" })
  const [parcelle, setParcelle] = React.useState(ici ?? parcelles.find((p) => p.id === proposee)?.id ?? (parcelles.length === 1 ? parcelles[0].id : parcelles.length === 0 ? SANS_PARCELLE : ""))
  const [loges, setLoges] = React.useState<Set<number>>(() => new Set())
  const [modifiee, setModifiee] = React.useState(false)
  useSignalerSaisie(modifiee)
  const [erreur, setErreur] = React.useState("")
  const [envoi, setEnvoi] = React.useState(false)
  React.useEffect(() => premier.current?.focus(), [])
  const changer = (champs: Partial<typeof saisie>) => setSaisie((s) => ({ ...s, ...champs }))

  const ajouter = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (envoi) return
    const largeur = lireNombreSaisi(saisie.largeur) ?? NaN, longueur = lireNombreSaisi(saisie.longueur) ?? NaN
    if (!(largeur > 0 && longueur > 0)) return setErreur("Indiquez la largeur et la longueur, en mètres.")
    if (!parcelle) return setErreur("Choisissez la parcelle du bâtiment.")
    setEnvoi(true)
    setErreur("")
    let batiment: BatimentDeLaCarte
    try {
      batiment = await envoyerBatiment({
        nom: saisie.nom, type: saisie.type, largeur, longueur,
        parcelleId: parcelle === SANS_PARCELLE ? null : parcelle,
        lots: pourLot ? [pourLot.id] : lots.filter((l) => loges.has(l.id)).map((l) => l.id),
      })
    } catch (e) {
      setErreur((e as Error).message)
      setEnvoi(false)
      return
    }
    toast({ title: `Bâtiment ajouté : ${batiment.nom}`, description: "Posé à côté du reste sur votre plan, où vous pouvez le déplacer." })
    await onAjoute(batiment)
  }

  if (!peutEcrire) return null
  return (
    <form noValidate aria-labelledby={`${id}-titre`} onSubmit={ajouter} onChange={() => { setErreur(""); setModifiee(true) }} className="max-w-md space-y-4">
      <h3 id={`${id}-titre`} className="font-medium">Ajouter un bâtiment</h3>
      <div>
        <Label htmlFor={`${id}-nom`}>Nom <span className="font-normal text-muted-foreground">(facultatif)</span></Label>
        <Input ref={premier} id={`${id}-nom`} className={champ} maxLength={100} autoComplete="off" placeholder="Chèvrerie, poulailler…" value={saisie.nom} disabled={envoi} onChange={(e) => changer({ nom: e.target.value })} />
      </div>
      <div>
        <Label htmlFor={`${id}-type`}>Type</Label>
        <SelectNatif id={`${id}-type`} className={champ} value={saisie.type} disabled={envoi} onChange={(e) => changer({ type: e.target.value as typeof saisie.type })}>
          {TYPES_BATIMENT.map((t) => <option key={t} value={t}>{labelTypeObjet(t)}</option>)}
        </SelectNatif>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor={`${id}-largeur`}>Largeur (m)</Label>
          <ChampDecimal id={`${id}-largeur`} className={champ} value={saisie.largeur} disabled={envoi} onValeur={(largeur) => changer({ largeur })} />
        </div>
        <div>
          <Label htmlFor={`${id}-longueur`}>Longueur (m)</Label>
          <ChampDecimal id={`${id}-longueur`} className={champ} value={saisie.longueur} disabled={envoi} onValeur={(longueur) => changer({ longueur })} />
        </div>
      </div>
      {!ici && parcelles.length > 1 && (
        <div>
          <Label htmlFor={`${id}-parcelle`}>Parcelle</Label>
          <SelectNatif id={`${id}-parcelle`} className={champ} value={parcelle} disabled={envoi} onChange={(e) => setParcelle(e.target.value)}>
            <option value="" disabled>Choisir une parcelle</option>
            {parcelles.map((p) => <option key={p.id} value={p.id}>{p.nom}</option>)}
            <option value={SANS_PARCELLE}>Aucune parcelle</option>
          </SelectNatif>
        </div>
      )}
      {!pourLot && <ChoixCheptel titre="Lots qui y logent" lignes={lots} coches={loges} onCoches={setLoges} disabled={envoi} />}
      {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" className="min-h-11" disabled={envoi}>{envoi ? "Enregistrement…" : pourLot ? `Ajouter et y loger ${pourLot.nom}` : "Ajouter le bâtiment"}</Button>
        <Button type="button" variant="outline" className="min-h-11" disabled={envoi} onClick={onAnnuler}>Annuler</Button>
      </div>
      <Link href={LIEN_AJOUT_BATIMENT} className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-2">Le dessiner plutôt sur le plan</Link>
    </form>
  )
}
