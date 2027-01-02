"use client"

import { useDevise } from "@/hooks/use-devise"

/**
 * Onglet Consommations - Sorties de stock hors vente : pertes, dons,
 * consommation personnelle. Une sortie prend les lots de récolte de l'espèce,
 * du plus ancien au plus récent ; l'annuler les rend au stock. Une vente se
 * saisit depuis Récoltes > Stock (recette et facture).
 */

import * as React from "react"
import { format } from "date-fns"
import { fr } from "date-fns/locale"
import { Plus, Trash2, TrendingDown } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import { SelectNatif } from "@/components/ui/select-natif"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { useToast } from "@/hooks/use-toast"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { confirmDialog } from "@/lib/global-dialog"
import { garderSousPortee } from "@/lib/creation-cliente"
import { CODE_STOCK_MIS_DE_COTE } from "@/lib/elevage/lait-indisponible"
import { CODE_DAR_A_CONFIRMER } from "@/lib/recolte/sortie-sous-dar"
import { CODE_RECOLTE_PERIMEE } from "@/lib/recolte/peremption"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { libelleUniteQuantite, type UniteQuantite } from "@/lib/recolte/projection"
import { formatQuantite, saisieQuantite } from "@/lib/recolte/quantites"
import { ErreurChargementPlanification } from "@/components/maraichage/SelecteurAnneePlanification"
import { uniteSortieAffichee } from "@/lib/stocks/unite-sortie"
import { symboleDevise, formatMontantDevise } from "@/lib/format-utils"
import { jourCivilStocke, jourLocalISO } from "@/lib/jour-civil"
import { ChampNombre } from "@/components/ui/champ-decimal"

/** Une vente ne se saisit pas ici (recette, facture) : voir Récoltes > Stock. */
const DESTINATION_VENTE = "Vente"

interface Consommation {
  id: number
  date: string
  especeId: string
  quantite: number
  /** Unité du stock de l'espèce, servie par la route (QA cmvgef6ou). */
  unite?: UniteQuantite
  prix: number | null
  destinationId: string | null
  notes: string | null
  _count?: { lots: number }
  espece: {
    id: string
    nom?: string | null
    couleur: string | null
  }
  destination: {
    id: string
    description: string | null
  } | null
}

interface StockNetData {
  stockNet: number
  /** Unité du stock (kg, tige, pièce, botte) : celle de l'espèce pour la ferme. */
  unite?: UniteQuantite
  detail: {
    /** Chiffre du dernier comptage (affichage). */
    inventaire: number
    /** Nombre de lots en stock : le stock est la somme de leurs restes. */
    lots: number
  }
}

