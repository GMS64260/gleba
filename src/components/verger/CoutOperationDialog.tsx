"use client"

/**
 * Correction du coût d'une opération depuis sa ligne (FB-0U5AW9) : la dépense
 * liée suit, sans saisir une seconde opération au coût négatif. Faite, elle y
 * reçoit aussi son temps de travail : planifiée puis cochée « Fait », elle
 * n'avait plus aucun champ où le noter.
 */

import * as React from "react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { useToast } from "@/hooks/use-toast"
import { AIDE_COUT_TRAVAIL } from "@/lib/interventions/couts"
import { libelleOperationArbre } from "@/lib/verger/operation-label"
import { lireCoutOperation } from "@/lib/verger/cout-operation"
import { cibleDe, type LigneCiblee } from "@/lib/verger/cible"
import { valeursVues } from "@/lib/verger/travail-corrige"
import { formatNombre } from "@/lib/format-utils"

interface Props {
  /** Opération à corriger ; `null` ferme la fenêtre. */
  operation: { id: number; type: string; fait: boolean; cout: number | null; tempsHeures?: number | null } & LigneCiblee | null
  symbole: string
  onClose: () => void
  /** Coût et temps lus au serveur : un champ corrigé ailleurs en fait partie. */
  onSaved: (maj: { id: number; cout?: number | null; tempsHeures?: number | null }) => void
}

export function CoutOperationDialog({ operation, symbole, onClose, onSaved }: Props) {
  const { toast } = useToast()
  const [cout, setCout] = React.useState("")
  const [temps, setTemps] = React.useState("")
  const [envoi, setEnvoi] = React.useState(false)
  const [erreur, setErreur] = React.useState<string | null>(null)
  // Coût et temps que la fenêtre a montrés : seul un champ changé part, le serveur le compare à l'état du moment.
  const [vu, setVu] = React.useState<{ cout: number | null; tempsHeures: number | null }>({ cout: null, tempsHeures: null })
  // Fenêtre sans déclencheur : au clavier, la place revient au bouton de la ligne.
  const origine = React.useRef<HTMLElement | null>(null)

  React.useEffect(() => {
    setCout(operation?.cout != null ? String(operation.cout) : "")
    setTemps(operation?.tempsHeures != null ? String(operation.tempsHeures) : "")
    setVu({ cout: operation?.cout ?? null, tempsHeures: operation?.tempsHeures ?? null })
    setErreur(null)
  }, [operation])

  // Un traitement est un achat ; toute autre opération est du travail.
  const travail = operation !== null && operation.type !== "traitement"

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!operation || envoi) return
    // Un ancien coût négatif, laissé tel quel, ne bloque pas la saisie du temps.
    const lecture = cout === (vu.cout != null ? String(vu.cout) : "") ? { cout: vu.cout } : lireCoutOperation(cout)
    if ("refus" in lecture) {
      setErreur(lecture.refus)
      return
    }
    const tempsHeures = temps.trim() === "" ? null : Number(temps.replace(",", "."))
    if (tempsHeures !== null && !(tempsHeures >= 0)) {
      setErreur("Le temps de travail est un nombre d’heures positif, par exemple 2,5.")
      return
    }
    const maj = {
      ...((lecture.cout ?? null) !== vu.cout ? { cout: lecture.cout ?? null } : {}),
      ...(operation.fait && tempsHeures !== vu.tempsHeures ? { tempsHeures } : {}),
    }
    if (Object.keys(maj).length === 0) {
      onClose()
      return
    }
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await fetch(`/api/arbres/operations/${operation.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...maj, vu: valeursVues(vu, maj) }),
      })
      const detail = await res.json().catch(() => null)
      if (!res.ok) {
        setErreur(detail?.error || "Enregistrement refusé")
        // Corrigé ailleurs : la liste reprend la valeur du moment, la saisie reste pour un second envoi.
        if (detail?.actuel) {
          setVu((v) => ({ ...v, ...detail.actuel }))
          onSaved({ id: operation.id, ...detail.actuel })
        }
        return
      }
      const enregistre = { ...vu, ...maj, ...(detail?.cout !== undefined ? { cout: detail.cout } : {}), ...(detail?.tempsHeures !== undefined ? { tempsHeures: detail.tempsHeures } : {}) }
      onSaved({ id: operation.id, ...enregistre })
      const coutAilleurs = !("cout" in maj) && enregistre.cout !== vu.cout
      toast({
        title: operation.fait ? "Coût et temps enregistrés" : "Coût prévu enregistré",
        description: coutAilleurs ? `Le coût, corrigé entre-temps sur un autre écran, reste à ${formatNombre(enregistre.cout ?? 0, 2)} ${symbole}.` : undefined,
      })
      onClose()
    } catch {
      setErreur("Enregistrement impossible, réessayez.")
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <Dialog open={operation !== null} onOpenChange={(ouvert) => !ouvert && onClose()}>
      <DialogContent
        className="max-w-md"
        onOpenAutoFocus={() => { origine.current = document.activeElement as HTMLElement | null }}
        onCloseAutoFocus={(e) => { e.preventDefault(); origine.current?.focus() }}
      >
        <DialogHeader>
          <DialogTitle>{operation?.fait ? "Coût et temps de l’opération" : "Coût prévu de l’opération"}</DialogTitle>
          <DialogDescription>
            {operation ? `${libelleOperationArbre(operation.type)}, ${cibleDe(operation).libelle} : ` : ""}
            {operation?.fait ? "la dépense liée en comptabilité suit ce montant." : "la dépense s’enregistre seulement quand l’opération est faite."}
          </DialogDescription>
        </DialogHeader>
        <form onChange={() => setErreur(null)} onSubmit={enregistrer} noValidate className="space-y-4">
          <div>
            <Label htmlFor="cout-operation">Coût ({symbole})</Label>
            <ChampNombre
              id="cout-operation"
              className="h-11"
              step="0.01"
              min="0"
              value={cout}
              onChange={(e) => setCout(e.target.value)}
              aria-describedby={[erreur && "cout-operation-erreur", travail && "cout-operation-aide"].filter(Boolean).join(" ") || undefined}
            />
            {travail && <p id="cout-operation-aide" className="mt-1.5 text-xs text-muted-foreground">{AIDE_COUT_TRAVAIL}</p>}
          </div>
          {operation?.fait && (
            <div>
              <Label htmlFor="temps-operation">Temps de travail (h)</Label>
              <ChampNombre id="temps-operation" className="h-11" step="any" min="0" value={temps} onChange={(e) => setTemps(e.target.value)} placeholder="2,5" />
            </div>
          )}
          {erreur && <p id="cout-operation-erreur" role="alert" className="text-sm text-destructive">{erreur}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={onClose} disabled={envoi}>
              Annuler
            </Button>
            <Button type="submit" className="h-11" disabled={envoi}>
              Enregistrer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
