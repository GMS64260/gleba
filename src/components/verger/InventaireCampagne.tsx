"use client"

/**
 * De la campagne à l'inventaire : ce que chaque rang a déjà donné, ce qui reste,
 * et comment le passer au verger : fiches ou lot à créer, ou déjà saisis. Rouvrir la campagne ne propose que le reste.
 */

import * as React from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { SelectNatif } from "@/components/ui/select-natif"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { useToast } from "@/hooks/use-toast"
import { jourAffiche } from "@/lib/jour-civil"
import type { InventaireLu, LigneInventaire } from "@/lib/verger/inventaire-campagne"
import { nomsIndividuels } from "@/lib/verger/mouvements-lot"

type Inventaire = Omit<InventaireLu, "disponibles" | "lotsDisponibles"> & {
  disponibles: (Omit<InventaireLu["disponibles"][number], "datePlantation"> & { datePlantation: string | null })[]
  lotsDisponibles: (Omit<InventaireLu["lotsDisponibles"][number], "datePlantation"> & { datePlantation: string | null })[]
}
type Mode = "arbres" | "lot" | "rattacher" | "rattacher_lot"

const plants = (n: number) => `${n} plant${n > 1 ? "s" : ""}`
const nomLigne = (l: LigneInventaire) => [l.rang ? `Rang ${l.rang}` : null, l.variete ?? l.espece].filter(Boolean).join(", ") || "Plants de la campagne"

