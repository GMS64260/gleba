"use client"

/** Bâtiment du plan où loge un lot, choisi ou ajouté depuis sa fiche. */

import * as React from "react"
import Link from "next/link"

import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { AjouterBatiment } from "@/components/elevage/AjouterBatiment"
import { PlaceBatiment } from "@/components/elevage/LotsDuBatiment"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { Skeleton } from "@/components/ui/skeleton"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { useToast } from "@/hooks/use-toast"
import { direTetes, intituleBatiment, type BatimentElevage, type ElevageDesBatiments } from "@/lib/elevage/batiments"
import { lienBatiment3D } from "@/lib/jardin/url-plan"

const lien = "inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-2 sm:min-h-6"

export function BatimentLot({ lotId, nom, version, parcelleId }: {
  lotId: number
  nom: string
  version: number
  /** Parcelle où est le lot, proposée pour son nouveau bâtiment. */
  parcelleId?: string | null
}) {
  const peutEcrire = usePeutEcrire()
  const bouton = React.useRef<HTMLButtonElement>(null)
  const [saisie, setSaisie] = React.useState<"choisir" | "ajouter" | null>(null)
  const { donnees, erreur, recharger } = useChargement(`batiment-lot:${lotId}:${version}`,
    (signal) => lireJson<{ data: ElevageDesBatiments }>("/api/elevage/batiments", signal).then((r) => r.data))
  const batiments = donnees?.batiments ?? []
  const actuel = batiments.find((b) => b.lots.some((l) => l.id === lotId))
  const voisins = actuel?.lots.filter((l) => l.id !== lotId) ?? []

  // Le formulaire refermé emporte le focus : il revient au bouton qui l'a ouvert.
  const refermer = () => {
    setSaisie(null)
    requestAnimationFrame(() => bouton.current?.focus())
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">Bâtiment</CardTitle>
          {peutEcrire && !saisie && donnees && (
            <Button ref={bouton} size="sm" variant="outline" className="min-h-11 sm:min-h-9" onClick={() => setSaisie(batiments.length > 0 ? "choisir" : "ajouter")}>
              {actuel ? "Changer de bâtiment" : batiments.length > 0 ? "Choisir un bâtiment" : "Ajouter un bâtiment"}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {!!erreur && <EchecChargement message="Les bâtiments n’ont pas pu être lus." onReessayer={() => void recharger()} />}
        {!donnees && !erreur && <Skeleton className="h-12 w-full" />}
        {donnees && batiments.length === 0 && !saisie && (
          <p className="max-w-prose text-sm text-muted-foreground">
            Aucun bâtiment sur votre plan.{peutEcrire && " Donnez les mesures de la chèvrerie, du poulailler ou du tunnel : ce lot y logera, et vous lirez la place par tête."}
          </p>
        )}
        {peutEcrire && saisie === "ajouter" && donnees ? (
          <AjouterBatiment parcelles={donnees.parcelles} proposee={parcelleId} pourLot={{ id: lotId, nom }} onAnnuler={refermer}
            onAjoute={async () => { await recharger(); refermer() }} />
        ) : peutEcrire && saisie === "choisir" ? (
          <Choix lotId={lotId} nom={nom} batiments={batiments} actuel={actuel?.id ?? null} onAnnuler={refermer} onAjouter={() => setSaisie("ajouter")}
            onEnregistre={async () => { await recharger(); refermer() }} />
        ) : actuel ? (
          <>
            <p className="text-lg font-semibold">{actuel.nom}</p>
            <PlaceBatiment batiment={actuel} />
            {voisins.length > 0 && <p className="text-sm">Avec {voisins.map((l) => `${l.nom} (${direTetes(l.tetes)})`).join(", ")}.</p>}
            <div className="flex flex-wrap gap-x-4">
              {actuel.ouvrable && <Link href={lienBatiment3D(actuel.id)} className={lien}>Voir en 3D</Link>}
              <Link href="/elevage/batiments" className={lien}>Tous les bâtiments</Link>
            </div>
          </>
        ) : batiments.length > 0 && (
          <p className="max-w-prose text-sm text-muted-foreground">
            Aucun bâtiment choisi. Une fois ce lot logé, sa place par tête, ses soins et ses délais d’attente se lisent bâtiment par bâtiment.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

const FAMILLES = [
  { titre: "Bâtiments", accepte: (b: BatimentElevage) => b.type !== "serre" && b.type !== "tunnel" },
  { titre: "Serres et tunnels", accepte: (b: BatimentElevage) => b.type === "serre" || b.type === "tunnel" },
]

function Choix({ lotId, nom, batiments, actuel, onAnnuler, onAjouter, onEnregistre }: {
  lotId: number
  nom: string
  batiments: BatimentElevage[]
  actuel: number | null
  onAnnuler: () => void
  onAjouter: () => void
  onEnregistre: () => Promise<void>
}) {
  const { toast } = useToast()
  const id = React.useId()
  const champ = React.useRef<HTMLSelectElement>(null)
  const [choix, setChoix] = React.useState(actuel === null ? "" : String(actuel))
  const [erreur, setErreur] = React.useState<string | null>(null)
  const [envoi, setEnvoi] = React.useState(false)
  React.useEffect(() => champ.current?.focus(), [])

  const enregistrer = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (envoi) return
    const batimentId = choix === "" ? null : Number(choix)
    if (batimentId === actuel) return onAnnuler()
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await fetch(`/api/elevage/lots/${lotId}/batiment`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batimentId }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "Le bâtiment n’a pas été enregistré. Réessayez.")
      const batiment = batiments.find((b) => b.id === batimentId)
      toast({ title: batiment ? `Bâtiment : ${batiment.nom}` : "Bâtiment retiré", description: nom })
      await onEnregistre()
    } catch (err) {
      setErreur(err instanceof TypeError ? "Pas de connexion. Votre choix est toujours là, réessayez." : (err as Error).message)
      setEnvoi(false)
    }
  }

  return (
    <form onSubmit={enregistrer} onChange={() => setErreur(null)} className="space-y-3">
      <div className="max-w-sm">
        <Label htmlFor={id}>Où loge ce lot ?</Label>
        {/* Au téléphone, le focus laisse voir les boutons au-dessus de la barre du bas. */}
        <SelectNatif ref={champ} id={id} className="h-11 scroll-mb-[calc(var(--navigation-basse-h,0px)+8.5rem)] text-base sm:h-9 sm:text-sm" value={choix} disabled={envoi} onChange={(ev) => setChoix(ev.target.value)}>
          <option value="">Aucun bâtiment</option>
          {FAMILLES.map(({ titre, accepte }) => {
            const proposes = batiments.filter(accepte)
            return proposes.length > 0 && (
              <optgroup key={titre} label={titre}>{proposes.map((b) => <option key={b.id} value={b.id}>{intituleBatiment(b)}</option>)}</optgroup>
            )
          })}
        </SelectNatif>
      </div>
      {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" className="min-h-11 sm:min-h-9" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer"}</Button>
        <Button type="button" variant="outline" className="min-h-11 sm:min-h-9" onClick={onAnnuler} disabled={envoi}>Annuler</Button>
        <button type="button" onClick={onAjouter} disabled={envoi} className={`${lien} sm:ml-2`}>Il manque un bâtiment ? L’ajouter</button>
      </div>
    </form>
  )
}
