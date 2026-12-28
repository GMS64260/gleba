"use client"

/**
 * Dossier complet d'une intervention : tout ce qui a été noté se relit et se
 * corrige au même endroit. La route garde les protections : un traitement
 * conserve sa version d'avant au registre, la dépense liée suit le coût.
 */

import * as React from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { MaterielFieldset } from "@/components/phyto/MaterielFieldset"
import { LienCible } from "@/components/verger/ChoixCible"
import { RecoltesDuTravail } from "@/components/verger/RecoltesDuTravail"
import { useToast } from "@/hooks/use-toast"
import { todayLocalISO } from "@/lib/format-utils"
import { statutOperationArbre, type StatutOperationArbre } from "@/lib/operation-arbre-statut"
import { saisieInvalide } from "@/lib/saisie/saisies-invalides"
import { corpsCorrection, lignesDetail, saisieCorrection, type OperationDetail, type SaisieCorrection } from "@/lib/verger/detail-operation"
import { lireCoutOperation } from "@/lib/verger/cout-operation"
import { libelleOperationArbre } from "@/lib/verger/operation-label"

const ETATS: Record<StatutOperationArbre, string> = {
  faite: "Faite", soldee: "Soldée", a_confirmer: "À décider", a_faire: "À faire", a_venir: "Prévue", en_retard: "En retard", fenetre_depassee: "Fenêtre dépassée",
}

interface Props {
  /** Opération ouverte ; `null` ferme la fenêtre. */
  operation: OperationDetail | null
  symbole: string
  montant: (valeur: number) => string
  onClose: () => void
  onSaved: (maj: Partial<OperationDetail> & { id: number }) => void
}

export function DetailOperationDialog({ operation, ...reste }: Props) {
  return (
    <Dialog open={operation !== null} onOpenChange={(ouvert) => !ouvert && reste.onClose()}>
      <DialogContent className="max-w-lg">{operation && <Dossier key={operation.id} operation={operation} {...reste} />}</DialogContent>
    </Dialog>
  )
}

