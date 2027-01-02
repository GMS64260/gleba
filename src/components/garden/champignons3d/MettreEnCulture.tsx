"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Sprout } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { useExploitation } from "@/hooks/use-exploitation"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { useToast } from "@/hooks/use-toast"
import { avertissementsReponse } from "@/lib/cultures/avertissements-reponse"
import { envoiIncertain, STATUTS_SANS_VERDICT } from "@/lib/creation-cliente"
import { cocherApresSaisieManuelle, etapeDejaRealisable } from "@/lib/cultures/deja-fait"
import { jourLocalISO } from "@/lib/jour-civil"
import { libelleTypeEspece } from "@/lib/validations/espece"
import type { Collection, Forme } from "./catalogue"
import { cultureDe, especeACreer, especeDe, refusDe, uniteDe, type EspeceConnue, type Saisie } from "./mise-en-culture"

type Reponse = { id?: string | number; error?: string; conflit?: string } | null

async function envoyer(method: "POST" | "PUT", adresse: string, corps: unknown): Promise<{ statut: number; recu: Reponse }> {
  const reponse = await fetch(adresse, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) })
  // Une passerelle qui répond à la place du serveur ne dit pas si la fiche est créée.
  if (STATUTS_SANS_VERDICT.includes(reponse.status)) throw new TypeError("Réponse de passerelle")
  return { statut: reponse.status, recu: await reponse.json().catch(() => null) }
}

/** « Mettre en culture » : crée l'espèce si la ferme ne l'a pas, puis sa culture, sans planche. */
export function MettreEnCulture({ collection, forme, support, className }: { collection: Collection; forme: Forme; support: string; className?: string }) {
  const { peutEcrire } = useExploitation()
  const [ouvert, setOuvert] = React.useState(false)
  if (!peutEcrire) return null
  return (
    <div className={className}>
      <Button type="button" className="min-h-11 w-full" onClick={() => setOuvert(true)}>
        <Sprout className="mr-2 h-4 w-4" aria-hidden="true" />Mettre en culture
      </Button>
      <Dialog open={ouvert} onOpenChange={setOuvert}>
        {ouvert && <Formulaire collection={collection} forme={forme} support={support} onFermer={() => setOuvert(false)} />}
      </Dialog>
    </div>
  )
}

