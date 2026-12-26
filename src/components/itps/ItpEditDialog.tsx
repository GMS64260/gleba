"use client"

/**
 * Dialog d'édition rapide d'un ITP depuis le calendrier Gantt
 * Permet de modifier les semaines et durées directement
 */

import * as React from "react"
import Link from "next/link"
import { useSession } from "next-auth/react"
import { Save } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { nomAffichableItp } from "@/lib/itp-label"
import { decalageDansLAnnee, decalerSemaine } from "@/lib/calendrier-climat"
import { ITP_TYPE_PLANCHE } from "@/lib/validations/itp"
import { barresGantt, type ItpGantt } from "./gantt-barres"
import { lireSaisieEntiere, saisieDepuisValeur, type SaisieEntiere } from "./saisie-semaine"
import type { ItpVue } from "./types"

interface ItpEditDialogProps {
  itp: ItpVue | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: (updated: ItpVue) => void
  /**
   * Décalage appliqué par l'écran appelant pour l'affichage (calage climatique
   * du lecteur + réglage fin). Le dialog édite les semaines DE LA SOURCE : sans
   * cette information, les barres du calendrier et les champs du dialog
   * affichaient deux semaines différentes pour le même itinéraire, sans un mot.
   */
  decalage?: number
}

export function ItpEditDialog({
  itp,
  open,
  onOpenChange,
  onSaved,
  decalage = 0,
}: ItpEditDialogProps) {
  const { toast } = useToast()
  const { data: session } = useSession()
  const [isSubmitting, setIsSubmitting] = React.useState(false)

  // Les champs gardent le texte saisi : une saisie hors plage reste à l'écran
  // avec son message, elle ne devient pas un effacement (D142).
  const [saisieSemis, setSaisieSemis] = React.useState("")
  const [saisiePlantation, setSaisiePlantation] = React.useState("")
  const [saisieRecolte, setSaisieRecolte] = React.useState("")
  const [saisieDuree, setSaisieDuree] = React.useState("")
  const [typePlanche, setTypePlanche] = React.useState<string | null>(null)

  // Sync form quand l'ITP change
  React.useEffect(() => {
    if (itp) {
      setSaisieSemis(saisieDepuisValeur(itp.semaineSemis))
      setSaisiePlantation(saisieDepuisValeur(itp.semainePlantation))
      setSaisieRecolte(saisieDepuisValeur(itp.semaineRecolte))
      setSaisieDuree(saisieDepuisValeur(itp.dureeRecolte))
      setTypePlanche(itp.typePlanche)
    }
  }, [itp])

  if (!itp) return null

  // Même règle que la fiche ITP (/maraichage/itps/[id]) : seul l'auteur d'un ITP
  // personnel — ou un admin — peut le modifier, et jamais une référence sourcée.
  // Ce dialog ne la connaissait pas : les 241 itinéraires officiels non sourcés
  // s'ouvraient en édition pour n'importe quel membre, avec un 403 au moment
  // d'enregistrer. On montre désormais la même consultation en lecture seule.
  const currentUserId = (session?.user as { id?: string } | undefined)?.id
  const canEdit =
    !itp.sourceRecordId &&
    (session?.user?.role === "ADMIN" ||
      (!!itp.userId && !!currentUserId && itp.userId === currentUserId))

  if (!canEdit) {
    const decalageLu = decalageDansLAnnee(itp, decalage)
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent lecture className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{nomAffichableItp(itp)}</DialogTitle>
            <DialogDescription>
              {itp.sourceRecordId
                ? "Référence documentée protégée : les fenêtres publiées ne sont pas modifiables directement depuis le calendrier."
                : "Itinéraire du catalogue Gleba : consultable, non modifiable. Créez un ITP personnel pour l'adapter à votre ferme."}
            </DialogDescription>
          </DialogHeader>
          {decalageLu !== 0 && (
            <p className="rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              Semaines de la source. Dans votre zone, le calendrier les décale de{" "}
              {decalageLu > 0 ? "+" : "−"}
              {Math.abs(decalageLu)} semaine{Math.abs(decalageLu) > 1 ? "s" : ""}.
            </p>
          )}
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-md border p-3">
              <p className="text-xs text-muted-foreground">Implantation</p>
              <p className="mt-1 font-medium">
                {itp.semaineImplantationDebut && itp.semaineImplantationFin
                  ? `S${itp.semaineImplantationDebut}–S${itp.semaineImplantationFin}`
                  : itp.semaineSemis || itp.semainePlantation
                    ? [
                        itp.semaineSemis ? `semis S${itp.semaineSemis}` : null,
                        itp.semainePlantation ? `plantation S${itp.semainePlantation}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : "Non renseignée"}
              </p>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-xs text-muted-foreground">Récolte</p>
              <p className="mt-1 font-medium">
                {itp.semaineRecolte && itp.semaineRecolteFin
                  ? `S${itp.semaineRecolte}–S${itp.semaineRecolteFin}`
                  : itp.semaineRecolte
                    ? `S${itp.semaineRecolte}`
                    : "Pluriannuelle ou non renseignée"}
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Fermer
            </Button>
            <Button asChild>
              <Link href={`/maraichage/itps/${encodeURIComponent(itp.id)}`}>
                {itp.sourceRecordId ? "Voir la source" : "Voir la fiche"}
              </Link>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }

  const luSemis = lireSaisieEntiere(saisieSemis, 1, 52)
  const luPlantation = lireSaisieEntiere(saisiePlantation, 1, 52)
  const luRecolte = lireSaisieEntiere(saisieRecolte, 1, 52)
  const luDuree = lireSaisieEntiere(saisieDuree, 0, 52)
  const saisieInvalide = [luSemis, luPlantation, luRecolte, luDuree].some((lu) => lu.erreur !== null)
  // Tant qu'une saisie est invalide, l'aperçu et le rappel gardent la valeur enregistrée.
  const semaineSemis = luSemis.erreur ? itp.semaineSemis : luSemis.valeur
  const semainePlantation = luPlantation.erreur ? itp.semainePlantation : luPlantation.valeur
  const semaineRecolte = luRecolte.erreur ? itp.semaineRecolte : luRecolte.valeur
  const dureeRecolte = luDuree.erreur ? itp.dureeRecolte : luDuree.valeur

  const handleSave = async () => {
    if (saisieInvalide) return
    setIsSubmitting(true)
    try {
      // Seuls les champs changés partent : un champ non touché garde la valeur
      // de la base, même si un autre écran l'a corrigée entre-temps.
      const body: Record<string, number | string | null> = {}
      if (semaineSemis !== itp.semaineSemis) body.semaineSemis = semaineSemis
      if (semainePlantation !== itp.semainePlantation) body.semainePlantation = semainePlantation
      if (semaineRecolte !== itp.semaineRecolte) body.semaineRecolte = semaineRecolte
      if (dureeRecolte !== itp.dureeRecolte) body.dureeRecolte = dureeRecolte
      if (typePlanche !== itp.typePlanche) body.typePlanche = typePlanche
      if (Object.keys(body).length === 0) {
        onOpenChange(false)
        return
      }

      const response = await fetch(`/api/itps/${encodeURIComponent(itp.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })

      if (!response.ok) {
        // Une erreur de proxy n'est pas du JSON : pas de « Unexpected token < ».
        const error = await response.json().catch(() => null)
        throw new Error(error?.error || "Erreur lors de la mise à jour")
      }

      const updated = await response.json()

      toast({
        title: "ITP mis à jour",
        description: `« ${nomAffichableItp(itp)} » modifié avec succès`,
      })

      // Valeurs du serveur : un champ non envoyé peut avoir été corrigé ailleurs.
      const enregistre = <T,>(cle: string, saisi: T): T => (cle in updated ? (updated[cle] as T) : saisi)
      onSaved({
        ...itp,
        semaineSemis: enregistre("semaineSemis", semaineSemis),
        semainePlantation: enregistre("semainePlantation", semainePlantation),
        semaineRecolte: enregistre("semaineRecolte", semaineRecolte),
        dureeRecolte: enregistre("dureeRecolte", dureeRecolte),
        typePlanche: enregistre("typePlanche", typePlanche),
        espece: updated.espece || itp.espece,
      })
      onOpenChange(false)
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur lors de la mise à jour",
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  // Rappel du calage, quand l'écran appelant décale l'affichage.
  const decalageLu = decalageDansLAnnee({ ...itp, semaineSemis, semainePlantation }, decalage)
  const rappelCalage =
    decalageLu !== 0 ? (
      <p className="rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
        Ces semaines sont celles de la source. Dans votre zone, le calendrier et la planification
        les décalent de {decalageLu > 0 ? "+" : "−"}
        {Math.abs(decalageLu)} semaine{Math.abs(decalageLu) > 1 ? "s" : ""}
        {[
          semaineSemis ? ` — semis S${decalerSemaine(semaineSemis, decalageLu)}` : null,
          semainePlantation ? `, plantation S${decalerSemaine(semainePlantation, decalageLu)}` : null,
          semaineRecolte ? `, récolte S${decalerSemaine(semaineRecolte, decalageLu)}` : null,
        ]
          .filter(Boolean)
          .join("")}
        .
      </p>
    ) : null

  const champEntier = (
    id: string,
    saisie: string,
    setSaisie: (valeur: string) => void,
    lu: SaisieEntiere,
    placeholder: string,
  ) => (
    <>
      <Input
        id={id}
        type="text"
        inputMode="numeric"
        placeholder={placeholder}
        value={saisie}
        onChange={(e) => setSaisie(e.target.value)}
        aria-invalid={lu.erreur ? true : undefined}
        aria-describedby={lu.erreur ? `${id}-erreur` : undefined}
        className={lu.erreur ? "h-9 border-destructive" : "h-9"}
      />
      {lu.erreur && (
        <p id={`${id}-erreur`} role="alert" className="text-xs text-destructive">
          {lu.erreur}
        </p>
      )}
    </>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {itp.espece?.couleur && (
              <div
                className="w-3 h-3 rounded-full flex-shrink-0"
                style={{ backgroundColor: itp.espece.couleur }}
              />
            )}
            {nomAffichableItp(itp)}
          </DialogTitle>
          <DialogDescription className="flex items-center gap-2">
            {itp.especeId && <span>{itp.espece?.nom ?? itp.espece?.id ?? itp.especeId}</span>}
            {itp.typePlanche && (
              <Badge variant="outline" className="text-xs">{itp.typePlanche}</Badge>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {rappelCalage}
          {/* Semaines */}
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="itp-semaine-semis" className="text-xs font-medium text-orange-600">Semaine semis</Label>
              {champEntier("itp-semaine-semis", saisieSemis, setSaisieSemis, luSemis, "1-52")}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="itp-semaine-plantation" className="text-xs font-medium text-green-600">Sem. plantation</Label>
              {champEntier("itp-semaine-plantation", saisiePlantation, setSaisiePlantation, luPlantation, "1-52")}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="itp-semaine-recolte" className="text-xs font-medium text-purple-600">Sem. récolte</Label>
              {champEntier("itp-semaine-recolte", saisieRecolte, setSaisieRecolte, luRecolte, "1-52")}
            </div>
          </div>

          {/* Durée recolte + Type planche */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="itp-duree-recolte" className="text-xs font-medium">Durée récolte (sem.)</Label>
              {champEntier("itp-duree-recolte", saisieDuree, setSaisieDuree, luDuree, "Ex: 4")}
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">Type de planche</Label>
              <Select
                value={typePlanche || "_none"}
                onValueChange={(v) => setTypePlanche(v === "_none" ? null : v)}
              >
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_none">Non spécifié</SelectItem>
                  {/* Liste du schéma de validation : « Sous abri », porté par
                      212 itinéraires, manquait et laissait le champ vide. */}
                  {ITP_TYPE_PLANCHE.map((type) => (
                    <SelectItem key={type} value={type}>
                      {type === "Chassis" ? "Châssis" : type}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Mini preview Gantt */}
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-muted-foreground">Aperçu</Label>
            <GanttPreview
              itp={{ ...itp, semaineSemis, semainePlantation, semaineRecolte, dureeRecolte }}
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Annuler
          </Button>
          <Button onClick={handleSave} disabled={isSubmitting || saisieInvalide}>
            <Save className="h-4 w-4 mr-2" />
            {isSubmitting ? "Enregistrement..." : "Enregistrer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Mini barre Gantt de preview dans le dialog.
 *
 * Même tracé que les lignes du calendrier (`barresGantt`) : l'aperçu avait sa
 * propre arithmétique, décalée d'une semaine vers la droite (S52 hors cadre) et
 * tronquée en fin d'année.
 */
function GanttPreview({ itp }: { itp: ItpGantt }) {
  const bars = barresGantt(itp)

  const months = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"]

  return (
    <div className="relative h-10 bg-muted/50 rounded border overflow-hidden">
      {/* Grilles mois */}
      <div className="absolute inset-0 flex">
        {months.map((m, i) => (
          <div key={i} className="flex-1 border-r border-slate-200 flex items-end justify-center pb-0.5">
            <span className="text-[9px] text-muted-foreground">{m}</span>
          </div>
        ))}
      </div>
      {/* Barres */}
      {bars.map((bar, i) => (
        <div
          key={i}
          className="absolute rounded-sm opacity-80"
          style={{
            left: `${Math.max(0, bar.start)}%`,
            width: `${Math.max(0, bar.width)}%`,
            top: '4px',
            height: '18px',
            backgroundColor: bar.color,
          }}
        />
      ))}
    </div>
  )
}