/** `onStockModifie` : une sortie enregistrée ou annulée change le stock des lots, que la page affiche ailleurs. */
export function ConsommationsTab({ onStockModifie }: { onStockModifie?: () => void } = {}) {
  const peutEcrire = usePeutEcrire()
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  const { toast } = useToast()
  const [consommations, setConsommations] = React.useState<Consommation[]>([])
  const [stocksNet, setStocksNet] = React.useState<Record<string, StockNetData>>({})
  // `uniteRendement` : unité effective pour la ferme (surcharge comprise),
  // servie par /api/especes.
  const [especes, setEspeces] = React.useState<
    { id: string; nom?: string | null; prixKg: number | null; uniteRendement?: string | null }[]
  >([])
  const [destinations, setDestinations] = React.useState<{ id: string; description: string | null }[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  // Lecture en échec : elle s'affichait « Aucune sortie de stock enregistrée ».
  const [echec, setEchec] = React.useState(false)
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [isSubmitting, setIsSubmitting] = React.useState(false)

  // Formulaire
  const formulaireVide = () => ({
    especeId: '',
    quantite: '',
    prix: '',
    destinationId: '',
    notes: '',
    date: jourLocalISO(new Date()),
  })
  const [formData, setFormData] = React.useState(formulaireVide)
  // Listes du formulaire : sans elles, l'historique reste lisible.
  const [nonLues, setNonLues] = React.useState<string[]>([])

  // QA cmvgef6ou — l'unité de la sortie est celle du stock de l'espèce,
  // servie par la route (`calculerStocksNet`) : 19 tiges de dahlia étaient
  // proposées « 19.0 kg » avec un champ « Quantité (kg) ». Sans stock (espèce
  // jamais récoltée), l'unité effective de l'espèce (revue du 2026-10-20).
  const uniteEspece = (especeId: string): UniteQuantite =>
    uniteSortieAffichee(stocksNet[especeId], especes.find((e) => e.id === especeId))
  const nomEspece = (especeId: string) => especes.find((e) => e.id === especeId)?.nom ?? especeId
  const uniteSaisie = formData.especeId ? uniteEspece(formData.especeId) : "kg"

  // Charger données
  // `silencieux` : relecture derrière une saisie ouverte, sans remplacer l'écran par son squelette.
  const fetchData = React.useCallback(async (silencieux: boolean | unknown = false) => {
    if (silencieux !== true) setIsLoading(true)
    try {
      const [consosRes, especesRes, destsRes] = await Promise.all([
        fetch('/api/consommations'),
        fetch('/api/especes?pageSize=500'),
        fetch('/api/destinations'),
      ])

      setEchec(!consosRes.ok)
      setNonLues([...(especesRes.ok ? [] : ["espèces"]), ...(destsRes.ok ? [] : ["destinations"])])
      if (consosRes.ok) {
        const data = await consosRes.json()
        setConsommations(data.consommations || [])
        setStocksNet(data.stocksNet || {})
        // La clé d'une sortie envoyée survit à un rechargement, sous cette portée opaque.
        garderSousPortee('/api/consommations', data.porteeSortie)
      }

      if (especesRes.ok) {
        const data = await especesRes.json()
        setEspeces(data.data || data.especes || [])
      }

      if (destsRes.ok) {
        const data = await destsRes.json()
        setDestinations(data.data || data.destinations || [])
      }
    } catch (error) {
      console.error('Erreur chargement:', error)
      setEchec(true)
    } finally {
      setIsLoading(false)
    }
  }, [])

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  // Créer consommation
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return

    if (!formData.especeId || !formData.quantite) {
      toast({
        variant: "destructive",
        title: "Champs manquants",
        description: "Espèce et quantité sont requis",
      })
      return
    }

    setIsSubmitting(true)
    try {
      let misDeCote = false, delaiVu: string | undefined, peremptionVue: string | undefined
      const envoyer = () => fetch('/api/consommations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(delaiVu !== undefined ? { confirmerDar: true, darVu: delaiVu } : {}),
          ...(misDeCote ? { confirmerMisDeCote: true } : {}),
          ...(peremptionVue !== undefined ? { confirmerPeremption: true, peremptionVue } : {}),
          especeId: formData.especeId,
          quantite: parseFloat(formData.quantite),
          // L'unité affichée : la route la confronte à celle du stock.
          unite: uniteSaisie,
          prix: formData.prix ? parseFloat(formData.prix) : undefined,
          destinationId: formData.destinationId || undefined,
          notes: formData.notes || undefined,
          // Aujourd'hui (jour du navigateur) : pas de date, le serveur garde
          // l'instant ; un jour envoyé vaudrait minuit et passerait avant un
          // comptage du même jour en Outre-mer.
          date: formData.date && formData.date !== jourLocalISO(new Date()) ? formData.date : undefined,
        }),
      })
      let response = await envoyer()
      // Don ou consommation qui prendrait un lot pesé pendant un délai avant récolte : le serveur
      // montre le délai, et n'enregistre la sortie qu'une fois la décision confirmée.
      // La confirmation vaut pour le délai montré : un autre lot pris entre-temps, il se remontre (trois fois au plus).
      // De même pour une sortie qui prend dans une caisse préparée, ou dans un lot hors date faute de lots à date.
      for (let essai = 0; essai < 6 && (response.status === 409 || response.status === 422); essai++) {
        const refus = await response.clone().json().catch(() => null)
        if (refus?.code === CODE_STOCK_MIS_DE_COTE && !misDeCote) {
          if (!(await confirmDialog(refus.error, { title: "Mis de côté pour une commande", confirmLabel: "Enregistrer la sortie", cancelLabel: "Ne rien enregistrer", variant: "warning" }))) return
          misDeCote = true
          response = await envoyer()
          continue
        }
        if (refus?.code === CODE_RECOLTE_PERIMEE) {
          if (!(await confirmDialog(refus.error, { title: "Lot hors date", confirmLabel: "Enregistrer la sortie", cancelLabel: "Ne rien enregistrer", variant: "warning" }))) return
          peremptionVue = typeof refus.peremptionVue === "string" ? refus.peremptionVue : ""
          response = await envoyer()
          continue
        }
        if (refus?.code !== CODE_DAR_A_CONFIRMER) break
        const confirme = await confirmDialog(refus.error, {
          title: "Délai avant récolte en cours",
          confirmLabel: "Enregistrer la sortie",
          cancelLabel: "Ne rien enregistrer",
          variant: "warning",
        })
        if (!confirme) return
        delaiVu = typeof refus.darVu === "string" ? refus.darVu : ""
        response = await envoyer()
      }

      if (!response.ok) {
        const err = await response.json()
        throw new Error(err.error)
      }
      const cree: { lots?: unknown[]; avertissementComptage?: string; avertissementPeremption?: string } = await response.json()
      const nbLots = cree.lots?.length ?? 0
      // Sortie datée du jour du dernier comptage ou d'avant : dit dans le même
      // toast (un seul visible à la fois), qui reste plus longtemps.
      // De même pour un lot hors date laissé en stock par un don ou une consommation.
      const aSavoir = [cree.avertissementPeremption, cree.avertissementComptage].filter((t): t is string => typeof t === "string").join(" ")

      toast({
        title: "Sortie enregistrée",
        description: [
          `${formatQuantite(parseFloat(formData.quantite), uniteSaisie)} de ${nomEspece(formData.especeId)}`,
          `prise sur ${nbLots} lot${nbLots > 1 ? "s" : ""} de récolte`,
        ].filter(Boolean).join(", ") + (aSavoir ? `. ${aSavoir}` : ""),
        ...(aSavoir ? { duration: 30_000 } : {}),
      })

      setDialogOpen(false)
      setFormData(formulaireVide())
      fetchData()
      onStockModifie?.()
    } catch (error) {
      // Réponse non reçue : la sortie est peut-être enregistrée. « Réessayez » seul poussait à la
      // ressaisir ; le journal est relu derrière la saisie, et un nouvel essai identique est reconnu.
      const sansReponse = error instanceof TypeError
      toast({
        variant: "destructive",
        title: sansReponse ? "Réponse non reçue" : "Erreur",
        description: sansReponse
          ? "La sortie est peut-être enregistrée : le journal se relit, vérifiez-le avant de recommencer. Un nouvel essai avec les mêmes valeurs ne sera pas compté deux fois sans vous le demander, même après avoir rechargé la page."
          : error instanceof Error ? error.message : "Impossible d'enregistrer",
        ...(sansReponse ? { duration: 30_000 } : {}),
      })
      if (sansReponse) void fetchData(true)
    } finally {
      setIsSubmitting(false)
    }
  }

  // Supprimer consommation
  const handleDelete = async (id: number) => {
    if (!(await confirmDialog("Annuler cette sortie ? Les lots de récolte qu'elle a pris reviennent en stock."))) return

    try {
      const response = await fetch(`/api/consommations/${id}`, { method: 'DELETE' })
      if (!response.ok) {
        const corps = await response.json().catch(() => null)
        throw new Error(typeof corps?.error === "string" ? corps.error : "Impossible d'annuler la sortie")
      }

      toast({ title: "Sortie annulée" })
      fetchData()
      onStockModifie?.()
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Impossible d'annuler la sortie",
      })
    }
  }

  if (isLoading) {
    return <Skeleton className="h-96 w-full" />
  }

  if (echec) {
    return (
      <ErreurChargementPlanification
        message="Les sorties de stock n'ont pas pu être chargées."
        onReessayer={fetchData}
      />
    )
  }

  // Top 5 especes par stock net
  const topStocks = Object.entries(stocksNet)
    .sort(([, a], [, b]) => b.stockNet - a.stockNet)
    .slice(0, 5)

  return (
    <div className="space-y-4">
      {/* Stocks nets */}
      {topStocks.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          {topStocks.map(([especeId, stock]) => (
            <Card key={especeId}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium truncate">{nomEspece(especeId)}</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">
                  {formatQuantite(stock.stockNet, stock.unite ?? "kg")}
                </div>
                <div className="text-xs text-muted-foreground mt-1">
                  Stock net actuel
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Header avec bouton */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-medium">Sorties de stock</h3>
          <p className="text-sm text-muted-foreground">
            {consommations.length} sortie(s) enregistrée(s)
          </p>
        </div>

        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="h-4 w-4 mr-2" />
              Nouvelle sortie
            </Button>
          </DialogTrigger>
          <DialogContent>
            <form onSubmit={handleSubmit}>
              <DialogHeader>
                <DialogTitle>Enregistrer une sortie de stock</DialogTitle>
                <DialogDescription>
                  Perte, don ou consommation personnelle : les lots de récolte de l&apos;espèce sont pris du plus ancien au plus récent. Une vente se saisit depuis Récoltes &gt; Stock.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-4">
                <ListesNonLues listes={{ nonLues, enCours: isLoading, reessayer: () => void fetchData() }} suite="Votre saisie reste en place." />
                <div className="space-y-2">
                  <Label htmlFor="espece">Espèce *</Label>
                  {/* QA 2026-09-28 — <select> natif : voir SelectNatif. */}
                  <SelectNatif
                    id="espece"
                    name="especeId"
                    value={formData.especeId}
                    onChange={(e) => setFormData(prev => ({ ...prev, especeId: e.target.value }))}
                  >
                    <option value="">Choisir une espèce</option>
                    {especes.map(e => (
                      <option key={e.id} value={e.id}>
                        {e.nom ?? e.id}
                        {stocksNet[e.id]
                          ? ` (stock : ${formatQuantite(stocksNet[e.id].stockNet, uniteEspece(e.id))})`
                          : ""}
                      </option>
                    ))}
                  </SelectNatif>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="quantite">Quantité ({libelleUniteQuantite(uniteSaisie, 2)}) *</Label>
                    {/* Une tige, une pièce ou une botte se compte : la route
                        refuse un nombre décimal, l'écran ne le propose pas. */}
                    <ChampNombre
                      id="quantite"
                      {...saisieQuantite(uniteSaisie)}
                      min={uniteSaisie === "kg" ? "0.001" : "1"}
                      value={formData.quantite}
                      onChange={(e) => setFormData(prev => ({ ...prev, quantite: e.target.value }))}
                      required
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="prix">Prix total ({symbole})</Label>
                    <ChampNombre
                      id="prix"
                      step="0.01"
                      min="0"
                      value={formData.prix}
                      onChange={(e) => setFormData(prev => ({ ...prev, prix: e.target.value }))}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="date-sortie">Jour de la sortie</Label>
                  <Input
                    id="date-sortie"
                    type="date"
                    required
                    max={jourLocalISO(new Date())}
                    value={formData.date}
                    onChange={(e) => setFormData(prev => ({ ...prev, date: e.target.value }))}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="destination">Destination</Label>
                  <Select value={formData.destinationId} onValueChange={(v) => setFormData(prev => ({ ...prev, destinationId: v }))}>
                    <SelectTrigger id="destination">
                      <SelectValue placeholder="Choisir une destination" />
                    </SelectTrigger>
                    <SelectContent>
                      {destinations.filter(d => d.id !== DESTINATION_VENTE).map(d => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.id} {d.description && `- ${d.description}`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="notes">Notes</Label>
                  <Textarea
                    id="notes"
                    value={formData.notes}
                    onChange={(e) => setFormData(prev => ({ ...prev, notes: e.target.value }))}
                    placeholder="Remarques..."
                    rows={2}
                  />
                </div>
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                  Annuler
                </Button>
                <Button type="submit" disabled={isSubmitting}>{isSubmitting ? "Enregistrement..." : "Enregistrer"}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Liste des consommations */}
      {consommations.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          <TrendingDown className="h-12 w-12 mx-auto mb-3 opacity-50" />
          <p>Aucune sortie de stock enregistrée</p>
          <p className="text-sm mt-1">Cliquez sur &quot;Nouvelle sortie&quot; pour commencer</p>
        </div>
      ) : (
        <div className="space-y-2">
          {consommations.map(conso => {
            const stockNet = stocksNet[conso.especeId]
            return (
              <div
                key={conso.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between p-3 bg-white rounded-lg border gap-3"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    {conso.espece.couleur && (
                      <div
                        className="w-3 h-3 rounded-full flex-shrink-0"
                        style={{ backgroundColor: conso.espece.couleur }}
                      />
                    )}
                    <span className="font-medium break-words">{conso.espece.nom ?? conso.especeId}</span>
                    <Badge variant="secondary" className="text-xs">
                      {format(new Date(`${jourCivilStocke(conso.date) ?? jourLocalISO(new Date(conso.date))}T12:00:00`), "dd MMM yyyy", { locale: fr })}
                    </Badge>
                  </div>

                  <div className="flex items-center gap-3 text-sm text-muted-foreground flex-wrap">
                    <span className="font-medium text-red-600">- {formatQuantite(conso.quantite, conso.unite ?? "kg")}</span>
                    {(conso._count?.lots ?? 0) > 0 && (
                      <span className="text-xs">
                        sur {conso._count!.lots} lot{conso._count!.lots > 1 ? "s" : ""}
                      </span>
                    )}
                    {conso.prix && (
                      <span className="text-green-600">{formatMontant(conso.prix)}</span>
                    )}
                    {conso.destination && (
                      <span>{conso.destination.id}</span>
                    )}
                    {stockNet && (
                      <span className="text-xs">
                        Stock : {formatQuantite(stockNet.stockNet, stockNet.unite ?? "kg")}
                      </span>
                    )}
                  </div>

                  {conso.notes && (
                    <p className="text-xs text-muted-foreground mt-1 break-words">{conso.notes}</p>
                  )}
                </div>

                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Annuler la sortie"
                  title="Annuler la sortie : ses lots reviennent en stock"
                  disabled={!peutEcrire}
                  onClick={() => handleDelete(conso.id)}
                  className="text-red-600 hover:text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