function Formulaire({ collection, forme, support, onFermer }: { collection: Collection; forme: Forme; support: string; onFermer: () => void }) {
  const router = useRouter()
  const { toast } = useToast()
  const { contexte } = useExploitation()
  const [especes, setEspeces] = React.useState<EspeceConnue[] | null>(null)
  const [saisie, setSaisie] = React.useState<Saisie>({ nombre: Number.NaN, ensemencement: jourLocalISO(new Date()), fait: false, recolte: "", mycelium: "" })
  const [ranger, setRanger] = React.useState(true)
  const [refus, setRefus] = React.useState<string | null>(null)
  const [envoi, setEnvoi] = React.useState(false)
  const creee = React.useRef<string | null>(null)
  const id = React.useId()

  const listes = useListesDeChoix(React.useCallback((encoreUtile) => lireListesDeChoix({
    "espèces de la ferme": { url: "/api/especes?pageSize=500", recevoir: json => setEspeces(lignesDe<EspeceConnue>(json)) },
  }, encoreUtile), []))
  const connue = especes ? especeDe(collection, forme, especes, contexte?.tenantId ?? null) : undefined
  // La sienne, créée en légume faute de mieux : ses sacs passeraient pour des plants à semer.
  const aRanger = connue && connue.type !== "champignon" ? connue : undefined
  const nomSupport = collection.supports.get(support)!.nom
  const changer = (change: Partial<Saisie>) => setSaisie(s => ({ ...s, ...change }))

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (envoi || !especes) return
    const motif = refusDe(saisie, support)
    if (motif) return setRefus(motif)
    setEnvoi(true)
    setRefus(null)
    let fini = false
    try {
      let especeId = connue?.id ?? creee.current
      if (!especeId) {
        const { statut, recu } = await envoyer("POST", "/api/especes", especeACreer(forme))
        // Déjà là sous ce nom (créée depuis un autre écran) : c'est elle qu'il faut employer.
        const trouvee = statut === 409 ? recu?.conflit : statut < 300 ? recu?.id : undefined
        if (!trouvee) throw new Error(recu?.error || "L’espèce n’a pas pu être créée.")
        especeId = creee.current = String(trouvee)
      }
      if (aRanger && ranger) {
        const { statut, recu } = await envoyer("PUT", `/api/especes/${encodeURIComponent(aRanger.id)}`, { type: "champignon" })
        if (statut >= 300) throw new Error(recu?.error || "L’espèce n’a pas pu être rangée dans les champignons.")
      }
      const { statut, recu } = await envoyer("POST", "/api/cultures", cultureDe(especeId, nomSupport, saisie))
      if (statut >= 300 || !recu?.id) throw new Error(recu?.error || "La culture n’a pas pu être créée.")
      fini = true
      const avertissements = avertissementsReponse(recu)
      toast(avertissements.length
        ? { title: "Culture créée, à vérifier", description: avertissements.join(" · "), duration: 15_000 }
        : { title: "Culture créée", description: `${connue?.nom ?? connue?.id ?? forme.nom}, ${saisie.nombre} ${uniteDe(support)}.` })
      router.push(`/maraichage/cultures/${recu.id}`)
    } catch (erreur) {
      setRefus(envoiIncertain(erreur)
        ? "Réponse non reçue. La culture est peut-être enregistrée : vérifiez la liste des cultures avant de recommencer. Un nouvel essai avec les mêmes valeurs n’en créera pas une seconde."
        : erreur instanceof Error ? erreur.message : "Erreur inconnue")
    } finally {
      if (!fini) setEnvoi(false)
    }
  }

  return (
    <DialogContent className="max-w-md">
      <form onSubmit={enregistrer} onChange={() => setRefus(null)} noValidate className="space-y-4">
        <DialogHeader>
          <DialogTitle>{forme.nom}, {nomSupport.toLowerCase()}</DialogTitle>
          <DialogDescription>
            {!especes ? "Lecture de vos espèces…"
              : connue ? `La culture sera rattachée à ${connue.userId === contexte?.tenantId ? "votre " : "l’"}espèce « ${connue.nom ?? connue.id} » (${libelleTypeEspece(connue.type).toLowerCase()}), sans planche.`
                : `« ${forme.nom} » sera ajouté à vos espèces, et sa culture créée sans planche.`}
          </DialogDescription>
        </DialogHeader>
        {aRanger && (
          <div className="space-y-1 text-sm">
            <label className="flex min-h-6 items-center gap-2">
              <Checkbox checked={ranger} onCheckedChange={v => setRanger(v === true)} />La ranger dans les champignons
            </label>
            {!ranger && <p className="text-ardoise">Vos {uniteDe(support)} compteront comme des plants à prévoir.</p>}
          </div>
        )}
        <ListesNonLues listes={listes} suite="Elles servent à ne pas créer deux fois la même." />
        <div>
          <Label htmlFor={`${id}-nombre`}>Nombre de {uniteDe(support)} *</Label>
          <ChampNombre id={`${id}-nombre`} entier min="1" className="mt-1" value={Number.isNaN(saisie.nombre) ? "" : saisie.nombre} onChange={e => changer({ nombre: e.target.value ? Number(e.target.value) : Number.NaN })} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor={`${id}-date`}>Ensemencement *</Label>
            <Input id={`${id}-date`} type="date" required className="mt-1" value={saisie.ensemencement} onChange={e => changer({ ensemencement: e.target.value, fait: cocherApresSaisieManuelle(e.target.value) })} />
            {etapeDejaRealisable(saisie.ensemencement) && (
              <label className="mt-2 flex min-h-6 items-center gap-2 text-sm">
                <Checkbox checked={saisie.fait} onCheckedChange={v => changer({ fait: v === true })} />Déjà fait
              </label>
            )}
          </div>
          <div>
            <Label htmlFor={`${id}-recolte`}>Première récolte attendue</Label>
            <Input id={`${id}-recolte`} type="date" className="mt-1" min={saisie.ensemencement || undefined} value={saisie.recolte} onChange={e => changer({ recolte: e.target.value })} />
          </div>
        </div>
        <div>
          <Label htmlFor={`${id}-mycelium`}>Mycélium (souche, lot, fournisseur)</Label>
          <Input id={`${id}-mycelium`} className="mt-1" autoComplete="off" maxLength={200} value={saisie.mycelium} onChange={e => changer({ mycelium: e.target.value })} />
        </div>
        {refus && <p role="alert" className="text-sm text-destructive">{refus}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onFermer} disabled={envoi}>Annuler</Button>
          <Button type="submit" disabled={envoi || !especes}>{envoi ? "Création…" : "Créer la culture"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
