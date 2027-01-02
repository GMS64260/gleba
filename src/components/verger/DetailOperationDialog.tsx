"use client"

/**
 * Dossier complet d'une intervention : tout ce qui a été noté se relit, se
 * corrige et se supprime au même endroit, au téléphone comme à l'ordinateur. La
 * route garde les protections : un traitement conserve sa version d'avant au
 * registre, la dépense liée suit le coût.
 */

import * as React from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { SelectNatif } from "@/components/ui/select-natif"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { MaterielFieldset } from "@/components/phyto/MaterielFieldset"
import { LienCible } from "@/components/verger/ChoixCible"
import { RecoltesDuTravail } from "@/components/verger/RecoltesDuTravail"
import { useToast } from "@/hooks/use-toast"
import { avecEtatVu, vueTravail } from "@/lib/api/etat-vu"
import { todayLocalISO } from "@/lib/format-utils"
import { confirmDialog } from "@/lib/global-dialog"
import { statutOperationArbre, type StatutOperationArbre } from "@/lib/operation-arbre-statut"
import { LIBELLES_NATURE_PRODUIT, NATURES_PRODUIT_DECLAREES } from "@/lib/phyto/delai-avant-recolte"
import { saisieInvalide } from "@/lib/saisie/saisies-invalides"
import { corpsCorrection, lignesDetail, reprendreSaisie, saisieCorrection, type OperationDetail, type SaisieCorrection } from "@/lib/verger/detail-operation"
import { lireCoutOperation } from "@/lib/verger/cout-operation"
import { libelleOperationArbre } from "@/lib/verger/operation-label"
import { valeursVues } from "@/lib/verger/travail-corrige"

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
  onDeleted: (id: number) => void
  /** L'opération a changé ou disparu ailleurs : la liste se relit. */
  onPerimee: () => void
}

export function DetailOperationDialog({ operation, ...reste }: Props) {
  return (
    <Dialog open={operation !== null} onOpenChange={(ouvert) => !ouvert && reste.onClose()}>
      <DialogContent className="max-w-lg">{operation && <Dossier key={operation.id} operation={operation} {...reste} />}</DialogContent>
    </Dialog>
  )
}

