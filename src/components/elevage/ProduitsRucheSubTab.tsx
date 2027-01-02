"use client"

import { LienSuiviLot } from "@/components/blocage/LienSuiviLot"
import { SelectNatif } from "@/components/ui/select-natif"
import { BesoinsBoutique } from "@/components/elevage/BesoinsBoutique"
import * as React from "react"
import { useDerniereDemande } from "@/hooks/use-derniere-demande"
import { ArrowDownToLine, Package, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { useToast } from "@/hooks/use-toast"
import { envoiIncertain, garderSousPortee, STATUTS_SANS_VERDICT } from "@/lib/creation-cliente"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { refusDansDialogue, useVersionFiche } from "@/hooks/use-version-fiche"
import { CODE_FICHE_CHANGEE, avecEtatVu, vueVersion } from "@/lib/api/etat-vu"
import {
  PRODUITS_RUCHE,
  PRODUITS_RUCHE_LABELS,
  type ProduitRuche,
  recoltesADetruire,
  uniteProduitRucheParDefaut,
} from "@/lib/elevage/produits-ruche"
import { formatNombre, todayLocalISO } from "@/lib/format-utils"
import { rangeeAilleurs } from "@/lib/rangement-annee"
import { confirmDialog } from "@/lib/global-dialog"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { jourCivilStocke, jourAffiche } from "@/lib/jour-civil"

interface ProductionRuche {
  /** Version de fiche, renvoyée à la modification. */
  version?: number
  id: number
  date: string
  produit: ProduitRuche
  quantite: number
  quantiteDisponible: number
  /** Reste présent mais retenu par un blocage : ne sort que pour une destruction qui désigne la récolte. */
  quantiteBloquee?: number
  /** Le blocage en clair (date et motif), ou rien. */
  blocage?: string | null
  unite: "kg" | "g"
  numeroLot: string | null
  notes: string | null
  lot: {
    id: number
    nom: string | null
    especeAnimale: { nom: string }
  } | null
  animal: {
    id: number
    nom: string | null
    identifiant: string | null
    especeAnimale: { nom: string }
  } | null
}

interface StatProduitRuche {
  produit: ProduitRuche
  unite: "kg" | "g"
  quantite: number
  nbRecoltes: number
}

interface LotApicole {
  id: number
  nom: string | null
  especeAnimale: { nom: string }
}

// QA cmsbtlka1 — ruche gérée en animal individuel (hors lot), cible de récolte.
interface RucheApicole {
  id: number
  nom: string | null
  identifiant: string | null
  especeAnimale: { nom: string }
}

const libelleRuche = (ruche: RucheApicole) =>
  ruche.nom || ruche.identifiant || `Ruche #${ruche.id}`

interface StockRuche {
  produit: ProduitRuche
  unite: "kg" | "g"
  quantiteProduite: number
  sorti: number
  disponible: number
  /** Reste des récoltes bloquées, hors du disponible. */
  bloque?: number
}

interface MouvementStockRuche {
  operationId: string
  date: string
  type: "vente" | "autoconsommation" | "don" | "destruction" | "transformation" | "retour_commercial"
  documentCommercial?: boolean
  produit: ProduitRuche
  quantite: number
  unite: "kg" | "g"
  notes: string | null
}

const formInitial = () => ({
  date: todayLocalISO(),
  produit: "miel" as ProduitRuche,
  quantite: "",
  unite: "kg" as "kg" | "g",
  // Cible encodée « lot:<id> » ou « animal:<id> » (ruche individuelle).
  cible: "aucun",
  numeroLot: "",
  notes: "",
})

const sortieInitiale = () => ({
  date: todayLocalISO(),
  produit: "miel" as ProduitRuche,
  quantite: "",
  unite: "kg" as "kg" | "g",
  type: "autoconsommation" as MouvementStockRuche["type"],
  /** Récolte précise à détruire ; vide : la plus ancienne d’abord. */
  recolte: "",
  notes: "",
})

const LIBELLES_SORTIE: Record<MouvementStockRuche["type"], string> = {
  vente: "Livraison commerciale",
  retour_commercial: "Retour en stock",
  autoconsommation: "Autoconsommation",
  don: "Don",
  destruction: "Perte / destruction",
  transformation: "Départ en transformation",
}

const formatQuantite = (quantite: number) =>
  quantite.toLocaleString("fr-FR", { maximumFractionDigits: 3 })

export function ProduitsRucheSubTab({ year }: { year?: number } = {}) {
  const peutEcrire = usePeutEcrire()
  const effectiveYear = year ?? new Date().getFullYear()
  const { toast } = useToast()
  const [isLoading, setIsLoading] = React.useState(true)
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [isDialogOpen, setIsDialogOpen] = React.useState(false)
  const [isSortieDialogOpen, setIsSortieDialogOpen] = React.useState(false)
  const [editingId, setEditingId] = React.useState<number | null>(null)
  const versionLigne = useVersionFiche()
  const [productions, setProductions] = React.useState<ProductionRuche[]>([])
  const [stats, setStats] = React.useState<StatProduitRuche[]>([])
  const [aVenir, setAVenir] = React.useState<StatProduitRuche[]>([])
  // Lecture ratée : ce n'est pas « aucune récolte », qui invite à ressaisir.
  const [nonLu, setNonLu] = React.useState(false)
  const [stocks, setStocks] = React.useState<StockRuche[]>([])
  const [mouvements, setMouvements] = React.useState<MouvementStockRuche[]>([])
  const [lots, setLots] = React.useState<LotApicole[]>([])
  const [ruches, setRuches] = React.useState<RucheApicole[]>([])
  // La liste ne montre que les 200 récoltes les plus récentes de l'année :
  // l'API donne le nombre réel pour le dire, et « Tout afficher » lève la borne.
  const [nbRecoltesAnnee, setNbRecoltesAnnee] = React.useState<number | null>(null)
  const [toutAfficher, setToutAfficher] = React.useState(false)
  const [formData, setFormData] = React.useState(formInitial)
  const [sortieData, setSortieData] = React.useState(sortieInitiale)

  const derniereDemande = useDerniereDemande()
  const fetchData = React.useCallback(async () => {
    const actuelle = derniereDemande()
    setIsLoading(true)
    try {
      const response = await fetch(`/api/elevage/production-ruche?annee=${effectiveYear}${toutAfficher ? "&limit=tout" : ""}`)
      const result = await response.json().catch(() => ({}))
      if (!actuelle()) return
      if (!response.ok) throw new Error(result?.error || "Impossible de charger les récoltes")
      // Sous cette portée, la clé d'une sortie envoyée est gardée jusqu'à sa réponse, rechargement compris.
      if (result.porteeSortie) garderSousPortee("/api/elevage/stock-ruche", result.porteeSortie)
      setProductions(result.data ?? [])
      setStats(result.stats ?? [])
      setAVenir(result.aVenir ?? [])
      setNonLu(false)
      setStocks(result.stocks ?? [])
      setMouvements(result.mouvements ?? [])
      setLots(result.lots ?? [])
      setRuches(result.ruches ?? [])
      setNbRecoltesAnnee(typeof result.meta?.total === "number" ? result.meta.total : null)
    } catch (cause) {
      if (!actuelle()) return
      setNonLu(true)
      toast({
        variant: "destructive",
        title: "Produits de la ruche",
        description: cause instanceof Error ? cause.message : "Impossible de charger les récoltes",
      })
    } finally {
      if (actuelle()) setIsLoading(false)
    }
  }, [effectiveYear, toutAfficher, toast, derniereDemande])

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  const resetForm = () => {
    setEditingId(null)
    setFormData(formInitial())
  }

  const openEdit = (production: ProductionRuche) => {
    setEditingId(production.id)
    versionLigne.retenir(production)
    setFormData({
      date: jourCivilStocke(production.date) ?? "",
      produit: production.produit,
      quantite: String(production.quantite),
      unite: production.unite,
      cible: production.lot
        ? `lot:${production.lot.id}`
        : production.animal
          ? `animal:${production.animal.id}`
          : "aucun",
      numeroLot: production.numeroLot ?? "",
      notes: production.notes ?? "",
    })
    setIsDialogOpen(true)
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    const quantite = Number.parseFloat(formData.quantite)
    if (!Number.isFinite(quantite) || quantite <= 0) {
      toast({ variant: "destructive", title: "Quantité invalide" })
      return
    }

    setIsSubmitting(true)
    try {
      const response = await fetch("/api/elevage/production-ruche", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify((editingId ? versionLigne.joindre : (corps: object) => corps)({
          ...(editingId ? { id: editingId } : {}),
          date: formData.date,
          produit: formData.produit,
          quantite,
          unite: formData.unite,
          lotId: formData.cible.startsWith("lot:") ? Number(formData.cible.slice(4)) : null,
          animalId: formData.cible.startsWith("animal:") ? Number(formData.cible.slice(7)) : null,
          numeroLot: formData.numeroLot || null,
          notes: formData.notes || null,
        })),
      })
      // Récolte modifiée ailleurs : la saisie reste ouverte, un second envoi l'impose.
      const refusVersion = editingId ? await refusDansDialogue(response, versionLigne) : null
      if (refusVersion) throw new Error(refusVersion)
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result?.error || "Impossible d’enregistrer la récolte")

      toast({
        title: editingId ? "Récolte mise à jour" : "Récolte enregistrée",
        description: rangeeAilleurs(formData.date, effectiveYear) ?? undefined,
      })
      setIsDialogOpen(false)
      resetForm()
      await fetchData()
    } catch (cause) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: cause instanceof Error ? cause.message : "Impossible d’enregistrer la récolte",
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDelete = async (production: ProductionRuche) => {
    if (!(await confirmDialog(`Supprimer cette récolte de ${formatNombre(production.quantite, 3)} ${production.unite} (${PRODUITS_RUCHE_LABELS[production.produit]}) ?`))) return
    try {
      const response = await fetch(avecEtatVu(`/api/elevage/production-ruche?id=${production.id}`, vueVersion(production)), { method: "DELETE" })
      const result = await response.json().catch(() => ({}))
      if (result?.code === CODE_FICHE_CHANGEE) {
        // Corrigée sur un autre poste : rien n'est supprimé, la décision se reprend sur la liste relue.
        toast({ variant: "destructive", title: "Récolte modifiée ailleurs", description: result.error })
        await fetchData()
        return
      }
      if (!response.ok) throw new Error(result?.error || "Impossible de supprimer la récolte")
      toast({ title: "Récolte supprimée" })
      await fetchData()
    } catch (cause) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: cause instanceof Error ? cause.message : "Impossible de supprimer la récolte",
      })
    }
  }

  const handleSortie = async (event: React.FormEvent) => {
    event.preventDefault()
    const quantite = Number.parseFloat(sortieData.quantite)
    if (!Number.isFinite(quantite) || quantite <= 0) {
      toast({ variant: "destructive", title: "Quantité invalide" })
      return
    }
    setIsSubmitting(true)
    try {
      const response = await fetch("/api/elevage/stock-ruche", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...sortieData, recolte: undefined, productionId: sortieData.type === "destruction" && sortieData.recolte ? Number(sortieData.recolte) : null, quantite, notes: sortieData.notes || null }),
      })
      // Une passerelle qui répond à la place du serveur ne dit pas si la sortie est enregistrée.
      if (STATUTS_SANS_VERDICT.includes(response.status)) throw new TypeError("Réponse de passerelle")
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result?.error || "Impossible d’enregistrer la sortie")
      toast({ title: "Sortie de stock enregistrée" })
      setIsSortieDialogOpen(false)
      setSortieData(sortieInitiale())
      await fetchData()
    } catch (cause) {
      // Réponse non reçue : la sortie est peut-être enregistrée. Annoncée en échec puis ressaisie après
      // rechargement, la même perte comptait deux fois (fiche du 2026-12-31). Les sorties se relisent.
      const sansReponse = envoiIncertain(cause)
      toast({
        variant: "destructive",
        title: sansReponse ? "Réponse non reçue" : "Stock de la ruche",
        description: sansReponse
          ? "La sortie est peut-être enregistrée : les sorties se relisent, vérifiez-les avant de recommencer. Un nouvel essai avec les mêmes valeurs ne sera pas compté deux fois sans vous le demander, même après avoir rechargé la page."
          : cause instanceof Error ? cause.message : "Impossible d’enregistrer la sortie",
        ...(sansReponse ? { duration: 30_000 } : {}),
      })
      if (sansReponse) void fetchData()
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDeleteSortie = async (operationId: string) => {
    if (!(await confirmDialog("Supprimer cette sortie et restaurer le stock ?"))) return
    try {
      const response = await fetch(
        `/api/elevage/stock-ruche?operationId=${encodeURIComponent(operationId)}`,
        { method: "DELETE" },
      )
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result?.error || "Impossible de supprimer la sortie")
      toast({ title: "Sortie supprimée, stock restauré" })
      await fetchData()
    } catch (cause) {
      toast({
        variant: "destructive",
        title: "Stock de la ruche",
        description: cause instanceof Error ? cause.message : "Impossible de supprimer la sortie",
      })
    }
  }

  const actions = (production: ProductionRuche) => (
    <div className="flex items-center justify-end gap-1">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`Modifier la récolte de ${PRODUITS_RUCHE_LABELS[production.produit]}`}
        onClick={() => openEdit(production)}
      >
        <Pencil className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`Supprimer la récolte de ${PRODUITS_RUCHE_LABELS[production.produit]}`}
        disabled={!peutEcrire}
        onClick={() => handleDelete(production)}
      >
        <Trash2 className="h-4 w-4 text-red-600" />
      </Button>
    </div>
  )

  return (
    <div className="space-y-4">
      <Card className="border-amber-200 bg-amber-50/60">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Package className="h-5 w-5 text-amber-700" />
            Produits de la ruche
          </CardTitle>
          <CardDescription>
            Enregistrez les récoltes de miel, cire, propolis, pollen et gelée royale.
            Une vente saisie dans l’onglet Ventes déstocke automatiquement les récoltes les plus
            anciennes et crée la recette comptable dans la même opération.
          </CardDescription>
        </CardHeader>
      </Card>

      <BesoinsBoutique type="ruche" recharge={isLoading} />

      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((item) => <Skeleton key={item} className="h-24" />)}
        </div>
      ) : stocks.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {stocks.map((stock) => (
            <Card key={`${stock.produit}-${stock.unite}`}>
              <CardHeader className="pb-2">
                <CardDescription>
                  Stock disponible · {PRODUITS_RUCHE_LABELS[stock.produit]}
                </CardDescription>
                <CardTitle className="text-2xl">
                  {formatQuantite(stock.disponible)} {stock.unite}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {formatQuantite(stock.quantiteProduite)} récolté · {formatQuantite(stock.sorti)} sorti
                {(stock.bloque ?? 0) > 0 && (
                  <p className="mt-1 font-medium text-red-700">
                    Bloqué : {formatQuantite(stock.bloque!)} {stock.unite}, en rayon mais hors du disponible. Depuis son blocage, ne sort que pour une destruction qui désigne la récolte.
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}

      {!isLoading && nonLu && (
        <div role="alert" className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p>
            Les récoltes de la ruche n’ont pas pu être lues.{" "}
            {productions.length > 0 ? "La liste affichée date de la dernière lecture." : "Celles déjà enregistrées ne sont pas perdues : ne les ressaisissez pas."}
          </p>
          <Button type="button" variant="outline" className="min-h-11 sm:min-h-9" onClick={fetchData}>Réessayer</Button>
        </div>
      )}

      {!isLoading && stats.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">Récolté en {effectiveYear} :</span>
          {stats.map((stat) => (
            <Badge key={`${stat.produit}-${stat.unite}`} variant="secondary">
              {PRODUITS_RUCHE_LABELS[stat.produit]} · {formatQuantite(stat.quantite)} {stat.unite}
            </Badge>
          ))}
        </div>
      )}

      {!isLoading && aVenir.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Saisi pour une date à venir, pas encore compté :{" "}
          {aVenir.map((stat) => `${PRODUITS_RUCHE_LABELS[stat.produit]} ${formatQuantite(stat.quantite)} ${stat.unite}`).join(", ")}.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={fetchData} disabled={isLoading}>
          <RefreshCw className="h-4 w-4" />
          <span className="sr-only">Actualiser</span>
        </Button>
        <Dialog
          open={isSortieDialogOpen}
          onOpenChange={(open) => {
            setIsSortieDialogOpen(open)
            if (!open) setSortieData(sortieInitiale())
          }}
        >
          <DialogTrigger asChild>
            <Button type="button" variant="outline" size="sm">
              <ArrowDownToLine className="mr-1 h-4 w-4" />
              Nouvelle sortie
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Sortie du stock de la ruche</DialogTitle>
              <DialogDescription>
                Pour une vente, utilisez l’onglet Ventes. Ici, enregistrez seulement
                l’autoconsommation, les dons et les pertes.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSortie} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="sortie-ruche-date">Date *</Label>
                  <Input
                    id="sortie-ruche-date"
                    type="date"
                    max={todayLocalISO()}
                    required
                    value={sortieData.date}
                    onChange={(event) => setSortieData((current) => ({
                      ...current,
                      date: event.target.value,
                    }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Motif *</Label>
                  <Select
                    value={sortieData.type}
                    onValueChange={(type: MouvementStockRuche["type"]) =>
                      setSortieData((current) => ({ ...current, type }))
                    }
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Object.entries(LIBELLES_SORTIE).filter(([type]) => !['vente', 'retour_commercial', 'transformation'].includes(type)).map(([type, libelle]) => (
                        <SelectItem key={type} value={type}>{libelle}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Produit *</Label>
                  <Select
                    value={sortieData.produit}
                    onValueChange={(produit: ProduitRuche) => setSortieData((current) => ({
                      ...current,
                      produit,
                      recolte: "",
                      unite: uniteProduitRucheParDefaut(produit),
                    }))}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PRODUITS_RUCHE.map((produit) => (
                        <SelectItem key={produit} value={produit}>
                          {PRODUITS_RUCHE_LABELS[produit]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
                  <div className="space-y-2">
                    <Label htmlFor="sortie-ruche-quantite">Quantité *</Label>
                    <ChampNombre
                      id="sortie-ruche-quantite"
                      min="0"
                      step="0.001"
                      required
                      value={sortieData.quantite}
                      onChange={(event) => setSortieData((current) => ({
                        ...current,
                        quantite: event.target.value,
                      }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Unité *</Label>
                    <Select
                      value={sortieData.unite}
                      onValueChange={(unite: "kg" | "g") =>
                        setSortieData((current) => ({ ...current, unite }))
                      }
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="kg">kg</SelectItem>
                        <SelectItem value="g">g</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
              {sortieData.type === "destruction" && (
                <div className="space-y-2">
                  <Label htmlFor="sortie-ruche-recolte">Récolte détruite</Label>
                  <SelectNatif id="sortie-ruche-recolte" value={sortieData.recolte} onChange={(event) => setSortieData((current) => ({ ...current, recolte: event.target.value }))}>
                    <option value="">La plus ancienne d’abord</option>
                    {recoltesADetruire(productions, sortieData.produit).map(({ recolte: p, reste, bloquee }) => (
                      <option key={p.id} value={p.id}>{jourAffiche(p.date)}{p.numeroLot ? `, lot ${p.numeroLot}` : ""} : {formatQuantite(reste)} {p.unite}{bloquee ? ", bloquée" : ""}</option>
                    ))}
                  </SelectNatif>
                  <p className="text-xs text-muted-foreground">Une récolte bloquée ne se détruit qu’en la choisissant ici.</p>
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="sortie-ruche-notes">Notes</Label>
                <Input
                  id="sortie-ruche-notes"
                  maxLength={5000}
                  value={sortieData.notes}
                  onChange={(event) => setSortieData((current) => ({
                    ...current,
                    notes: event.target.value,
                  }))}
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => { setIsSortieDialogOpen(false); setSortieData(sortieInitiale()) }}>
                  Annuler
                </Button>
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? "Enregistrement…" : "Enregistrer la sortie"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
        <Dialog
          open={isDialogOpen}
          onOpenChange={(open) => {
            setIsDialogOpen(open)
            if (!open) resetForm()
          }}
        >
          <DialogTrigger asChild>
            <Button type="button" size="sm" onClick={resetForm}>
              <Plus className="mr-1 h-4 w-4" />
              Nouvelle récolte
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editingId ? "Modifier la récolte" : "Enregistrer une récolte"}</DialogTitle>
              <DialogDescription>
                La ruche et le numéro de lot sont facultatifs, mais utiles pour la traçabilité.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="ruche-date">Date *</Label>
                  <Input
                    id="ruche-date"
                    type="date"
                    required
                    value={formData.date}
                    onChange={(event) => setFormData((current) => ({ ...current, date: event.target.value }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Produit *</Label>
                  <Select
                    value={formData.produit}
                    onValueChange={(value: ProduitRuche) => setFormData((current) => ({
                      ...current,
                      produit: value,
                      unite: uniteProduitRucheParDefaut(value),
                    }))}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PRODUITS_RUCHE.map((produit) => (
                        <SelectItem key={produit} value={produit}>
                          {PRODUITS_RUCHE_LABELS[produit]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-4">
                <div className="space-y-2">
                  <Label htmlFor="ruche-quantite">Quantité *</Label>
                  <ChampNombre
                    id="ruche-quantite"
                    min="0"
                    step="0.001"
                    required
                    value={formData.quantite}
                    onChange={(event) => setFormData((current) => ({ ...current, quantite: event.target.value }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Unité *</Label>
                  <Select
                    value={formData.unite}
                    onValueChange={(value: "kg" | "g") => setFormData((current) => ({ ...current, unite: value }))}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="kg">kg</SelectItem>
                      <SelectItem value="g">g</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Ruche ou lot apicole</Label>
                <Select
                  value={formData.cible}
                  onValueChange={(value) => setFormData((current) => ({ ...current, cible: value }))}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="aucun">Aucun rattachement</SelectItem>
                    {ruches.map((ruche) => (
                      <SelectItem key={`animal:${ruche.id}`} value={`animal:${ruche.id}`}>
                        {libelleRuche(ruche)} · {ruche.especeAnimale.nom}
                      </SelectItem>
                    ))}
                    {lots.map((lot) => (
                      <SelectItem key={`lot:${lot.id}`} value={`lot:${lot.id}`}>
                        {lot.nom || `Lot #${lot.id}`} · {lot.especeAnimale.nom}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {lots.length === 0 && ruches.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    Aucune ruche ni lot apicole actif : la récolte peut tout de même être enregistrée.
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="ruche-numero-lot">Numéro de lot</Label>
                <Input
                  id="ruche-numero-lot"
                  maxLength={100}
                  value={formData.numeroLot}
                  onChange={(event) => setFormData((current) => ({ ...current, numeroLot: event.target.value }))}
                  placeholder="Ex. MIEL-2026-04"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="ruche-notes">Notes</Label>
                <textarea
                  id="ruche-notes"
                  maxLength={5000}
                  rows={3}
                  className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  value={formData.notes}
                  onChange={(event) => setFormData((current) => ({ ...current, notes: event.target.value }))}
                  placeholder="Origine florale, humidité, observations…"
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => { setIsDialogOpen(false); resetForm() }}>
                  Annuler
                </Button>
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? "Enregistrement…" : editingId ? "Mettre à jour" : "Enregistrer"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((item) => <Skeleton key={item} className="h-16" />)}
        </div>
      ) : productions.length === 0 && nonLu ? null : productions.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center">
            <Package className="mx-auto mb-3 h-10 w-10 text-amber-600" />
            <p className="font-medium">Aucune récolte enregistrée en {effectiveYear}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Ajoutez la première récolte pour commencer le suivi des produits de la ruche.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid gap-3 md:hidden">
            {productions.map((production) => (
              <Card key={production.id}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <Badge variant="outline">{PRODUITS_RUCHE_LABELS[production.produit]}</Badge>
                      <p className="mt-2 text-lg font-semibold">
                        {formatQuantite(production.quantite)} {production.unite}
                      </p>
                      {(production.quantiteBloquee ?? 0) > 0 ? (
                        <p className="text-xs font-medium text-red-700" title={production.blocage ?? undefined}>
                          Bloqué : {formatQuantite(production.quantiteBloquee!)} {production.unite} · 0 disponible
                        </p>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          {formatQuantite(production.quantiteDisponible)} {production.unite} disponible
                        </p>
                      )}
                    </div>
                    {actions(production)}
                  </div>
                  <div className="space-y-1 text-sm text-muted-foreground">
                    <p>{jourAffiche(production.date)}</p>
                    <p>{production.lot?.nom || production.lot?.especeAnimale.nom || (production.animal && libelleRuche(production.animal)) || "Sans ruche rattachée"}</p>
                    {production.numeroLot && <p>Lot : {production.numeroLot}</p>}
                    <LienSuiviLot type="ruche" id={production.id} nom={production.numeroLot || `du ${jourAffiche(production.date)}`} />
                    {production.notes && <p className="whitespace-pre-wrap text-foreground">{production.notes}</p>}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card className="hidden md:block">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Produit</TableHead>
                    <TableHead>Ruche / lot</TableHead>
                    <TableHead>N° de lot</TableHead>
                    <TableHead className="text-right">Quantité</TableHead>
                    <TableHead className="w-24"><span className="sr-only">Actions</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {productions.map((production) => (
                    <TableRow key={production.id}>
                      <TableCell>{jourAffiche(production.date)}</TableCell>
                      <TableCell>
                        <Badge variant="outline">{PRODUITS_RUCHE_LABELS[production.produit]}</Badge>
                      </TableCell>
                      <TableCell>{production.lot?.nom || production.lot?.especeAnimale.nom || (production.animal && libelleRuche(production.animal)) || "—"}</TableCell>
                      <TableCell>{production.numeroLot || "—"} <LienSuiviLot type="ruche" id={production.id} nom={production.numeroLot || `du ${jourAffiche(production.date)}`} /></TableCell>
                      <TableCell className="text-right font-medium">
                        <span>{formatQuantite(production.quantite)} {production.unite}</span>
                        {(production.quantiteBloquee ?? 0) > 0 ? (
                          <span className="block text-xs font-medium text-red-700" title={production.blocage ?? undefined}>
                            Bloqué : {formatQuantite(production.quantiteBloquee!)} · 0 disponible
                          </span>
                        ) : (
                          <span className="block text-xs font-normal text-muted-foreground">
                            {formatQuantite(production.quantiteDisponible)} disponible
                          </span>
                        )}
                      </TableCell>
                      <TableCell>{actions(production)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          {nbRecoltesAnnee != null && nbRecoltesAnnee > productions.length && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
              <span>
                {productions.length} récoltes affichées sur {nbRecoltesAnnee} en {effectiveYear} (les plus récentes).
              </span>
              <Button variant="outline" size="sm" onClick={() => setToutAfficher(true)}>
                Tout afficher
              </Button>
            </div>
          )}
        </>
      )}

      {!isLoading && mouvements.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Sorties manuelles récentes</CardTitle>
            <CardDescription>
              Les ventes sont consultables dans l’onglet Ventes.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {mouvements.map((mouvement) => (
              <div
                key={mouvement.operationId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
              >
                <div>
                  <p className="font-medium">
                    {LIBELLES_SORTIE[mouvement.type]} · {PRODUITS_RUCHE_LABELS[mouvement.produit]}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {jourAffiche(mouvement.date)} ·{" "}
                    {formatQuantite(mouvement.quantite)} {mouvement.unite}
                    {mouvement.notes ? ` · ${mouvement.notes}` : ""}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Supprimer la sortie et restaurer le stock"
                  disabled={!peutEcrire || mouvement.documentCommercial} onClick={() => handleDeleteSortie(mouvement.operationId)}
                >
                  <Trash2 className="h-4 w-4 text-red-600" />
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
