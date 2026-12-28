"use client"

/** Clore, reporter ou rouvrir une échéance administrative, ou lui joindre une pièce, depuis la liste ou le calendrier. */

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useToast } from "@/hooks/use-toast"
import { LIBELLES_GESTE, prochaineEcheance, type EcheanceATraiter, type GesteEcheance } from "@/lib/elevage/echeances-administratives"
import { todayLocalISO } from "@/lib/format-utils"
import { jourEnLettres } from "@/lib/jour-civil"

const CHOIX: { geste: GesteEcheance; libelle: string }[] = [
  { geste: "faite", libelle: "La démarche est faite" },
  { geste: "reportee", libelle: "Elle est reportée" },
  { geste: "annulee", libelle: "Elle n’est plus à faire" },
]
const DATES: Record<GesteEcheance, string> = { faite: "Faite le", reportee: "Reportée le", annulee: "Annulée le", rouverte: "Rouverte le", piece: "Reçu le" }

async function envoyerPiece(fichier: File): Promise<{ fichierUrl: string; nomFichier: string }> {
  const corps = new FormData()
  corps.append("file", fichier)
  const res = await fetch("/api/upload/justificatif", { method: "POST", body: corps })
  const lu = await res.json().catch(() => null)
  if (!res.ok || !lu?.url) throw new Error(lu?.error || "Le justificatif n’a pas pu être envoyé. Rien n’est enregistré.")
  return { fichierUrl: lu.url, nomFichier: fichier.name }
}

interface Props {
  /** `null` ferme la fenêtre. */
  echeance: EcheanceATraiter | null
  /** Échéance déjà close : le seul geste à proposer. */
  geste?: "rouverte" | "piece"
  onClose: () => void
  onEnregistree: () => void
}

export function TraiterEcheanceDialog({ echeance, ...reste }: Props) {
  return (
    <Dialog open={echeance !== null} onOpenChange={(ouvert) => !ouvert && reste.onClose()}>
      {echeance && <Contenu key={echeance.id} e={echeance} {...reste} />}
    </Dialog>
  )
}

function Contenu({ e, geste: impose, onClose, onEnregistree }: Omit<Props, "echeance"> & { e: EcheanceATraiter }) {
  const { toast } = useToast()
  const id = React.useId()
  const [geste, setGeste] = React.useState<GesteEcheance>(impose ?? "faite")
  const [date, setDate] = React.useState(() => todayLocalISO())
  const [nouvelleDate, setNouvelleDate] = React.useState("")
  const [motif, setMotif] = React.useState("")
  const [fichier, setFichier] = React.useState<File | null>(null)
  const [suite, setSuite] = React.useState(e.annuelle)
  const [prochaine, setProchaine] = React.useState(() => prochaineEcheance(e.dateEcheance, todayLocalISO()))
  const [erreur, setErreur] = React.useState<string | null>(null)
  const [envoi, setEnvoi] = React.useState(false)
  const enCours = React.useRef(false)
  const clot = geste === "faite" || geste === "annulee"
  const sansMotif = geste === "faite" || geste === "piece"

  const enregistrer = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (enCours.current) return
    if (geste === "piece" && !fichier) return setErreur("Choisissez le justificatif à joindre.")
    if (!sansMotif && !motif.trim()) return setErreur("Indiquez pourquoi : le motif reste dans l’historique.")
    enCours.current = true
    setEnvoi(true)
    setErreur(null)
    try {
      const piece = fichier && geste !== "rouverte" ? await envoyerPiece(fichier) : {}
      const res = await fetch(`/api/elevage/administration/echeances/${e.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ geste, date, motif, versionLue: e.version, ...piece, ...(geste === "reportee" && { nouvelleDate }), ...(clot && suite && !e.suivante && { suivante: prochaine }) }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "L’enregistrement a été refusé.")
      toast({ title: `${e.libelle} : ${LIBELLES_GESTE[geste].toLowerCase()}` })
      onEnregistree()
      onClose()
    } catch (err) {
      setErreur(err instanceof TypeError ? "Pas de connexion. Votre saisie est toujours là, réessayez." : err instanceof Error ? err.message : "L’enregistrement a été refusé.")
    } finally {
      enCours.current = false
      setEnvoi(false)
    }
  }

  return (
    <DialogContent className="max-w-md">
      <form onChange={() => setErreur(null)} onSubmit={enregistrer} className="space-y-4">
        <DialogHeader>
          <DialogTitle>{e.libelle}</DialogTitle>
          <DialogDescription>À faire au plus tard le {jourEnLettres(e.dateEcheance)}.</DialogDescription>
        </DialogHeader>
        {!impose && (
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">Où en est la démarche ?</legend>
            {CHOIX.map((c) => (
              <label key={c.geste} className="flex min-h-11 items-center gap-2 text-sm sm:min-h-8">
                <input type="radio" name={`${id}-geste`} checked={geste === c.geste} onChange={() => { setGeste(c.geste); setSuite(c.geste === "faite" && e.annuelle); setErreur(null) }} />{c.libelle}
              </label>
            ))}
          </fieldset>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label htmlFor={`${id}-date`}>{DATES[geste]} *</Label><Input id={`${id}-date`} type="date" required max={todayLocalISO()} value={date} onChange={(ev) => setDate(ev.target.value)} /></div>
          {geste === "reportee" && <div><Label htmlFor={`${id}-nouvelle`}>Nouvelle date limite *</Label><Input id={`${id}-nouvelle`} type="date" required value={nouvelleDate} onChange={(ev) => setNouvelleDate(ev.target.value)} /></div>}
        </div>
        <div><Label htmlFor={`${id}-motif`}>{sansMotif ? "Remarque" : "Motif *"}</Label><Input id={`${id}-motif`} maxLength={500} value={motif} onChange={(ev) => setMotif(ev.target.value)} /></div>
        {geste !== "rouverte" && (
          <div>
            <Label htmlFor={`${id}-piece`}>{geste === "piece" ? "Justificatif *" : "Justificatif"}</Label>
            <Input id={`${id}-piece`} type="file" required={geste === "piece"} accept="application/pdf,image/jpeg,image/png" aria-describedby={`${id}-formats`} onChange={(ev) => setFichier(ev.target.files?.[0] ?? null)} />
            <p id={`${id}-formats`} className="text-xs text-muted-foreground">PDF, JPEG ou PNG, 10 Mo au maximum.</p>
          </div>
        )}
        {e.suivante && geste !== "piece" && <p className="text-sm text-muted-foreground">La prochaine échéance est déjà notée au {jourEnLettres(e.suivante)}. Elle se reporte ou s’annule à part.</p>}
        {clot && !e.suivante && (
          <div className="space-y-2">
            <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-8"><input type="checkbox" checked={suite} onChange={(ev) => setSuite(ev.target.checked)} />Noter la prochaine échéance</label>
            {suite && <div><Label htmlFor={`${id}-suite`}>À faire au plus tard le *</Label><Input id={`${id}-suite`} type="date" required value={prochaine} onChange={(ev) => setProchaine(ev.target.value)} /></div>}
          </div>
        )}
        {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={envoi}>Fermer</Button>
          <Button type="submit" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