function Dossier({ operation, symbole, montant, onClose, onSaved, onDeleted, onPerimee }: Props & { operation: OperationDetail }) {
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const [saisie, setSaisie] = React.useState<SaisieCorrection | null>(null)
  const [motif, setMotif] = React.useState("")
  // Le travail tel qu'il était à l'ouverture de la correction : ce qui a changé ailleurs depuis n'est pas pris pour une saisie.
  const [depart, setDepart] = React.useState<OperationDetail>(operation)
  // Corrigé ailleurs et abandonné ici : la liste se relit à la fermeture, une date changée d'année fermerait le dossier sous la saisie.
  const aRelire = React.useRef(false)
  const relire = React.useRef(onPerimee)
  relire.current = onPerimee
  React.useEffect(() => () => { if (aRelire.current) relire.current() }, [])
  const [envoi, setEnvoi] = React.useState(false)
  const [erreur, setErreur] = React.useState<string | null>(null)
  const id = React.useId()
  const noter = (champs: Partial<SaisieCorrection>) => setSaisie((s) => s && { ...s, ...champs })
  const auRegistre = operation.type === "traitement" && operation.fait
  const statut = statutOperationArbre(operation)
  const propose = statut === "a_confirmer"

  /** « Planifier » une proposition, « Solder » un travail dont la saison est passée. */
  const decider = async (corps: { aConfirmer: false } | { abandonneeLe: string }, dit: { title: string; description: string }) => {
    if (envoi) return
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await fetch(`/api/arbres/operations/${operation.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) })
      const lu = await res.json().catch(() => null)
      if (!res.ok) {
        setErreur(lu?.error || "Réessayez dans un instant.")
        return
      }
      onSaved({ id: operation.id, ...corps })
      toast(dit)
    } catch {
      setErreur("Vérifiez votre connexion, puis réessayez.")
    } finally {
      setEnvoi(false)
    }
  }

  const supprimer = async () => {
    if (envoi) return
    const suites = [
      operation.fait && operation.cout ? `Sa dépense de ${montant(operation.cout)} part avec elle.` : null,
      auRegistre ? "Ce traitement figure au registre : sa suppression y reste notée." : null,
    ].filter(Boolean)
    const question = suites.length ? suites.join(" ") : operation.fait ? "Ce travail ne figurera plus dans l’historique." : "Ce travail ne sera plus à faire."
    if (!(await confirmDialog(question, { title: "Supprimer cette opération ?", confirmLabel: "Supprimer" }))) return
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await fetch(avecEtatVu(`/api/arbres/operations/${operation.id}`, vueTravail(operation)), { method: "DELETE" })
      if (!res.ok) {
        // Déjà supprimée ailleurs : la relecture ferme ce dossier, le mot reste à l'écran.
        if (res.status === 404) toast({ title: "Cette opération était déjà supprimée" })
        else setErreur((await res.json().catch(() => null))?.error || "Suppression impossible. Réessayez dans un instant.")
        // Faite, corrigée ou supprimée entre-temps : la liste montre l'état du moment.
        if (res.status === 409 || res.status === 404) onPerimee()
        return
      }
      toast({ title: "Opération supprimée" })
      onDeleted(operation.id)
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
    const corps = corpsCorrection(depart, saisie)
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
        body: JSON.stringify({ ...corps, vu: valeursVues({ ...depart, operateurId: depart.operateur?.id }, corps), ...(auRegistre && motif.trim() ? { motif: motif.trim() } : {}) }),
      })
      const lu = await res.json().catch(() => null)
      if (!res.ok) {
        // Noté fait, ou remis à faire, ailleurs : la date saisie n'a plus d'objet, le dossier se relit.
        if (typeof lu?.actuel?.fait === "boolean") {
          toast({ variant: "destructive", title: "Correction non enregistrée", description: lu.error })
          setSaisie(null)
          onPerimee()
          return
        }
        setErreur(lu?.error || "Correction refusée. Réessayez.")
        // Corrigé ailleurs : la valeur du moment devient celle que l'on remplace, la saisie reste pour un second envoi.
        if (lu?.actuel) {
          const { operateurId, ...actuel } = lu.actuel as Partial<OperationDetail> & { operateurId?: string | null }
          const suivant: OperationDetail = { ...depart, ...actuel, ...(operateurId !== undefined ? { operateur: operateurId ? { id: operateurId, name: null } : null } : {}) }
          setDepart(suivant)
          setSaisie(reprendreSaisie(saisie, depart, suivant))
          aRelire.current = true
        }
        return
      }
      // L'arbre ou le lot de la réponse est réduit : la ligne garde le sien.
      const maj: Partial<OperationDetail> = { ...lu }
      delete maj.arbre
      delete maj.lotArbres
      onSaved({ ...maj, id: operation.id, ...("operateurId" in corps ? { operateur: null } : {}) })
      aRelire.current = false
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
          <Badge variant="outline">{ETATS[statut]}</Badge>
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
          {statut === "fenetre_depassee" && <p className="text-sm text-muted-foreground">Sa saison est passée. Choisissez une autre date avec « Corriger », ou soldez-la.</p>}
          {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
          <DialogFooter className="gap-2">
            {peutEcrire && <Button type="button" variant="ghost" className="h-11 text-destructive hover:text-destructive sm:mr-auto" disabled={envoi} onClick={() => void supprimer()}>Supprimer</Button>}
            <Button type="button" variant="outline" className="h-11" onClick={onClose}>Fermer</Button>
            {peutEcrire && statut === "fenetre_depassee" && <Button type="button" variant="outline" className="h-11" disabled={envoi} onClick={() => void decider({ abandonneeLe: `${todayLocalISO()}T00:00:00.000Z` }, { title: "Travail soldé", description: "Il reste dans l’historique, sans être à faire." })}>Solder</Button>}
            {peutEcrire && <Button type="button" variant={propose ? "outline" : "default"} className="h-11" disabled={envoi} onClick={() => { setDepart(operation); setSaisie(saisieCorrection(operation)) }}>Corriger</Button>}
            {peutEcrire && propose && <Button type="button" className="h-11" disabled={envoi} onClick={() => void decider({ aConfirmer: false }, { title: "Travail planifié", description: "Il compte maintenant dans les travaux à faire." })}>Planifier</Button>}
          </DialogFooter>
        </>
      ) : (
        <form onChange={() => setErreur(null)} onSubmit={enregistrer} className="space-y-4">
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
          {operation.type === "traitement" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor={`${id}-nature`}>Nature du produit</Label>
                <SelectNatif id={`${id}-nature`} className="h-11" value={saisie.natureProduit} onChange={(e) => noter({ natureProduit: e.target.value })}>
                  <option value="">Non précisée</option>
                  {NATURES_PRODUIT_DECLAREES.map((nature) => <option key={nature} value={nature}>{LIBELLES_NATURE_PRODUIT[nature]}</option>)}
                </SelectNatif>
              </div>
              <div>
                <Label htmlFor={`${id}-dar`}>Délai avant récolte (jours)</Label>
                <ChampNombre id={`${id}-dar`} entier className="h-11" min="0" step="1" value={saisie.dar} onChange={(e) => noter({ dar: e.target.value })} placeholder="0 s’il n’y en a pas" />
              </div>
            </div>
          )}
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
            <Button type="button" variant="outline" className="h-11" disabled={envoi} onClick={() => { setSaisie(null); setErreur(null); if (aRelire.current) { aRelire.current = false; onPerimee() } }}>Annuler</Button>
            <Button type="submit" className="h-11" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer la correction"}</Button>
          </DialogFooter>
        </form>
      )}
    </>
  )
}