export function InventaireCampagne({ campagneId }: { campagneId: number }) {
  const peutEcrire = usePeutEcrire()
  const [inventaire, setInventaire] = React.useState<Inventaire | null>(null)
  const [echec, setEchec] = React.useState(false)
  const [tentative, setTentative] = React.useState(0)
  const [ouverte, setOuverte] = React.useState<number | null>(null)

  React.useEffect(() => {
    let perimee = false
    setEchec(false)
    fetch(`/api/arbres/campagnes/${campagneId}/inventaire`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((lu: Inventaire) => { if (!perimee) setInventaire(lu) })
      .catch(() => { if (!perimee) setEchec(true) })
    return () => { perimee = true }
  }, [campagneId, tentative])

  if (echec) return <EchecChargement message="L’inventaire de cette campagne n’a pas pu être lu." onReessayer={() => setTentative((n) => n + 1)} />
  if (!inventaire) return <p className="text-sm text-muted-foreground">Chargement…</p>
  return (
    <div className="space-y-3">
      {!inventaire.plantee && (
        <p className="rounded-md border border-lin bg-papier px-3 py-2 text-sm">Les plants passent à l’inventaire une fois la plantation réalisée : notez sa date dans l’onglet « Suivi reprise ».</p>
      )}
      <ul className="space-y-3">
        {inventaire.lignes.map((ligne, i) => (
          <li key={ligne.id ?? "campagne"} className="space-y-2 rounded-lg border p-3 text-sm">
            <p className="break-words font-medium">{nomLigne(ligne)}</p>
            <p className="break-words text-xs text-muted-foreground">
              {[plants(ligne.nombrePlants), ligne.provenance && `provenance : ${ligne.provenance}`, ligne.porteGreffe && `porte-greffe : ${ligne.porteGreffe}`].filter(Boolean).join(", ")}
            </p>
            {inventaire.plantee && <p>{ligne.enInventaire} à l’inventaire, {ligne.reste === 0 ? "rien à ajouter" : `${ligne.reste} à ajouter`}</p>}
            {(ligne.arbres.length > 0 || ligne.lots.length > 0) && (
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center">Voir ce qui en est issu</summary>
                <ul className="flex max-h-40 flex-wrap gap-x-4 gap-y-1 overflow-y-auto">
                  {ligne.lots.map((l) => <li key={`lot-${l.id}`}><Link className="underline" href={`/verger?tab=arbres#lot-${l.id}`}>Lot {l.nom} ({l.effectif})</Link></li>)}
                  {ligne.arbres.map((a) => <li key={a.id}><Link className="underline" href={`/verger/${a.id}`}>{a.nom}</Link></li>)}
                </ul>
              </details>
            )}
            {peutEcrire && inventaire.plantee && ligne.reste > 0 && (ouverte === i
              ? <Passer campagneId={campagneId} ligne={ligne} inventaire={inventaire} onAnnuler={() => setOuverte(null)} onFait={(lu) => { setInventaire(lu); setOuverte(null) }} onRelire={() => setTentative((n) => n + 1)} />
              : <Button type="button" className="h-11" onClick={() => setOuverte(i)}>Passer {plants(ligne.reste)} à l’inventaire</Button>)}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Passer({ campagneId, ligne, inventaire, onAnnuler, onFait, onRelire }: {
  campagneId: number
  ligne: LigneInventaire
  inventaire: Inventaire
  onAnnuler: () => void
  onFait: (inventaire: Inventaire) => void
  onRelire: () => void
}) {
  const { toast } = useToast()
  const { disponibles, disponiblesTronques, lotsDisponibles, surLaParcelle } = inventaire
  const [mode, setMode] = React.useState<Mode>("arbres")
  const [nombre, setNombre] = React.useState(String(ligne.reste))
  const [base, setBase] = React.useState([ligne.variete ?? ligne.espece, ligne.rang && `rang ${ligne.rang}`].filter(Boolean).join(" "))
  const [cochees, setCoches] = React.useState<number[]>([])
  // Rattachée ailleurs entre-temps, une fiche n'est plus proposée : elle ne part pas non plus.
  const coches = cochees.filter((c) => disponibles.some((a) => a.id === c))
  const [lotId, setLotId] = React.useState("")
  const [envoi, setEnvoi] = React.useState(false)
  const [erreur, setErreur] = React.useState<string | null>(null)
  const id = React.useId()
  const lotChoisi = lotsDisponibles.find((l) => String(l.id) === lotId)
  // Les premiers numéros libres, ceux que l'enregistrement donnera : 4 et 5 quand trois arbres existent déjà (FB-25E7XF).
  const exemples = nomsIndividuels(base, 2, inventaire.nomsNumerotes)
  const total = mode === "rattacher" ? coches.length : mode === "rattacher_lot" ? lotChoisi?.plants ?? 0 : Number(nombre) || 0

  const envoyer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (envoi) return
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await fetch(`/api/arbres/campagnes/${campagneId}/inventaire`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ligneId: ligne.id, mode, ...(mode === "rattacher" ? { arbreIds: coches } : mode === "rattacher_lot" ? { lotId: lotChoisi?.id } : { nombre: Number(nombre), base }) }),
      })
      const lu = await res.json().catch(() => null)
      if (!res.ok) {
        setErreur(lu?.error || "Rien n’a été ajouté. Réessayez.")
        if (res.status === 409) onRelire()
        return
      }
      toast({ title: mode === "lot" ? `Lot de ${plants(lu.nombre)} créé` : mode === "rattacher_lot" ? `Lot « ${lu.lot.nom} » rattaché, ${plants(lu.nombre)}` : mode === "rattacher" ? `${lu.nombre} fiche${lu.nombre > 1 ? "s" : ""} rattachée${lu.nombre > 1 ? "s" : ""}` : `${lu.nombre} arbre${lu.nombre > 1 ? "s" : ""} créé${lu.nombre > 1 ? "s" : ""}`, description: mode === "arbres" ? "Leurs étiquettes s’impriment depuis l’onglet Arbres." : undefined })
      onFait(lu.inventaire)
    } catch {
      setErreur("Vérifiez votre connexion, puis relisez l’inventaire avant de recommencer.")
      onRelire()
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <form onSubmit={envoyer} className="space-y-3 border-t pt-3">
      <div>
        <Label htmlFor={`${id}-mode`}>Comment ?</Label>
        <SelectNatif id={`${id}-mode`} className="h-11" value={mode} onChange={(e) => { setMode(e.target.value as Mode); setErreur(null) }}>
          <option value="arbres">Créer une fiche par arbre</option>
          <option value="lot">Créer un lot suivi en une ligne</option>
          {disponibles.length > 0 && <option value="rattacher">Rattacher des fiches déjà saisies</option>}
          {lotsDisponibles.length > 0 && <option value="rattacher_lot">Rattacher un lot déjà saisi</option>}
        </SelectNatif>
      </div>
      {mode === "rattacher" ? (
        <fieldset>
          <legend className="text-sm font-medium">{surLaParcelle ? "Fiches de la même parcelle, sans campagne" : "Fiches du verger, sans campagne"}</legend>
          <ul className="max-h-56 divide-y overflow-y-auto rounded-md border">
            {disponibles.map((a) => (
              <li key={a.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-1">
                  <input type="checkbox" className="size-5 shrink-0 accent-sauge" checked={coches.includes(a.id)} onChange={(e) => setCoches((c) => (e.target.checked ? [...c, a.id] : c.filter((x) => x !== a.id)))} />
                  <span className="min-w-0 break-words">{[a.nom, a.variete, a.datePlantation && `planté le ${jourAffiche(a.datePlantation)}`].filter(Boolean).join(", ")}</span>
                </label>
              </li>
            ))}
          </ul>
          {disponiblesTronques && <p className="mt-1 text-xs text-muted-foreground">Seules les {disponibles.length} premières fiches, par nom, sont proposées. Rattachez celles-ci : les suivantes apparaîtront ensuite.</p>}
        </fieldset>
      ) : mode === "rattacher_lot" ? (
        <div>
          <Label htmlFor={`${id}-lot`}>Lot {surLaParcelle ? "de la même parcelle" : "du verger"}, sans campagne *</Label>
          <SelectNatif id={`${id}-lot`} required className="h-11" value={lotId} onChange={(e) => setLotId(e.target.value)}>
            <option value="">Choisir</option>
            {lotsDisponibles.map((l) => <option key={l.id} value={l.id}>{[l.nom, l.variete, plants(l.plants), l.datePlantation && `planté le ${jourAffiche(l.datePlantation)}`].filter(Boolean).join(", ")}</option>)}
          </SelectNatif>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor={`${id}-nombre`}>Nombre de plants *</Label>
            <ChampNombre id={`${id}-nombre`} entier required min="1" max={String(ligne.reste)} className="h-11" value={nombre} onChange={(e) => setNombre(e.target.value)} />
          </div>
          <div>
            <Label htmlFor={`${id}-base`}>{mode === "lot" ? "Nom du lot *" : "Nom commun *"}</Label>
            <Input id={`${id}-base`} required maxLength={80} className="h-11" value={base} onChange={(e) => setBase(e.target.value)} />
          </div>
        </div>
      )}
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {total > ligne.reste ? `Il ne reste que ${plants(ligne.reste)} sur ce rang.`
          : mode === "lot" ? `Un lot de ${plants(total)} sera créé.`
          : mode === "rattacher_lot" ? (lotChoisi ? `Ses ${plants(total)} comptent sur ce rang, pertes et arbres déjà en fiches compris.` : "")
          : mode === "rattacher" ? `${total} fiche${total > 1 ? "s" : ""} choisie${total > 1 ? "s" : ""} sur ${ligne.reste} plants à ajouter.`
          : `${total} fiche${total > 1 ? "s" : ""} : « ${exemples[0]} »${total > 1 ? `, « ${exemples[1]} »${total > 2 ? "…" : ""}` : ""}`}
      </p>
      {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-11" disabled={envoi} onClick={onAnnuler}>Annuler</Button>
        <Button type="submit" className="h-11" disabled={envoi || total < 1 || total > ligne.reste}>{envoi ? "Enregistrement…" : mode === "lot" ? "Créer le lot" : mode === "rattacher" || mode === "rattacher_lot" ? "Rattacher" : "Créer les arbres"}</Button>
      </div>
    </form>
  )
}