function Dossier({ operation, symbole, montant, onClose, onSaved }: Props & { operation: OperationDetail }) {
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const [saisie, setSaisie] = React.useState<SaisieCorrection | null>(null)
  const [motif, setMotif] = React.useState("")
  const [envoi, setEnvoi] = React.useState(false)
  const [erreur, setErreur] = React.useState<string | null>(null)
  const id = React.useId()
  const noter = (champs: Partial<SaisieCorrection>) => setSaisie((s) => s && { ...s, ...champs })
  const auRegistre = operation.type === "traitement" && operation.fait
  const propose = statutOperationArbre(operation) === "a_confirmer"

  const planifier = async () => {
    if (envoi) return
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await fetch(`/api/arbres/operations/${operation.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ aConfirmer: false }) })
      const lu = await res.json().catch(() => null)
      if (!res.ok) {
        setErreur(lu?.error || "Réessayez dans un instant.")
        return
      }
      onSaved({ id: operation.id, aConfirmer: false })
      toast({ title: "Travail planifié", description: "Il compte maintenant dans les travaux à faire." })
    } catch {
      setErreur("Vérifiez votre connexion, puis réessayez.")
    } finally {
      setEnvoi(false)
    }
  }

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!saisie || envoi || saisieInvalide()) return
    const cout = lireCoutOperation(saisie.cout)
    if ("refus" in cout) {
      setErreur(cout.refus)
      return
    }
    const corps = corpsCorrection(operation, saisie)
    if (Object.keys(corps).length === 0) {
      setSaisie(null)
      return
    }
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await fetch(`/api/arbres/operations/${operation.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...corps, ...(auRegistre && motif.trim() ? { motif: motif.trim() } : {}) }),
      })
      const lu = await res.json().catch(() => null)
      if (!res.ok) {
        setErreur(lu?.error || "Correction refusée. Réessayez.")
        return
      }
      // L'arbre ou le lot de la réponse est réduit : la ligne garde le sien.
      const maj: Partial<OperationDetail> = { ...lu }
      delete maj.arbre
      delete maj.lotArbres
      onSaved({ ...maj, id: operation.id, ...("operateurId" in corps ? { operateur: null } : {}) })
      toast({ title: "Intervention corrigée", description: auRegistre ? "La version d’avant reste consultable au registre." : undefined })
      setSaisie(null)
    } catch {
      setErreur("Correction impossible. Vérifiez votre connexion, puis réessayez.")
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex flex-wrap items-center gap-2 pr-6">
          {libelleOperationArbre(operation.type)}
          <Badge variant="outline">{ETATS[statutOperationArbre(operation)]}</Badge>
        </DialogTitle>
        <DialogDescription asChild>
          <div className="text-left"><LienCible ligne={operation} className="break-words underline" /></div>
        </DialogDescription>
      </DialogHeader>

      {saisie === null ? (
        <>
          <dl className="grid grid-cols-[8.5rem_1fr] gap-x-3 gap-y-2 text-sm">
            {lignesDetail(operation, montant).map(({ libelle, valeur }) => (
              <React.Fragment key={libelle}>
                <dt className="text-muted-foreground">{libelle}</dt>
                <dd className="min-w-0 whitespace-pre-wrap break-words">{valeur}</dd>
              </React.Fragment>
            ))}
          </dl>
          {operation.type === "recolte" && operation.fait && (
            <section aria-labelledby={`${id}-recoltes`} className="space-y-2 border-t pt-4">
              <h3 id={`${id}-recoltes`} className="text-sm font-medium">Récoltes pesées</h3>
              <RecoltesDuTravail operation={operation} onChange={(recoltes) => onSaved({ id: operation.id, recoltes })} />
            </section>
          )}
          {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={onClose}>Fermer</Button>
            {peutEcrire && <Button type="button" variant={propose ? "outline" : "default"} className="h-11" disabled={envoi} onClick={() => setSaisie(saisieCorrection(operation))}>Corriger</Button>}
            {peutEcrire && propose && <Button type="button" className="h-11" disabled={envoi} onClick={() => void planifier()}>Planifier</Button>}
          </DialogFooter>
        </>
      ) : (
        <form onSubmit={enregistrer} className="space-y-4">
          <div>
            <Label htmlFor={`${id}-jour`}>{operation.fait ? "Date de réalisation *" : "Date prévue *"}</Label>
            <Input id={`${id}-jour`} type="date" required className="h-11" max={operation.fait ? todayLocalISO() : undefined} value={saisie.jour} onChange={(e) => noter({ jour: e.target.value })} />
          </div>
          <div>
            <Label htmlFor={`${id}-description`}>Consigne</Label>
            <Input id={`${id}-description`} className="h-11" value={saisie.description} onChange={(e) => noter({ description: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="col-span-2 sm:col-span-1">
              <Label htmlFor={`${id}-produit`}>Produit</Label>
              <Input id={`${id}-produit`} className="h-11" value={saisie.produit} onChange={(e) => noter({ produit: e.target.value })} />
            </div>
            <div>
              <Label htmlFor={`${id}-quantite`}>Quantité</Label>
              <ChampNombre id={`${id}-quantite`} className="h-11" step="any" min="0" value={saisie.quantite} onChange={(e) => noter({ quantite: e.target.value })} />
            </div>
            <div>
              <Label htmlFor={`${id}-unite`}>Unité</Label>
              <Input id={`${id}-unite`} className="h-11" value={saisie.unite} onChange={(e) => noter({ unite: e.target.value })} placeholder="L, kg, g" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {operation.fait && (
              <div>
                <Label htmlFor={`${id}-temps`}>Durée (h)</Label>
                <ChampNombre id={`${id}-temps`} className="h-11" step="any" min="0" value={saisie.tempsHeures} onChange={(e) => noter({ tempsHeures: e.target.value })} placeholder="2,5" />
              </div>
            )}
            <div>
              <Label htmlFor={`${id}-cout`}>{operation.fait ? "Coût" : "Coût prévu"} ({symbole})</Label>
              <ChampNombre id={`${id}-cout`} className="h-11" step="0.01" min="0" value={saisie.cout} onChange={(e) => noter({ cout: e.target.value })} />
            </div>
          </div>
          <div>
            <Label htmlFor={`${id}-intervenant`}>Intervenant</Label>
            <Input id={`${id}-intervenant`} className="h-11" value={saisie.intervenant} onChange={(e) => noter({ intervenant: e.target.value })} />
          </div>
          <MaterielFieldset value={saisie.materiel} onChange={(materiel) => noter({ materiel })} />
          <div>
            <Label htmlFor={`${id}-notes`}>Notes</Label>
            <Textarea id={`${id}-notes`} rows={4} value={saisie.notes} onChange={(e) => noter({ notes: e.target.value })} />
          </div>
          {auRegistre && (
            <div>
              <Label htmlFor={`${id}-motif`}>Motif de la correction</Label>
              <Input id={`${id}-motif`} className="h-11" value={motif} onChange={(e) => setMotif(e.target.value)} aria-describedby={`${id}-motif-aide`} />
              <p id={`${id}-motif-aide`} className="mt-1.5 text-xs text-muted-foreground">Ce traitement figure au registre : sa version d’avant y reste, avec ce motif.</p>
            </div>
          )}
          {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="h-11" disabled={envoi} onClick={() => { setSaisie(null); setErreur(null) }}>Annuler</Button>
            <Button type="submit" className="h-11" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer la correction"}</Button>
          </DialogFooter>
        </form>
      )}
    </>
  )
}
