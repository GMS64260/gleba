"use client"

import { useState, useEffect } from "react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { useToast } from "@/hooks/use-toast"
import { ParcelleFormMap } from "@/components/parcelles/ParcelleFormMap"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { COUCHES_ACTIVITE, createParcelleSchema } from "@/lib/validations/parcelle"
import { COUCHE_LABELS, TYPE_SOL_OPTIONS, type ParcelleWithRelations } from "@/components/parcelles/parcelle-constants"

// Sentinelle Radix : un SelectItem ne peut pas porter une valeur vide.
const TYPE_SOL_AUCUN = "__non_renseigne__"

interface ParcelleFormDialogProps {
  open: boolean
  parcelle: ParcelleWithRelations | null
  onClose: (saved?: boolean) => void
}

export function ParcelleFormDialog({ open, parcelle, onClose }: ParcelleFormDialogProps) {
  const { toast } = useToast()
  const [nom, setNom] = useState("")
  const [couches, setCouches] = useState<string[]>([])
  // QA cmswu0bql — le texte du dialogue annonçait le type de sol sans champ.
  const [typeSol, setTypeSol] = useState("")
  // Sol enregistré hors liste canonique, gardé en option jusqu'à la fermeture.
  const solEnregistre = parcelle?.typeSol || ""
  const solHerite =
    [typeSol, solEnregistre].find((v) => v && !TYPE_SOL_OPTIONS.some((opt) => opt.value === v)) ?? null
  const [geometry, setGeometry] = useState<string | null>(null)
  const [contourEnCours, setContourEnCours] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const isEdit = !!parcelle

  // Pre-remplir le formulaire en mode edition
  useEffect(() => {
    if (parcelle) {
      setNom(parcelle.nom)
      setCouches(parcelle.couches || [])
      setTypeSol(parcelle.typeSol || "")
      setGeometry(parcelle.geometry || null)
    } else {
      setNom("")
      setCouches([])
      setTypeSol("")
      setGeometry(null)
    }
  }, [parcelle, open])

  const toggleCouche = (couche: string) => {
    setCouches((prev) =>
      prev.includes(couche)
        ? prev.filter((c) => c !== couche)
        : [...prev, couche]
    )
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    // Sommets déplacés sans « Valider » : la fiche se fermait en perdant le nouveau contour sans un mot.
    if (contourEnCours) {
      toast({ variant: "destructive", title: "Contour non validé", description: "Terminez le contour sur la carte, ou touchez Annuler sous la carte, puis enregistrez." })
      return
    }

    const formData = { nom: nom.trim(), geometry: geometry || "", couches, typeSol: typeSol || null }
    const validation = createParcelleSchema.safeParse(formData)
    if (!validation.success) {
      const msg = validation.error.issues[0]?.message || "Données invalides"
      toast({ variant: "destructive", title: "Erreur de validation", description: msg })
      return
    }

    setSubmitting(true)
    try {
      // Audit #33 : si la géométrie n'a PAS changé (simple renommage), on
      // renvoie la surface existante pour empêcher le serveur de la recalculer
      // et d'écraser la valeur en place. Si la géométrie a changé, on l'omet →
      // le serveur recalcule normalement.
      const geometryInchangee = isEdit && (geometry || "") === (parcelle?.geometry || "")
      let body: Record<string, unknown> =
        geometryInchangee && parcelle?.surface != null
          ? { ...formData, surface: parcelle.surface }
          : formData
      if (isEdit && parcelle) {
        // En modification, seuls les champs changés dans CE dialogue partent : la
        // route garde une clé absente. Un onglet resté ouvert n'efface plus le type
        // de sol enregistré ailleurs (équipe debug, D233). Sans géométrie envoyée,
        // le serveur ne recalcule pas la surface.
        const triees = (liste: string[]) => [...liste].sort().join(",")
        body = {}
        if (formData.nom !== parcelle.nom) body.nom = formData.nom
        if (triees(couches) !== triees(parcelle.couches || [])) body.couches = couches
        if ((typeSol || null) !== (parcelle.typeSol || null)) body.typeSol = typeSol || null
        if (!geometryInchangee) body.geometry = geometry || ""
        if (Object.keys(body).length === 0) {
          onClose()
          return
        }
      }
      const url = isEdit ? `/api/parcelles/${parcelle!.id}` : "/api/parcelles"
      const method = isEdit ? "PUT" : "POST"

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || "Erreur serveur")
      }

      toast({
        title: isEdit ? "Parcelle modifiée" : "Parcelle créée",
        description: `« ${nom.trim()} » a été ${isEdit ? "modifiée" : "créée"}`,
      })
      onClose(true)
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: err instanceof Error ? err.message : "Erreur lors de la sauvegarde",
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? `Modifier "${parcelle!.nom}"` : "Nouvelle parcelle"}
          </DialogTitle>
          <DialogDescription>
            Renseignez le nom, l&apos;usage, le type de sol et la surface de la parcelle.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="nom">Nom de la parcelle</Label>
            <Input
              id="nom"
              value={nom}
              onChange={(e) => setNom(e.target.value)}
              placeholder="Ex: Parcelle Nord, Verger Est..."
              maxLength={100}
              required
            />
          </div>

          <div className="space-y-2">
            <Label>Couches d’activité</Label>
            <div className="flex flex-wrap gap-3">
              {COUCHES_ACTIVITE.map((couche) => (
                <label key={couche} className="flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={couches.includes(couche)}
                    onCheckedChange={() => toggleCouche(couche)}
                  />
                  <span className="text-sm">{COUCHE_LABELS[couche] || couche}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="typeSol">Type de sol</Label>
            <Select
              value={typeSol || TYPE_SOL_AUCUN}
              onValueChange={(v) => setTypeSol(v === TYPE_SOL_AUCUN ? "" : v)}
            >
              <SelectTrigger id="typeSol">
                <SelectValue placeholder="Non renseigné" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TYPE_SOL_AUCUN}>Non renseigné</SelectItem>
                {TYPE_SOL_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                ))}
                {/* Valeur héritée hors liste (ex. limono-argileux) : proposée
                    telle quelle pour ne pas l'écraser en mode édition, et
                    tant que la fenêtre est ouverte, même après un autre choix
                    (ticket QA cmv2rfzqs : on ne pouvait plus y revenir). */}
                {solHerite && <SelectItem value={solHerite}>{solHerite}</SelectItem>}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Contour de la parcelle</Label>
            <ParcelleFormMap
              geometry={geometry}
              onGeometryChange={setGeometry}
              onContourEnCours={setContourEnCours}
            />
            {!geometry && (
              <p className="text-xs text-muted-foreground">
                Dessinez le contour sur la carte pour pouvoir enregistrer la parcelle.
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onClose()} disabled={submitting}>
              Annuler
            </Button>
            <Button type="submit" disabled={submitting || !nom.trim() || !geometry}>
              {submitting ? "Enregistrement..." : isEdit ? "Modifier" : "Créer"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
