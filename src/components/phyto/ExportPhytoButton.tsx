"use client"

/**
 * DEV3 audit Marc 2026-05-14 - Bloquant #2.
 *
 * Bouton d'export du registre phyto (PDF ou CSV) avec dialog de filtres :
 *   - Période (from, to)
 *   - Parcelle d'application
 *   - Produit (recherche libre)
 *   - Méthode de traitement
 *
 * L'export consomme la route /api/registre-phyto/export.
 */

import { saisieInvalide } from "@/lib/saisie/saisies-invalides"
import * as React from "react"
import { ouvrirApercu } from "@/lib/apercu-document"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Download, FileText } from "lucide-react"
import { METHODES_TRAITEMENT, PRODUIT_CLASSIFICATIONS } from "@/lib/phyto/methodes"
import { alertDialog, confirmDialog } from "@/lib/global-dialog"

interface ExportPhytoButtonProps {
  format: "pdf" | "csv"
}

export function ExportPhytoButton({ format }: ExportPhytoButtonProps) {
  const [open, setOpen] = React.useState(false)
  const [from, setFrom] = React.useState(() => `${new Date().getFullYear()}-01-01`)
  const [to, setTo] = React.useState(() => `${new Date().getFullYear()}-12-31`)
  const [parcelleId, setParcelleId] = React.useState("")
  const [especeId, setEspeceId] = React.useState("")
  const [produit, setProduit] = React.useState("")
  const [methode, setMethode] = React.useState("")
  const [parcelles, setParcelles] = React.useState<{ id: string; nom: string }[]>([])
  const [downloading, setDownloading] = React.useState(false)

  const [parcellesNonLues, setParcellesNonLues] = React.useState(false)
  const lireParcelles = React.useCallback(() => {
    fetch("/api/parcelles")
      .then((r) => { if (!r.ok) throw new Error("parcelles non lues"); return r.json() })
      .then((data) => {
        const arr = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : []
        setParcelles(arr.map((p: { id: string; nom: string }) => ({ id: p.id, nom: p.nom })))
        setParcellesNonLues(false)
      })
      .catch(() => setParcellesNonLues(true))
  }, [])
  React.useEffect(() => { if (open) lireParcelles() }, [open, lireParcelles])

  const handleExport = async () => {
    // Une date vidée exportait l'année en cours, une date à moitié écrite aussi.
    if (saisieInvalide()) return
    setDownloading(true)
    try {
      const params = new URLSearchParams({
        format,
        from,
        to,
        ...(parcelleId && parcelleId !== "all" ? { parcelleId } : {}),
        ...(especeId.trim() ? { especeId: especeId.trim() } : {}),
        ...(produit.trim() ? { produit: produit.trim() } : {}),
        ...(methode && methode !== "all" ? { methode } : {}),
      })
      // 2026-08-19 — le PDF s'AFFICHE (écran d'aperçu, téléchargement à un clic) ;
      // le CSV, qui n'a aucun rendu utile dans le navigateur, reste un fichier.
      if (format === "pdf") {
        ouvrirApercu(
          `/api/registre-phyto/export?${params}`,
          `Registre phytosanitaire ${from} → ${to}`,
        )
        setOpen(false)
        return
      }
      const res = await fetch(`/api/registre-phyto/export?${params}`)
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        await alertDialog("Erreur export : " + (err.error || res.statusText))
        return
      }
      const blob = await res.blob()
      // Un fichier sans ligne passait pour un registre vide : le dire avant de l'enregistrer.
      if (res.headers.get("x-registre-lignes") === "0") {
        const filtre = params.has("parcelleId") || params.has("especeId") || params.has("produit") || params.has("methode")
        const garder = await confirmDialog(
          filtre
            ? "Aucun traitement de la période ne correspond à ces filtres. Vérifiez la parcelle, l’espèce, le produit et la méthode choisis."
            : "Aucun traitement n’est enregistré sur cette période.",
          { title: "Registre sans traitement", confirmLabel: "Télécharger quand même", cancelLabel: filtre ? "Revoir les filtres" : "Annuler" },
        )
        if (!garder) return
      }
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      const disposition = res.headers.get("content-disposition")
      const filename = disposition?.match(/filename="?([^"]+)"?/i)?.[1]
      link.download = filename || `registre-phyto-${from}_${to}.${format}`
      link.style.display = "none"
      document.body.appendChild(link)
      link.click()
      link.remove()
      // Chrome peut annuler un téléchargement si l'URL blob est révoquée dans
      // la même tâche que le clic synthétique.
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
      setOpen(false)
    } catch {
      await alertDialog("Erreur export : le téléchargement n’a pas pu démarrer.")
    } finally {
      setDownloading(false)
    }
  }

  const Icon = format === "pdf" ? FileText : Download
  const label = format === "pdf" ? "PDF" : "CSV"

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-7 text-xs gap-1"
          title={`Configurer puis télécharger le registre ${label}`}
        >
          <Icon className="h-3 w-3" />
          {label}…
        </Button>
      </DialogTrigger>
      <DialogContent lecture className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Icon className="h-4 w-4" />
            Export registre phyto ({label})
          </DialogTitle>
          <DialogDescription>
            Choisissez la période et les filtres, puis lancez le téléchargement.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="export-phyto-du" className="text-xs">Du</Label>
              <Input id="export-phyto-du" type="date" required value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="export-phyto-au" className="text-xs">Au</Label>
              <Input id="export-phyto-au" type="date" required value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
          </div>
          <div>
            <Label htmlFor="export-phyto-parcelle" className="text-xs">Parcelle (toutes par défaut)</Label>
            <Select value={parcelleId} onValueChange={setParcelleId}>
              <SelectTrigger id="export-phyto-parcelle"><SelectValue placeholder="Toutes" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Toutes</SelectItem>
                {parcelles.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.nom}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {parcellesNonLues && (
              <p role="alert" className="mt-1 text-sm text-amber-800">
                Vos parcelles n’ont pas pu être lues. <button type="button" className="underline" onClick={lireParcelles}>Réessayer</button>
              </p>
            )}
          </div>
          <div>
            <Label htmlFor="export-phyto-methode-classification" className="text-xs">Méthode / Classification</Label>
            <Select value={methode} onValueChange={setMethode}>
              <SelectTrigger id="export-phyto-methode-classification"><SelectValue placeholder="Toutes" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Toutes</SelectItem>
                {PRODUIT_CLASSIFICATIONS.map((c) => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
                {METHODES_TRAITEMENT.map((m) => (
                  <SelectItem key={m.slug} value={m.slug}>{m.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="export-phyto-produit" className="text-xs">Produit (recherche libre)</Label>
            <Input id="export-phyto-produit"
              placeholder="Ex: bouillie bordelaise"
              value={produit}
              onChange={(e) => setProduit(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="export-phyto-espece" className="text-xs">Espèce</Label>
            <Input id="export-phyto-espece"
              placeholder="Ex: Pommier"
              value={especeId}
              onChange={(e) => setEspeceId(e.target.value)}
            />
          </div>
          <Button onClick={handleExport} disabled={downloading} className="w-full">
            {downloading ? "Téléchargement…" : `Télécharger le ${label}`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
