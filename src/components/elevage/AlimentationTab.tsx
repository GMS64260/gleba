"use client"

import { ChampDecimal, ChampNombre } from "@/components/ui/champ-decimal"
import { lireNombreSaisi, versChampNombre } from "@/lib/saisie/nombre"
import { CODE_FICHE_CHANGEE, avecEtatVu, vueVersion } from "@/lib/api/etat-vu"
import { PAS_LISTE } from "@/lib/api/plafond-liste"
import { SuiteListe } from "@/components/ui/suite-liste"
import { useSaisieDelaisAttente } from "@/components/elevage/SaisieDelaisAttente"
import { refusValidationSoin } from "@/lib/elevage/vue-soin"
import { useDevise } from "@/hooks/use-devise"

/**
 * Onglet Alimentation - Stocks aliments + Consommations + Soins en sous-onglets
 */

import { formulaireConsommationVierge, reduireFormulaireConsommation } from "./consommation-formulaire"
import { dateRealisationPourFait } from "@/lib/elevage/date-realisation"
import * as React from "react"
import { preremplirDelaisDepuisCatalogue } from "@/lib/elevage/preremplissage-delais-soin"
import { useSearchParams } from "next/navigation"
import { updateDashboardSearchParams } from "@/lib/dashboard-navigation"
import {
  Package,
  TrendingDown,
  Stethoscope,
  Plus,
  Pencil,
  RefreshCw,
  AlertTriangle,
  Calendar,
  Check,
  Copy,
  Trash2,
  Scale,
  ClipboardCheck,
} from "lucide-react"
import { RationSubTab } from "./RationSubTab"
import { AnimalCombobox } from "./AnimalCombobox"
import { SanitaireReglementaireSubTab } from "./SanitaireReglementaireSubTab"
import { CONSEQUENCE_REOUVERTURE, CONSEQUENCE_REOUVERTURE_INJECTION, DialogueAnnulationSoin, type DemandeAnnulationSoin, type RequeteAnnulationSoin } from "./DialogueAnnulationSoin"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table"
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select"
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { confirmDialog } from "@/lib/global-dialog"
import { useToast } from "@/hooks/use-toast"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { useDernierChargeur } from "@/hooks/use-chargement"
import { lectureRatee } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { refusDansDialogue, useVersionFiche } from "@/hooks/use-version-fiche"
import { verifierPrixAliment, type CategorieAliment } from "@/lib/elevage/prix-aliment-seuils"
import { symboleDevise, formatMontantDevise, todayLocalISO, formatNombre } from '@/lib/format-utils'
import { BORNES_FILTRE, jourDeFiltre } from "@/lib/saisie/jour-de-filtre"
import { MESSAGE_SOIN_FAIT_FUTUR } from '@/lib/interventions/date-realisee'
import { MESSAGE_REOUVERTURE_PAR_INJECTION, reouvertureParInjection } from '@/lib/elevage/injections'
import { dateSoinARenvoyer, jourSoin } from '@/lib/elevage/date-soin'
import { useFiliereSelection, capacitesSelection, filiereMatch } from "@/lib/elevage/filiere-context"
import { SelecteurPeriodeExercice, parametreAnnee, type PeriodeListe } from "./SelecteurPeriodeExercice"
import { lotMedicamentPerime, stockMedicamentEstDisponible } from "@/lib/elevage/stock-medicament"
import { TYPES_SOIN, libelleTypeSoin } from "@/lib/elevage/types-soin"
import { signalerFromagesEcartes } from "@/lib/elevage/signalement-fromages"
import { exigerReponse, LISTE_NON_CHARGEE, listeVide } from "@/lib/elevage/liste-non-chargee"
import { rangeeAilleurs } from "@/lib/rangement-annee"
import { apresChangementDeChoix } from "@/lib/saisie/changement-de-choix"
import { nomAnimal, nomLot } from "@/lib/elevage/cible"
import { useDerniereDemande } from "@/hooks/use-derniere-demande"
import { jourCivilStocke, jourAffiche } from "@/lib/jour-civil"

// ============================================================
// Composant principal
// ============================================================

export function AlimentationTab({ year }: { year?: number } = {}) {
  // Bug testeur 2026-05-31 — le bouton « + Soin » d'une fiche animale pointe
  // vers /elevage?tab=alimentation&sub=soins&animalId=29 mais on retombait
  // toujours sur l'onglet Stocks (defaultValue figé) et le formulaire ne
  // s'ouvrait pas. On lit `sub` (onglet) et `animalId` (pré-remplissage du
  // soin) depuis l'URL et on se resynchronise à chaque navigation interne.
  const [activeSub, setActiveSub] = React.useState<string>("stocks")
  const searchParams = useSearchParams()
  const [soinAnimalId, setSoinAnimalId] = React.useState<string | null>(null)
  const [ouvrirNouveauSoin, setOuvrirNouveauSoin] = React.useState(false)
  // Le lien vaut une fois : gardé ici, il rouvrait un formulaire vierge à
  // chaque retour sur l'onglet Soins.
  const soinOuvert = React.useCallback(() => { setSoinAnimalId(null); setOuvrirNouveauSoin(false) }, [])
  // Ration (UFL/PDIN) et Registre d'élevage/pharmacie réglementaire sont des
  // outils de rente. Masqués pour un atelier compagnie/équin/NAC (feedback
  // Guillaume 2026-07-25). cf. filiere-ui.ts
  const caps = capacitesSelection(useFiliereSelection())

  // Si l'atelier passe en non-rente alors qu'un onglet de rente est actif, on
  // rebascule sur Soins pour ne pas afficher un panneau vide/hors sujet.
  React.useEffect(() => {
    if (!caps.productionRente && activeSub === "ration") {
      setActiveSub("soins")
    }
  }, [caps.productionRente, activeSub])

  React.useEffect(() => {
    const sub = searchParams.get("sub")
    const animalId = searchParams.get("animalId")
    const action = searchParams.get("action")
    if (["soins", "consommations", "stocks", "ration", "registre"].includes(sub || "")) {
      setActiveSub(sub!)
    }
    if (animalId) {
      // Implique l'onglet Soins même si `sub` n'est pas explicite.
      setActiveSub("soins")
      setSoinAnimalId(animalId)
    }
    if (action === "nouveau-soin") {
      setActiveSub("soins")
      setOuvrirNouveauSoin(true)
    }
    // QA cmswtrpr5 — un deep-link (« + Soin », animalId) se consomme une seule
    // fois : retiré de l'URL sitôt l'état posé, sinon F5 rouvre un formulaire
    // vierge avec risque de double saisie.
    if (animalId || action) {
      const params = new URLSearchParams(searchParams.toString())
      params.set("tab", "alimentation")
      params.set("sub", "soins")
      params.delete("animalId")
      params.delete("action")
      // API History : router.replace sur la seule query est un no-op en
      // production (QA cmv2ec55b), le deep-link restait dans l'URL.
      updateDashboardSearchParams(params, "replace")
    }
  }, [searchParams])

  const handleSubChange = React.useCallback((sub: string) => {
    setActiveSub(sub)
    const params = new URLSearchParams(searchParams.toString())
    params.set("tab", "alimentation")
    params.set("sub", sub)
    params.delete("animalId")
    params.delete("action")
    updateDashboardSearchParams(params, "replace")
  }, [searchParams])

  return (
    <Tabs value={activeSub} onValueChange={handleSubChange} className="space-y-4">
      <TabsList className="flex-wrap h-auto gap-y-1">
        <TabsTrigger value="stocks" className="flex items-center gap-1.5">
          <Package className="h-4 w-4" />
          Stocks
        </TabsTrigger>
        <TabsTrigger value="consommations" className="flex items-center gap-1.5">
          <TrendingDown className="h-4 w-4" />
          Consommations
        </TabsTrigger>
        <TabsTrigger value="soins" className="flex items-center gap-1.5">
          <Stethoscope className="h-4 w-4" />
          Soins / sanitaire
        </TabsTrigger>
        {caps.productionRente && (
          <TabsTrigger value="ration" className="flex items-center gap-1.5">
            <Scale className="h-4 w-4" />
            Ration
          </TabsTrigger>
        )}
        <TabsTrigger value="registre" className="flex items-center gap-1.5">
          <ClipboardCheck className="h-4 w-4" />
          Registre sanitaire & pharmacie
        </TabsTrigger>
      </TabsList>

      <TabsContent value="stocks">
        <StocksSubTab />
      </TabsContent>
      <TabsContent value="consommations">
        <ConsommationsSubTab year={year} />
      </TabsContent>
      <TabsContent value="soins">
        <SoinsSubTab initialAnimalId={soinAnimalId} initialOpen={ouvrirNouveauSoin} onOpened={soinOuvert} year={year} />
      </TabsContent>
      {caps.productionRente && (
        <TabsContent value="ration">
          <RationSubTab />
        </TabsContent>
      )}
      <TabsContent value="registre">
        <SanitaireReglementaireSubTab year={year} />
      </TabsContent>
    </Tabs>
  )
}

// ============================================================
// Stocks Aliments
// ============================================================

interface Aliment {
  id: string
  nom: string
  type: string | null
  especesCibles: string | null
  proteines: number | null
  prix: number | null
  stock: number | null
  stockMin: number | null
  dateStock: string | null
  consoMoyJour?: number | null
  joursAutonomie?: number | null
  dateRupture?: string | null
  fournisseur: { id: string; nom: string; contact: string | null } | null
  _count: { consommations: number }
}

// Bug #7 — Mapping code → label avec accents pour les types d'aliments
// (le code reste sans accents pour rester compatible avec les seeds et les
// filtres existants).
const TYPE_LABELS: Record<string, string> = {
  granules: "Granulés",
  cereales: "Céréales",
  complement: "Complément",
  fourrage: "Fourrage",
  foin: "Foin",
  paille: "Paille",
  autre: "Autre",
}
function labelType(code: string | null | undefined): string {
  if (!code) return "-"
  return TYPE_LABELS[code.toLowerCase()] ?? code
}

const ALIMENT_VIERGE = {
  id: "", nom: "", type: "granules", especesCibles: "", prix: "", stock: "", stockMin: "", description: "", ufl: "", pdin: "", pdie: "", uel: "", energie: "", proteines: "",
}

function StocksSubTab() {
  const peutEcrire = usePeutEcrire()
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  const { toast } = useToast()
  const [isLoading, setIsLoading] = React.useState(true)
  const [aliments, setAliments] = React.useState<Aliment[]>([])
  const [stats, setStats] = React.useState<{ total: number; stockBas: number } | null>(null)
  const [nonCharge, setNonCharge] = React.useState(false)
  const [isDialogOpen, setIsDialogOpen] = React.useState(false)
  const [editingStock, setEditingStock] = React.useState<string | null>(null)
  const [newStock, setNewStock] = React.useState("")
  // Bug feedback testeur 2026-05-25 (cmplkehs9/cmplkbnye) — badge "À vérifier"
  // était purement décoratif. On le rend cliquable pour éditer le prix
  // directement depuis la ligne (les autres granulés sont entre 0,40 et
  // 0,55 €/kg, donc 22 €/kg pour les granulés agneau était bien à corriger
  // sans devoir passer par "Nouvel aliment").
  const [editingPrix, setEditingPrix] = React.useState<string | null>(null)
  const [newPrix, setNewPrix] = React.useState("")

  const [formData, setFormData] = React.useState(ALIMENT_VIERGE)
  const fermerCreation = React.useCallback(() => { setIsDialogOpen(false); setFormData(ALIMENT_VIERGE) }, [])
  // QA Julien 2026-05-15 — Bug #12 : payload en attente quand prix
  // hors-norme, en attente de confirmation utilisateur via ConfirmDialog.
  const [prixWarning, setPrixWarning] = React.useState<{ message: string } | null>(null)
  const [isSubmittingAliment, setIsSubmittingAliment] = React.useState(false)

  const fetchData = React.useCallback(async () => {
    setIsLoading(true)
    try {
      const response = await fetch('/api/elevage/aliments')
      exigerReponse(response)
      const result = await response.json()
      setAliments(result.data)
      setStats(result.stats)
      setNonCharge(false)
    } catch {
      setAliments([])
      setStats(null)
      setNonCharge(true)
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de charger les aliments" })
    } finally {
      setIsLoading(false)
    }
  }, [toast])

  React.useEffect(() => { fetchData() }, [fetchData])

  // QA Julien 2026-05-15 — Bug #12 : garde-fou sur le prix d'un
  // aliment. La saisie est non bloquante mais demande confirmation
  // explicite si la valeur dépasse l'ordre de grandeur usuel pour la
  // catégorie (Granulés ≤ 2 €/kg, Foin ≤ 0,5, etc.).
  const submitAliment = React.useCallback(async () => {
    setIsSubmittingAliment(true)
    try {
      const response = await fetch('/api/elevage/aliments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      })
      if (!response.ok) {
        // La saisie reste ouverte : le refus nomme le champ à corriger.
        toast({ variant: "destructive", title: "Aliment non créé", description: (await response.json().catch(() => null))?.error || "Réessayez dans un instant." })
        return
      }
      toast({ title: "Aliment créé" })
      fermerCreation()
      fetchData()
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de créer l'aliment" })
    } finally {
      setIsSubmittingAliment(false)
    }
  }, [formData, toast, fetchData, fermerCreation])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmittingAliment) return
    if (!formData.id) {
      toast({ title: "Renseignez l'identifiant", variant: "destructive" })
      return
    }
    if (!formData.nom) {
      toast({ title: "Renseignez le nom", variant: "destructive" })
      return
    }
    const prixNum = formData.prix ? parseFloat(formData.prix) : null
    const check = verifierPrixAliment(prixNum, (formData.type as CategorieAliment) || "autre", devise ?? undefined)
    // Cas prix=0 : erreur dure (le check renvoie ok=false sans seuil)
    if (!check.ok && check.seuil === null) {
      toast({ variant: "destructive", title: "Prix invalide", description: check.message })
      return
    }
    // Cas hors-norme : confirmation
    if (!check.ok) {
      setPrixWarning({ message: check.message })
      return
    }
    await submitAliment()
  }

  // Solde affiché à l'ouverture de la correction : le serveur refuse d'écraser une distribution saisie depuis.
  const stockLu = React.useRef<number | null>(null)
  const updateStock = async (id: string) => {
    const stock = lireNombreSaisi(newStock)
    if (stock === null || !(stock >= 0)) {
      toast({ variant: "destructive", title: "Stock non modifié", description: stock === null ? "Indiquez une quantité en kg, ou 0 si le stock est épuisé." : "Quantité illisible ou négative. Exemple de saisie : 12,5" })
      return
    }
    try {
      const response = await fetch('/api/elevage/aliments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, stock, stockLu: stockLu.current }),
      })
      if (!response.ok) {
        const refus = await response.json().catch(() => null)
        // La saisie reste ouverte : une seconde validation, faite en connaissance du solde, passe.
        if (refus?.code === "STOCK_CHANGE") { stockLu.current = refus.stockActuel; fetchData() }
        toast({ variant: "destructive", title: "Stock non modifié", description: refus?.error || "Réessayez dans un instant." })
        return
      }
      toast({ title: "Stock mis à jour" })
      setEditingStock(null)
      setNewStock("")
      fetchData()
    } catch {
      toast({ variant: "destructive", title: "Erreur" })
    }
  }

  // Bug feedback testeur 2026-05-25 (cmplkehs9/cmplkbnye) — édition rapide
  // du prix depuis la ligne, déclenchée par le badge "À vérifier".
  const updatePrix = async (id: string) => {
    const prixNum = lireNombreSaisi(newPrix)
    if (prixNum === null || !(prixNum >= 0)) {
      toast({ variant: "destructive", title: "Prix invalide" })
      return
    }
    try {
      const response = await fetch('/api/elevage/aliments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, prix: prixNum }),
      })
      if (!response.ok) throw new Error('Erreur')
      toast({ title: "Prix mis à jour" })
      setEditingPrix(null)
      setNewPrix("")
      fetchData()
    } catch {
      toast({ variant: "destructive", title: "Erreur" })
    }
  }

  return (
    <div className="space-y-4">
      {stats && stats.stockBas > 0 && (
        <Card className="border-orange-200 bg-orange-50">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-orange-700 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              Alerte stock bas
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-orange-800">{stats.stockBas} aliment(s) en dessous du seuil minimum</p>
          </CardContent>
        </Card>
      )}

      <div className="flex items-center justify-end gap-2">
        <Button variant="outline" size="sm" onClick={fetchData} aria-label="Actualiser" title="Actualiser">
          <RefreshCw className="h-4 w-4" />
        </Button>
        <Dialog open={isDialogOpen} onOpenChange={(ouvert) => { if (ouvert) setIsDialogOpen(true); else fermerCreation() }}>
          <DialogTrigger asChild>
            <Button size="sm"><Plus className="h-4 w-4 mr-1" />Nouvel aliment</Button>
          </DialogTrigger>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Ajouter un aliment</DialogTitle>
              <DialogDescription>Granulés, céréales, foin...</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2"><Label htmlFor="nouvel-aliment-id">ID *</Label><Input id="nouvel-aliment-id" value={formData.id} onChange={(e) => setFormData(f => ({ ...f, id: e.target.value.toLowerCase().replace(/\s/g, '_') }))} placeholder="granules_pondeuses" /></div>
                <div className="space-y-2"><Label htmlFor="nouvel-aliment-nom">Nom *</Label><Input id="nouvel-aliment-nom" value={formData.nom} onChange={(e) => setFormData(f => ({ ...f, nom: e.target.value }))} placeholder="Granules pondeuses" /></div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2"><Label htmlFor="nouvel-aliment-prix">Prix ({symbole}/kg)</Label><ChampNombre id="nouvel-aliment-prix" step="0.01" value={formData.prix} onChange={(e) => setFormData(f => ({ ...f, prix: e.target.value }))} /></div>
                <div className="space-y-2"><Label htmlFor="nouvel-aliment-stock">Stock (kg)</Label><ChampNombre id="nouvel-aliment-stock" step="0.1" value={formData.stock} onChange={(e) => setFormData(f => ({ ...f, stock: e.target.value }))} /></div>
              </div>
              <div className="space-y-2"><Label htmlFor="nouvel-aliment-stock-min">Stock minimum (alerte)</Label><ChampNombre id="nouvel-aliment-stock-min" step="0.1" value={formData.stockMin} onChange={(e) => setFormData(f => ({ ...f, stockMin: e.target.value }))} /></div>
              {/* PROMPT 25 — valeurs alimentaires INRA (par kg brut) pour le calcul de ration */}
              <div className="pt-2 border-t">
                <p className="text-xs text-muted-foreground mb-2">Valeurs alimentaires (par kg brut), pour le calculateur de ration</p>
                {/* FB-B5YHNA : sans ces deux champs, une ration de volailles, de porcs
                    ou de lapins ne pouvait pas compter les aliments de la ferme. */}
                <div className="mb-2 grid grid-cols-2 gap-2">
                  <div className="space-y-1"><Label className="text-xs" htmlFor="nouvel-aliment-energie">Énergie (kcal/kg)</Label><ChampNombre id="nouvel-aliment-energie" min="0" step="any" value={formData.energie} onChange={(e) => setFormData(f => ({ ...f, energie: e.target.value }))} placeholder="2700" /></div>
                  <div className="space-y-1"><Label className="text-xs" htmlFor="nouvel-aliment-proteines">Protéines (%)</Label><ChampNombre id="nouvel-aliment-proteines" min="0" max="100" step="any" value={formData.proteines} onChange={(e) => setFormData(f => ({ ...f, proteines: e.target.value }))} placeholder="16,5" /></div>
                </div>
                <p className="text-xs text-muted-foreground mb-1">Pour les ruminants</p>
                <div className="grid grid-cols-4 gap-2">
                  <div className="space-y-1"><Label className="text-xs">UFL</Label><ChampNombre step="0.01" value={formData.ufl} onChange={(e) => setFormData(f => ({ ...f, ufl: e.target.value }))} placeholder="0.85" /></div>
                  <div className="space-y-1"><Label className="text-xs">PDIN (g)</Label><ChampNombre entier step="1" value={formData.pdin} onChange={(e) => setFormData(f => ({ ...f, pdin: e.target.value }))} placeholder="90" /></div>
                  <div className="space-y-1"><Label className="text-xs">PDIE (g)</Label><ChampNombre entier step="1" value={formData.pdie} onChange={(e) => setFormData(f => ({ ...f, pdie: e.target.value }))} placeholder="95" /></div>
                  <div className="space-y-1"><Label className="text-xs">UEL</Label><ChampNombre step="0.01" value={formData.uel} onChange={(e) => setFormData(f => ({ ...f, uel: e.target.value }))} placeholder="1.0" /></div>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-4">
                <Button type="button" variant="outline" onClick={fermerCreation}>Annuler</Button>
                <Button type="submit" disabled={isSubmittingAliment}>{isSubmittingAliment ? "Enregistrement..." : "Créer"}</Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-8 space-y-4">{[...Array(3)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Aliment</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Prix/kg</TableHead>
                  <TableHead className="text-right">Stock</TableHead>
                  <TableHead className="text-right">Seuil min</TableHead>
                  <TableHead className="text-right">Autonomie</TableHead>
                  <TableHead>MAJ</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {aliments.map((a) => {
                  // Bug testeur 2026-05-31 — un stock jamais initialisé (NULL)
                  // qui part en consommation forcée se retrouve stocké en
                  // négatif (ex. -15 kg) et était affiché tel quel. On ne montre
                  // plus de valeur négative : l'affichage est borné à 0 et on
                  // signale explicitement qu'il faut (ré)initialiser le stock.
                  const stockNonInitialise = a.stock === null || a.stock < 0
                  const stockAffiche = a.stock !== null ? Math.max(0, a.stock) : null
                  // « épuisé » = stock initialisé tombé exactement à 0 (alerte rouge).
                  // Un stock négatif relève désormais de « non initialisé » (orange).
                  const stockEpuise = a.stock !== null && a.stock === 0
                  const stockBas = !stockEpuise && !stockNonInitialise && a.stock !== null && a.stockMin !== null && a.stock <= a.stockMin
                  // Feedback Marc 2026-05-16 \u2014 V3 Bug 4 : les s\u00e9quences
                  // d'\u00e9chappement \u00ab À vérifier \u00bb \u00e9taient rendues
                  // telles quelles dans le JSX (non interpr\u00e9t\u00e9es). On
                  // utilise les vraies lettres \u00ab À vérifier \u00bb.
                  const prixCheck = verifierPrixAliment(a.prix ?? null, (a.type as CategorieAliment) ?? null, devise ?? undefined)
                  const prixHorsNorme = !prixCheck.ok && prixCheck.seuil !== null
                  return (
                    <TableRow key={a.id} className={stockEpuise ? "bg-red-50" : (stockNonInitialise || stockBas) ? "bg-orange-50" : ""}>
                      <TableCell className="font-medium">{a.nom}</TableCell>
                      <TableCell><Badge variant="outline">{labelType(a.type)}</Badge></TableCell>
                      <TableCell className="text-right">
                        {editingPrix === a.id ? (
                          <div className="flex items-center gap-1 justify-end">
                            <ChampNombre step="0.01" min="0" aria-label={`Prix au kilo : ${a.nom}`} value={newPrix} onChange={(e) => setNewPrix(e.target.value)} className="w-24 h-8" autoFocus />
                            <span className="text-xs text-muted-foreground">{symbole}/kg</span>
                            <Button size="sm" variant="ghost" aria-label={`Enregistrer le prix : ${a.nom}`} disabled={!peutEcrire} onClick={() => updatePrix(a.id)}>&#10003;</Button>
                            <Button size="sm" variant="ghost" aria-label="Annuler" onClick={() => { setEditingPrix(null); setNewPrix("") }}>&times;</Button>
                          </div>
                        ) : (
                        <div className="flex items-center justify-end gap-1.5">
                          {a.prix ? formatMontant(a.prix) : '-'}
                          {prixHorsNorme && (
                            <button
                              type="button"
                              disabled={!peutEcrire}
                              onClick={() => { setEditingPrix(a.id); setNewPrix(a.prix?.toString() || "") }}
                              title={`${prixCheck.message} — cliquez pour corriger`}
                              className="inline-flex items-center rounded-md border border-amber-400 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 hover:bg-amber-100 transition-colors cursor-pointer"
                            >
                              À vérifier
                            </button>
                          )}
                        </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {editingStock === a.id ? (
                          <div className="flex items-center gap-1 justify-end">
                            <ChampNombre step="0.1" aria-label={`Stock en kilos : ${a.nom}`} value={newStock} onChange={(e) => setNewStock(e.target.value)} className="w-20 h-8" autoFocus />
                            <Button size="sm" variant="ghost" aria-label={`Enregistrer le stock : ${a.nom}`} disabled={!peutEcrire} onClick={() => updateStock(a.id)}>&#10003;</Button>
                            <Button size="sm" variant="ghost" aria-label="Annuler" onClick={() => { setEditingStock(null); setNewStock("") }}>&times;</Button>
                          </div>
                        ) : (
                          <button
                            disabled={!peutEcrire}
                            onClick={() => { stockLu.current = a.stock; setEditingStock(a.id); setNewStock(stockAffiche !== null ? stockAffiche.toString() : "") }}
                            className={`font-bold hover:underline ${stockNonInitialise ? 'text-orange-600' : stockBas ? 'text-orange-600' : ''}`}
                            title={stockNonInitialise ? "Stock non initialisé — cliquez pour le renseigner" : undefined}
                          >
                            {/* Bug #7 + testeur 2026-05-31 \u2014 jamais de valeur
                                n\u00e9gative affich\u00e9e : NULL ou stock < 0
                                (consommation forc\u00e9e sur un stock non renseign\u00e9)
                                \u2192 badge \u00ab Initialiser \u00bb au lieu de "-15 kg". */}
                            {stockNonInitialise
                              ? <span className="inline-flex items-center rounded-md border border-orange-400 bg-orange-50 px-1.5 py-0.5 text-[10px] font-medium text-orange-700">Initialiser</span>
                              : `${formatNombre(stockAffiche ?? 0, 3)} kg`}
                          </button>
                        )}
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground">{a.stockMin !== null ? `${formatNombre(a.stockMin, 3)} kg` : '\u2014'}</TableCell>
                      <TableCell className="text-right">
                        {/* GAP P0 \u2014 autonomie estim\u00e9e au rythme moyen des 30 derniers jours */}
                        {a.joursAutonomie != null ? (
                          <span
                            className={`text-sm font-medium ${a.joursAutonomie <= 7 ? 'text-red-700' : a.joursAutonomie <= 14 ? 'text-amber-700' : 'text-slate-600'}`}
                            title={a.dateRupture ? `Rupture estim\u00e9e le ${jourAffiche(a.dateRupture)} (conso moy. ${formatNombre(a.consoMoyJour ?? 0, 3)} kg/j)` : undefined}
                          >
                            {a.joursAutonomie} j
                            {/* La date se lit aussi au toucher : une infobulle ne s'ouvre pas sur téléphone. */}
                            {a.dateRupture && (
                              <span className="block text-[11px] font-normal text-muted-foreground">
                                jusqu&apos;au {jourAffiche(a.dateRupture)}
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-300">{'\u2014'}</span>
                        )}
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm">{a.dateStock ? jourAffiche(a.dateStock) : '\u2014'}</TableCell>
                      <TableCell>
                        {stockEpuise ? (
                          <AlertTriangle className="h-4 w-4 text-red-600" />
                        ) : (stockNonInitialise || stockBas) ? (
                          <AlertTriangle className="h-4 w-4 text-orange-500" />
                        ) : null}
                      </TableCell>
                    </TableRow>
                  )
                })}
                {aliments.length === 0 && <TableRow><TableCell colSpan={8} className="text-center py-8 text-muted-foreground">{nonCharge ? LISTE_NON_CHARGEE : "Aucun aliment enregistré"}</TableCell></TableRow>}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* QA Julien 2026-05-15 — Bug #12 : confirmation prix hors-norme.
          Pas bloquant : l'éleveur valide explicitement les cas légitimes
          (alimentation thérapeutique, complément technique cher…). */}
      <ConfirmDialog
        open={prixWarning !== null}
        onOpenChange={(o) => !o && setPrixWarning(null)}
        title="Prix inhabituel"
        description={prixWarning?.message}
        confirmLabel="Confirmer ce prix"
        variant="warning"
        onConfirm={async () => {
          setPrixWarning(null)
          await submitAliment()
        }}
      />
    </div>
  )
}

// ============================================================
// Consommations
// ============================================================

interface Consommation {
  /** Version de fiche, renvoyée à la modification et à la suppression. */
  version?: number
  id: number
  date: string
  quantite: number
  notes: string | null
  aliment: { id: string; nom: string; type: string | null }
  lot: { id: number; nom: string | null } | null
  animal: { id: number; nom: string | null; identifiant: string | null } | null
}

interface AlimentSimple { id: string; nom: string; type: string | null }
interface LotSimple { id: number; nom: string | null; especeAnimale: { nom: string; filiere?: string | null } }
interface AnimalSimple { id: number; nom: string | null; identifiant: string | null; especeAnimale: { nom: string; filiere?: string | null } }

interface ConsoStats {
  totalKg: number
  nbEnregistrements: number
  parAliment: { alimentId: string; nom: string; totalKg: number; count: number }[]
}

export function ConsommationsSubTab({ year }: { year?: number } = {}) {
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const filiereSel = useFiliereSelection()
  const [isLoading, setIsLoading] = React.useState(true)
  // Revue 2026-09-28 — même motif que les soins : la liste ne demandait que
  // l'année civile courante ; avec une date de fin seule, la borne basse
  // restait au 1er janvier courant et la liste se vidait.
  const anneeExercice = year ?? new Date().getFullYear()
  const [periode, setPeriode] = React.useState<PeriodeListe>("exercice")
  const [consommations, setConsommations] = React.useState<Consommation[]>([])
  const [nonCharge, setNonCharge] = React.useState(false)
  const [totalConsommations, setTotalConsommations] = React.useState(0)
  const [aliments, setAliments] = React.useState<AlimentSimple[]>([])
  const [lots, setLots] = React.useState<LotSimple[]>([])
  const [animaux, setAnimaux] = React.useState<AnimalSimple[]>([])
  // Cibles (lot/animal) proposées scopées à l'atelier courant.
  const lotsCibles = lots.filter((l) => filiereMatch(filiereSel, l.especeAnimale?.filiere))
  const animauxCibles = animaux.filter((a) => filiereMatch(filiereSel, a.especeAnimale?.filiere))
  const [stats, setStats] = React.useState<ConsoStats | null>(null)
  const versionConso = useVersionFiche()
  const [{ isDialogOpen, editingConsoId, formData }, dispatchConsoForm] = React.useReducer(
    reduireFormulaireConsommation, undefined, () => formulaireConsommationVierge(todayLocalISO()),
  )
  const [filterDateDebut, setFilterDateDebut] = React.useState("")
  const [filterDateFin, setFilterDateFin] = React.useState("")
  // Les dates priment sur l'exercice : gardées, « Exercice 2025 » montrait encore
  // décembre 2026 (même cause que FB-VCOODJ). Changer de période les efface.
  React.useEffect(() => { setFilterDateDebut(""); setFilterDateFin("") }, [anneeExercice, periode])
  // Bug feedback testeur 2026-05-26 (cmpm6xi6w / cmpmqtzdg) — les alertes
  // de stock étaient des window.confirm() natifs, invisibles des agents
  // de test (« accepté silencieusement »). Migration vers ConfirmDialog
  // in-app. `stockConfirm` porte le message serveur (422 STOCK_*).
  const [stockConfirm, setStockConfirm] = React.useState<{ message: string } | null>(null)
  // La consommation telle que la question la montre : c'est elle, et pas une autre version, qu'on supprime.
  const [consoASupprimer, setConsoASupprimer] = React.useState<Consommation | null>(null)
  const [isSubmittingConso, setIsSubmittingConso] = React.useState(false)

  const resetConsoForm = (open = false) => {
    dispatchConsoForm({ type: open ? "creer" : "fermer", jour: todayLocalISO() })
    setStockConfirm(null)
  }

  const handleEditConso = (c: Consommation) => {
    setStockConfirm(null)
    versionConso.retenir(c)
    dispatchConsoForm({ type: "modifier", consommation: c })
  }

  // Une date en cours de frappe n'est pas encore un filtre.
  const dateDebut = jourDeFiltre(filterDateDebut)
  const dateFin = jourDeFiltre(filterDateFin)
  const [choixNonLus, setChoixNonLus] = React.useState<string[]>([])
  const nouvelleLecture = useDerniereDemande()
  const fetchData = React.useCallback(async () => {
    // Changer d'exercice efface les dates : deux lectures partent, seule la dernière compte.
    const estActuelle = nouvelleLecture()
    setIsLoading(true)
    try {
      let url = `/api/elevage/consommations-aliments?limit=500&${parametreAnnee(periode, anneeExercice)}`
      if (dateDebut) url += `&dateDebut=${dateDebut}`
      if (dateFin) url += `&dateFin=${dateFin}`

      const [consRes, alimRes, lotsRes, animauxRes] = await Promise.all([
        fetch(url),
        fetch("/api/elevage/aliments"),
        fetch("/api/elevage/lots?statut=actif"),
        fetch("/api/elevage/animaux?statut=actif&limit=500"),
      ])
      const lues = consRes.ok ? await consRes.json() : null
      if (!estActuelle()) return

      if (lues) { setConsommations(lues.data); setStats(lues.stats); setTotalConsommations(lues.meta?.total ?? lues.data.length) }
      if (alimRes.ok) setAliments((await alimRes.json()).data)
      if (lotsRes.ok) setLots((await lotsRes.json()).data)
      if (animauxRes.ok) setAnimaux((await animauxRes.json()).data)
      setChoixNonLus(Object.entries({ aliments: alimRes, lots: lotsRes, animaux: animauxRes }).filter(([, r]) => lectureRatee(r)).map(([nom]) => nom))
      exigerReponse(consRes)
      setNonCharge(false)
    } catch {
      if (!estActuelle()) return
      setConsommations([])
      setStats(null)
      setTotalConsommations(0)
      setNonCharge(true)
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de charger les données" })
    } finally {
      if (estActuelle()) setIsLoading(false)
    }
  }, [toast, dateDebut, dateFin, periode, anneeExercice, nouvelleLecture])

  React.useEffect(() => { fetchData() }, [fetchData])

  const submitConsommation = async (overrideStock = false) => {
    const isEdit = editingConsoId !== null
    const body = {
      ...(isEdit ? { id: editingConsoId } : {}),
      alimentId: formData.alimentId,
      lotId: formData.lotId ? parseInt(formData.lotId) : null,
      animalId: formData.animalId ? parseInt(formData.animalId) : null,
      date: formData.date,
      quantite: parseFloat(formData.quantite),
      notes: formData.notes || null,
      ...(overrideStock ? { overrideStock: true } : {}),
    }
    const response = await fetch("/api/elevage/consommations-aliments", {
      method: isEdit ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(isEdit ? versionConso.joindre(body) : body),
    })
    // Consommation modifiée ailleurs : la saisie reste ouverte, un second envoi l'impose.
    const refusVersion = isEdit ? await refusDansDialogue(response, versionConso) : null
    if (refusVersion) {
      toast({ variant: "destructive", title: "Modifiée ailleurs", description: refusVersion })
      return
    }
    if (response.ok) {
      toast({
        title: isEdit ? "Consommation mise à jour" : "Consommation enregistrée",
        description: [`${formatNombre(Number(formData.quantite), 3)} kg.`, periode === "exercice" && rangeeAilleurs(formData.date, anneeExercice)].filter(Boolean).join(" "),
      })
      resetConsoForm()
      fetchData()
      return
    }

    // Bug #5 — extraire le message détaillé du serveur. Le 422
    // STOCK_INSUFFISANT explique exactement combien de stock manque.
    let payload: { error?: string; code?: string; details?: { message?: string } } = {}
    try {
      payload = await response.json()
    } catch {
      /* corps non-JSON */
    }
    if (response.status === 422 && payload.code === "STOCK_INSUFFISANT") {
      const message = payload.details?.message ?? payload.error ?? "Stock insuffisant"
      setStockConfirm({ message: `${message}\n\nEnregistrer quand même (le stock passera en négatif) ?` })
      return
    }
    if (response.status === 422 && payload.code === "STOCK_NON_INITIALISE") {
      const message = payload.details?.message ?? payload.error ?? "Stock non initialisé"
      setStockConfirm({ message })
      return
    }
    toast({
      variant: "destructive",
      title: "Erreur",
      description: payload.details?.message ?? payload.error ?? "Impossible d'enregistrer",
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmittingConso) return
    if (!formData.alimentId) {
      toast({ title: "Sélectionnez un aliment", variant: "destructive" })
      return
    }
    if (!formData.quantite) {
      toast({ title: "Renseignez la quantité", variant: "destructive" })
      return
    }
    setIsSubmittingConso(true)
    try {
      await submitConsommation(false)
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: err instanceof Error ? err.message : "Impossible d'enregistrer",
      })
    } finally {
      setIsSubmittingConso(false)
    }
  }

  const handleDeleteConfirm = async () => {
    if (consoASupprimer == null) return
    try {
      const res = await fetch(avecEtatVu(`/api/elevage/consommations-aliments?id=${consoASupprimer.id}`, vueVersion(consoASupprimer)), { method: "DELETE" })
      if (!res.ok) {
        const p = await res.json().catch(() => null)
        if (p?.code === CODE_FICHE_CHANGEE) {
          // Corrigée sur un autre poste : rien n'est supprimé, la décision se reprend sur la liste relue.
          toast({ variant: "destructive", title: "Consommation modifiée ailleurs", description: p.error })
          fetchData()
          return
        }
        toast({ variant: "destructive", title: "Erreur", description: p?.error || "Suppression impossible" })
        return
      }
      toast({ title: "Consommation supprimée, stock restauré" })
      fetchData()
    } catch {
      toast({ variant: "destructive", title: "Erreur" })
    } finally {
      setConsoASupprimer(null)
    }
  }

  // Consommations visibles = ciblées sur un animal/lot de l'atelier courant ;
  // les saisies globales (cheptel) restent en vue « Tous » / rente. Les KPI sont
  // recalculés dessus pour ne pas afficher des aliments d'une autre filière.
  const filiereLot = new Map(lots.map((l) => [l.id, l.especeAnimale?.filiere]))
  const filiereAnimal = new Map(animaux.map((a) => [a.id, a.especeAnimale?.filiere]))
  const consommationsVisibles = consommations.filter((c) => {
    if (c.animal) return filiereMatch(filiereSel, filiereAnimal.get(c.animal.id))
    if (c.lot) return filiereMatch(filiereSel, filiereLot.get(c.lot.id))
    return filiereSel === "toutes" || filiereSel === "rente"
  })
  const statsView: ConsoStats | null = (() => {
    if (filiereSel === "toutes") return stats
    const parA = new Map<string, { alimentId: string; nom: string; totalKg: number; count: number }>()
    let totalKg = 0
    for (const c of consommationsVisibles) {
      totalKg += c.quantite
      const e = parA.get(c.aliment.id) ?? { alimentId: c.aliment.id, nom: c.aliment.nom, totalKg: 0, count: 0 }
      e.totalKg += c.quantite; e.count += 1
      parA.set(c.aliment.id, e)
    }
    return { totalKg, nbEnregistrements: consommationsVisibles.length, parAliment: [...parA.values()].sort((a, b) => b.totalKg - a.totalKg) }
  })()

  return (
    <div className="space-y-4">
      {/* Stats */}
      {statsView && (
        <div className="grid gap-3 grid-cols-1 sm:grid-cols-3">
          <Card>
            <CardHeader className="pb-1 pt-3 px-4">
              <CardDescription className="text-xs">Total consommé</CardDescription>
              <CardTitle className="text-2xl">{formatNombre(statsView.totalKg, 3)} kg</CardTitle>
            </CardHeader>
            <CardContent className="pb-3 px-4">
              <p className="text-xs text-muted-foreground">{statsView.nbEnregistrements} enregistrements</p>
            </CardContent>
          </Card>
          {statsView.parAliment.slice(0, 2).map((a) => (
            <Card key={a.alimentId}>
              <CardHeader className="pb-1 pt-3 px-4">
                <CardDescription className="text-xs">{a.nom}</CardDescription>
                <CardTitle className="text-2xl">{formatNombre(a.totalKg, 3)} kg</CardTitle>
              </CardHeader>
              <CardContent className="pb-3 px-4">
                <p className="text-xs text-muted-foreground">{a.count} distributions</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Filtres et actions */}
      <div className="flex items-center gap-4 flex-wrap">
        <SelecteurPeriodeExercice annee={anneeExercice} periode={periode} onChange={setPeriode} libelle="Période des consommations affichées" />
        {totalConsommations > consommations.length && (
          <p role="status" className="basis-full text-sm text-amber-700">
            Les {consommations.length} consommations les plus récentes sont affichées sur {totalConsommations} : resserrez les dates pour voir les plus anciennes.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Calendar className="h-4 w-4 text-muted-foreground" />
          <Input type="date" {...BORNES_FILTRE} aria-label="Consommations du" value={filterDateDebut} onChange={(e) => setFilterDateDebut(e.target.value)} className="w-[150px]" />
          <span className="text-muted-foreground">au</span>
          <Input type="date" {...BORNES_FILTRE} aria-label="Consommations jusqu'au" value={filterDateFin} onChange={(e) => setFilterDateFin(e.target.value)} className="w-[150px]" />
          {(filterDateDebut || filterDateFin) && (
            <Button variant="ghost" size="sm" onClick={() => { setFilterDateDebut(""); setFilterDateFin("") }}>Effacer</Button>
          )}
        </div>
        <div className="flex items-center gap-2 ml-auto">
          <Button variant="outline" size="sm" onClick={fetchData} aria-label="Actualiser" title="Actualiser">
            <RefreshCw className="h-4 w-4" />
          </Button>
          <Dialog open={isDialogOpen} onOpenChange={resetConsoForm}>
            <DialogTrigger asChild>
              <Button size="sm"><Plus className="h-4 w-4 mr-1" />Saisie rapide</Button>
            </DialogTrigger>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>{editingConsoId ? "Modifier la consommation" : "Nouvelle consommation"}</DialogTitle>
                <DialogDescription>{editingConsoId ? `Édition de la consommation #${editingConsoId}` : "Enregistrer une distribution d'aliment"}</DialogDescription>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="space-y-4">
                <ListesNonLues listes={{ nonLues: choixNonLus, enCours: isLoading, reessayer: () => void fetchData() }} suite="" />
                <div className="space-y-2">
                  <Label>Aliment *</Label>
                  <Select value={formData.alimentId} onValueChange={(v) => dispatchConsoForm({ type: "saisir", champs: { alimentId: v } })}>
                    <SelectTrigger><SelectValue placeholder="— Sélectionner un aliment —" /></SelectTrigger>
                    <SelectContent>{aliments.map(a => <SelectItem key={a.id} value={a.id}>{a.nom}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Affectation</Label>
                  <div className="grid grid-cols-3 gap-2">
                    {([['tous', 'Global'], ['lot', 'Lot'], ['animal', 'Animal']] as const).map(([value, label]) => (
                      <Button key={value} type="button" size="sm" variant={formData.cible === value ? "default" : "outline"}
                        onClick={() => dispatchConsoForm({ type: "saisir", champs: { cible: value, lotId: "", animalId: "" } })}>{label}</Button>
                    ))}
                  </div>
                  {formData.cible === "lot" && (
                    <Select value={formData.lotId || undefined} onValueChange={(v) => dispatchConsoForm({ type: "saisir", champs: { lotId: v } })}>
                      <SelectTrigger><SelectValue placeholder="Sélectionner un lot" /></SelectTrigger>
                      <SelectContent>{lotsCibles.map(l => <SelectItem key={l.id} value={l.id.toString()}>{l.nom || `Lot #${l.id}`} ({l.especeAnimale.nom})</SelectItem>)}</SelectContent>
                    </Select>
                  )}
                  {formData.cible === "animal" && (
                    <AnimalCombobox
                      animaux={animauxCibles}
                      value={formData.animalId}
                      onChange={(v) => dispatchConsoForm({ type: "saisir", champs: { animalId: v } })}
                      placeholder="N° de boucle ou nom…"
                      emptyLabel="Sélectionner un animal"
                    />
                  )}
                  {/* QA cmv2evlla — l'aide promettait une ventilation par effectif
                      que l'analyse économique n'a jamais faite : une saisie
                      globale y reste dans « À répartir » (analyse-couts). */}
                  <p className="text-xs text-muted-foreground">
                    {formData.cible === "tous"
                      ? "Une saisie globale n'est imputée à aucun atelier : l'économie de l'élevage la compte dans « À répartir », sans répartition ; seule l'économie lait & fromage en retient une part au prorata des têtes laitières. Choisissez un lot ou un animal pour imputer son coût."
                      : "Le coût est imputé à l'atelier de l'espèce choisie dans l'économie de l'élevage."}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2"><Label htmlFor="conso-date">Date</Label><Input id="conso-date" type="date" required max={editingConsoId === null ? todayLocalISO() : undefined} value={formData.date} onChange={(e) => dispatchConsoForm({ type: "saisir", champs: { date: e.target.value } })} /></div>
                  <div className="space-y-2"><Label>Quantité (kg) *</Label><ChampNombre min="0" step="any" value={formData.quantite} onChange={(e) => dispatchConsoForm({ type: "saisir", champs: { quantite: e.target.value } })} placeholder="0" /></div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="conso-notes">Notes</Label>
                  <Textarea id="conso-notes" value={formData.notes} onChange={(e) => dispatchConsoForm({ type: "saisir", champs: { notes: e.target.value } })} />
                </div>
                <div className="flex justify-end gap-2 pt-4">
                  <Button type="button" variant="outline" onClick={() => resetConsoForm()}>Annuler</Button>
                  <Button type="submit" disabled={isSubmittingConso}>
                    {isSubmittingConso ? "Enregistrement..." : editingConsoId ? "Mettre à jour" : "Enregistrer"}
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-8 space-y-4">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Aliment</TableHead>
                  <TableHead>Affectation</TableHead>
                  <TableHead className="text-right">Quantité</TableHead>
                  <TableHead>Notes</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {consommationsVisibles.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>{jourAffiche(c.date)}</TableCell>
                    <TableCell className="font-medium">{c.aliment.nom}</TableCell>
                    <TableCell>{c.animal ? (c.animal.nom || c.animal.identifiant || `Animal #${c.animal.id}`) : c.lot?.nom || (c.lot ? `Lot #${c.lot.id}` : "Global")}</TableCell>
                    <TableCell className="text-right font-bold">{formatNombre(c.quantite, 3)} kg</TableCell>
                    <TableCell className="text-muted-foreground text-sm max-w-[200px] truncate">{c.notes || "-"}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button variant="ghost" size="sm" onClick={() => handleEditConso(c)} title="Modifier" className="text-slate-600 hover:text-slate-900">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" disabled={!peutEcrire} onClick={() => setConsoASupprimer(c)} className="text-red-600 hover:text-red-700" title="Supprimer">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {consommationsVisibles.length === 0 && (
                  <TableRow><TableCell colSpan={6} className="text-center py-8 text-muted-foreground">{nonCharge ? LISTE_NON_CHARGEE : listeVide("Aucune consommation enregistrée", { annee: periode === "exercice" && anneeExercice, selection: filiereSel !== "toutes" || !!filterDateDebut || !!filterDateFin })}</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Alerte stock (insuffisant / non initialisé) — modale in-app
          remplaçant les window.confirm() natifs (cmpm6xi6w / cmpmqtzdg). */}
      <ConfirmDialog
        open={stockConfirm !== null}
        onOpenChange={(o) => !o && setStockConfirm(null)}
        title="Stock insuffisant"
        description={
          <span className="whitespace-pre-line">{stockConfirm?.message ?? ""}</span>
        }
        confirmLabel="Enregistrer quand même"
        cancelLabel="Annuler"
        variant="warning"
        onConfirm={async () => {
          setStockConfirm(null)
          await submitConsommation(true)
        }}
      />

      {/* Suppression d'une consommation — modale in-app (remplace confirm()). */}
      <ConfirmDialog
        open={consoASupprimer !== null}
        onOpenChange={(o) => !o && setConsoASupprimer(null)}
        title="Supprimer cette consommation ?"
        description={consoASupprimer ? `${consoASupprimer.aliment.nom}, ${formatNombre(consoASupprimer.quantite, 3)} kg le ${jourAffiche(consoASupprimer.date)} : cette quantité revient en stock. Cette action est irréversible.` : undefined}
        confirmLabel="Supprimer"
        variant="destructive"
        onConfirm={handleDeleteConfirm}
      />
    </div>
  )
}

// ============================================================
// Soins
// ============================================================

interface Soin {
  id: number
  version?: number
  date: string
  type: string
  description: string | null
  produit: string | null
  produitId: string | null
  stockMedicamentId: string | null
  numeroLotMedicament: string | null
  peremptionMedicament: string | null
  dose: string | null
  voie: string | null
  motif: string | null
  ordonnanceUrl: string | null
  quantite: number | null
  unite: string | null
  cout: number | null
  veterinaire: string | null
  datePrevue: string | null
  fait: boolean
  notes: string | null
  animalId: number | null
  // Délais d'attente (remise en vente) — présents sur un soin réalisé avec produit
  tempsAttenteLaitJ: number | null
  tempsAttenteOeufsJ?: number | null
  tempsAttenteViandeJ: number | null
  finAttenteLait: string | null
  finAttenteOeufs?: string | null
  finAttenteViande: string | null
  // PROMPT 30 — traitement à plusieurs injections
  nbInjections: number | null
  intervalleInjectionsHeures: number | null
  injections: {
    id: string
    numero: number
    datePrevue: string
    dateRealisee: string | null
    statut: "a_faire" | "realisee" | "annulee"
    /** Ce que la ligne montrait (`vueInjection`), renvoyé avec le geste. */
    vu?: string
  }[]
  animal: {
    id: number
    nom: string
    identifiant: string
    especeAnimale?: { id: string; filiere: string | null } | null
    statut?: string | null
    sexe?: string | null
    dateSortie?: string | null
  } | null
  lot: { id: number; nom: string; especeAnimale?: { id: string; filiere: string | null } | null; statut?: string | null } | null
}

interface LotSoin { id: number; nom: string | null; quantiteActuelle: number; especeAnimale?: { id?: string; filiere?: string | null } | null }

// Remise en vente = lendemain de la fin du délai d'attente (le jour de fin est
// encore écarté). Retourne la date, ou null si pas de délai.
function remiseEnVente(fin: string | null): Date | null {
  if (!fin) return null
  const d = new Date(fin)
  d.setDate(d.getDate() + 1)
  return d
}

// Tickets vigie2cc83585 / cmupz9djj (2026-10-01) — une injection réalisée
// affiche sa date RÉELLE (sinon sa date prévue) et se redate depuis l'écran.
function versDateHeureLocale(iso: string | Date): string {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

function dateAfficheeInjection(injection: { datePrevue: string; dateRealisee: string | null; statut: string }): string {
  const d = injection.statut === "realisee" && injection.dateRealisee ? injection.dateRealisee : injection.datePrevue
  return new Date(d).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })
}

// QA caprin cms1vowbh — `fait` passe à true dès la 1re injection réalisée
// (serveur), donc la coche verte mentait sur un protocole en cours. On dérive
// l'état réel des injections : vert = protocole terminé, ambre = en cours.
function etatProtocole(soin: Pick<Soin, "fait" | "injections">): "complet" | "en_cours" | "a_faire" {
  const actives = (soin.injections ?? []).filter((i) => i.statut !== "annulee")
  if (actives.length > 0) {
    if (actives.every((i) => i.statut === "realisee")) return "complet"
    if (actives.some((i) => i.statut === "realisee")) return "en_cours"
    return "a_faire"
  }
  return soin.fait ? "complet" : "a_faire"
}

function classeCoche(etat: "complet" | "en_cours" | "a_faire"): string {
  return etat === "complet" ? "text-green-600" : etat === "en_cours" ? "text-amber-500" : "text-slate-400"
}

function titreCoche(etat: "complet" | "en_cours" | "a_faire", soin: Pick<Soin, "injections">): string {
  if (etat === "en_cours") {
    const actives = (soin.injections ?? []).filter((i) => i.statut !== "annulee")
    const faites = actives.filter((i) => i.statut === "realisee").length
    return `Protocole en cours (${faites}/${actives.length} injections faites)`
  }
  return etat === "complet" ? "Marquer non fait" : "Marquer fait"
}

function soinFormVide() {
  return {
    cible: "animal" as "lot" | "animal",
    lotId: "",
    animalId: "",
    date: todayLocalISO(),
    type: "Vaccination",
    description: "",
    produit: "",
    produitId: "",
    stockMedicamentId: "",
    dose: "",
    voie: "",
    motif: "",
    ordonnanceUrl: "",
    veterinaire: "",
    datePrevue: "",
    quantite: "",
    unite: "",
    cout: "",
    fait: true,
    notes: "",
    // PROMPT 30 — traitement à plusieurs injections
    nbInjections: "1",
    intervalleInjectionsHeures: "24",
    // QA caprin cms1v5j14 — délais d'attente surchargeables (ordonnance véto,
    // usage hors AMM/cascade). Pré-remplis depuis le produit, éditables.
    tempsAttenteLaitJ: "",
    tempsAttenteOeufsJ: "",
    tempsAttenteViandeJ: "",
  }
}

function lotPharmacieFormVide() {
  return {
    numeroLot: "",
    quantite: "",
    unite: "mL",
    datePeremption: "",
    fournisseur: "",
    ordonnanceUrl: "",
  }
}

function SoinsSubTab({ initialAnimalId = null, initialOpen = false, onOpened, year }: { initialAnimalId?: string | null; initialOpen?: boolean; onOpened?: () => void; year?: number }) {
  const peutEcrire = usePeutEcrire()
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  const caps = capacitesSelection(useFiliereSelection())
  const filiereSel = useFiliereSelection()
  const { toast } = useToast()
  const [isLoading, setIsLoading] = React.useState(true)
  const [soins, setSoins] = React.useState<Soin[]>([])
  const [nonCharge, setNonCharge] = React.useState(false)
  const [totalSoins, setTotalSoins] = React.useState(0)
  const [limiteSoins, setLimiteSoins] = React.useState(PAS_LISTE)
  // Scoping par filière de l'atelier sélectionné (via l'espèce de l'animal ou du lot).
  const visibleSoins = soins.filter((s) => filiereMatch(filiereSel, s.animal?.especeAnimale?.filiere ?? s.lot?.especeAnimale?.filiere))
  const [lots, setLots] = React.useState<LotSoin[]>([])
  const [isDialogOpen, setIsDialogOpen] = React.useState(false)
  const [filterFait, setFilterFait] = React.useState<string>("all")
  // Signalement 2026-09-27 (éleveur caprin) — les soins ressaisis pour les
  // années passées figuraient au registre (qui suit l'exercice choisi) mais
  // jamais dans cette liste, qui ne demandait à l'API que l'année civile
  // courante : impossible de les modifier ou de les supprimer. La liste suit
  // désormais l'exercice du module et peut afficher toutes les années.
  const anneeExercice = year ?? new Date().getFullYear()
  const [periode, setPeriode] = React.useState<PeriodeListe>("exercice")
  // QA 2026-05-15 — édition par ligne
  const [editingSoinId, setEditingSoinId] = React.useState<number | null>(null)
  const versionSoin = useVersionFiche()
  // Lu dans le rechargement du référentiel, qui ne doit pas se relancer à
  // chaque ouverture de formulaire (FB-7YARYN).
  const editingSoinIdRef = React.useRef<number | null>(null)
  editingSoinIdRef.current = editingSoinId
  const [datationInjection, setDatationInjection] = React.useState<
    { soinId: number; injectionId: string; numero: number; valeur: string; marquerFaite: boolean; vu?: string } | null
  >(null)

  const [formData, setFormData] = React.useState(soinFormVide)
  const [ajoutLotPharmacieOuvert, setAjoutLotPharmacieOuvert] = React.useState(false)
  const [lotPharmacieForm, setLotPharmacieForm] = React.useState(lotPharmacieFormVide)
  // QA cmswtt0ee — même motif que cmsogkqpf : un input[type=date] contrôlé
  // sans filet perd la valeur quand la saisie ne déclenche pas onChange
  // (saisie automatisée, autofill). L'ajout du lot étant un onClick (pas un
  // submit), le filet passe par un ref qui relit le DOM à l'envoi.
  const lotPeremptionRef = React.useRef<HTMLInputElement>(null)
  const [lotPharmacieError, setLotPharmacieError] = React.useState<string | null>(null)
  const [isSavingLotPharmacie, setIsSavingLotPharmacie] = React.useState(false)
  const [isSavingSoin, setIsSavingSoin] = React.useState(false)
  // QA cmsp5ckbx — les refus de saisie ne vivaient que dans un toast de 5 s :
  // erreur persistante au pied du formulaire de soin.
  const [soinSubmitError, setSoinSubmitError] = React.useState<string | null>(null)

  const resetSoinForm = React.useCallback(() => {
    setEditingSoinId(null)
    setFormData(soinFormVide())
    setAjoutLotPharmacieOuvert(false)
    setLotPharmacieForm(lotPharmacieFormVide())
    setLotPharmacieError(null)
  }, [])

  // Signalement 2026-09-25 — un soin saisi par erreur ne se supprimait
  // d'aucun écran, alors que l'API le permet (médicament remis en stock,
  // dépense automatique retirée, attente lait recalculée).
  const [isDeletingSoin, setIsDeletingSoin] = React.useState(false)
  // C9 (revue réglementaire du 2026-11-12) : un soin administré ne s'efface,
  // ne se remet « à faire » et n'a d'injection rouverte que pour une erreur de
  // saisie motivée ; l'original reste au journal des annulations.
  const [requeteAnnulation, setRequeteAnnulation] = React.useState<RequeteAnnulationSoin | null>(null)
  const demanderAnnulation = (titre: string, consequence: string, libelleConfirmer: string) =>
    new Promise<DemandeAnnulationSoin | null>((resolve) => {
      setRequeteAnnulation({ titre, consequence, libelleConfirmer, resolve })
    })
  const [sortRappels, setSortRappels] = React.useState<{ question: string; nombre: number; resolve: (choix: "annuler" | "garder" | null) => void } | null>(null)
  const demanderSortRappels = (question: string, nombre: number) =>
    new Promise<"annuler" | "garder" | null>((resolve) => setSortRappels({ question, nombre, resolve }))
  const repondreRappels = (choix: "annuler" | "garder" | null) => { sortRappels?.resolve(choix); setSortRappels(null) }

  const supprimerSoin = async () => {
    if (!editingSoinId || isDeletingSoin) return
    const soin = soins.find((s) => s.id === editingSoinId)
    const administre = soin ? soin.fait || soin.injections?.some((i) => i.statut === "realisee") : false
    let annulation: DemandeAnnulationSoin | null = null
    if (administre) {
      annulation = await demanderAnnulation(
        "Supprimer un soin administré",
        "Le soin quitte le registre ; le médicament prélevé revient en stock, la dépense automatique est retirée et ses délais d’attente sont levés.",
        "Supprimer le soin",
      )
      if (!annulation) return
    } else if (!(await confirmDialog(
      "Supprimer ce soin prévu ? Il n’a pas encore été administré.",
      { title: "Supprimer le soin", confirmLabel: "Supprimer" },
    ))) return
    setIsDeletingSoin(true)
    try {
      // La version ouverte part avec la demande : corrigé depuis sur un autre poste, le soin reste.
      const versionLue = versionSoin.lue()
      const adresse = `/api/elevage/soins?id=${editingSoinId}`
      const effacer = (rappels?: "annuler" | "garder") => fetch(typeof versionLue === "number" ? avecEtatVu(adresse, vueVersion({ version: versionLue })) : adresse, {
        method: "DELETE",
        ...(annulation || rappels
          ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(annulation ? { annulation } : {}), ...(rappels ? { rappels } : {}) }) }
          : {}),
      })
      let res = await effacer()
      let payload = await res.json().catch(() => null)
      // Ce soin a des rappels encore à faire : rien n'est effacé tant que leur sort n'est pas dit.
      if (res.status === 409 && payload?.code === "RAPPELS_A_DECIDER") {
        const choix = await demanderSortRappels(payload.error, payload.rappels?.length ?? 1)
        if (!choix) return
        res = await effacer(choix)
        payload = await res.json().catch(() => null)
      }
      if (payload?.code === CODE_FICHE_CHANGEE) {
        // Le formulaire montre l'ancien soin : il se ferme, la liste relue montre celui du moment.
        toast({ variant: "destructive", title: "Soin modifié ailleurs", description: payload.error })
        setIsDialogOpen(false)
        resetSoinForm()
        fetchData()
        return
      }
      if (!res.ok) {
        toast({ variant: "destructive", title: "Suppression impossible", description: payload?.error })
        return
      }
      toast({ title: "Soin supprimé", description: payload?.rappelsAnnules ? (payload.rappelsAnnules > 1 ? `Ses ${payload.rappelsAnnules} rappels sont annulés.` : "Son rappel est annulé.") : undefined })
      setIsDialogOpen(false)
      resetSoinForm()
      fetchData()
      signalerFromagesEcartes(payload)
    } finally {
      setIsDeletingSoin(false)
    }
  }

  const handleEditSoin = (s: Soin) => {
    setEditingSoinId(s.id)
    versionSoin.retenir(s)
    setFormData({
      cible: s.animalId ? "animal" : "lot",
      lotId: s.lot?.id ? s.lot.id.toString() : "",
      animalId: s.animal?.id ? s.animal.id.toString() : "",
      // Ticket cmvnp6s3z : jour du soin, local pour une heure réelle (24/09
      // 00:30 Paris est stockée 23/09 22:30 UTC), et non `split('T')[0]`.
      date: jourSoin(new Date(s.date)),
      type: s.type ?? "Vaccination",
      description: s.description ?? "",
      produit: s.produit ?? "",
      produitId: s.produitId ?? "",
      stockMedicamentId: s.stockMedicamentId ?? "",
      dose: s.dose ?? "",
      voie: s.voie ?? "",
      motif: s.motif ?? "",
      ordonnanceUrl: s.ordonnanceUrl ?? "",
      veterinaire: s.veterinaire ?? "",
      datePrevue: s.datePrevue ? jourSoin(new Date(s.datePrevue)) : "",
      quantite: versChampNombre(s.quantite),
      unite: s.unite ?? "",
      cout: versChampNombre(s.cout),
      fait: s.fait,
      notes: s.notes ?? "",
      nbInjections: s.nbInjections != null ? String(s.nbInjections) : "1",
      intervalleInjectionsHeures: s.intervalleInjectionsHeures != null ? String(s.intervalleInjectionsHeures) : "24",
      tempsAttenteLaitJ: s.tempsAttenteLaitJ != null ? String(s.tempsAttenteLaitJ) : "",
      tempsAttenteOeufsJ: s.tempsAttenteOeufsJ != null ? String(s.tempsAttenteOeufsJ) : "",
      tempsAttenteViandeJ: s.tempsAttenteViandeJ != null ? String(s.tempsAttenteViandeJ) : "",
    })
    setIsDialogOpen(true)
  }

  // cms1vau9l — mode rapide pour un traitement récurrent : reprend cible,
  // produit, dose, voie, ordonnance, délais et protocole, mais crée un NOUVEAU
  // soin daté du jour et jamais déjà marqué comme réalisé.
  const dupliquerSoin = (s: Soin) => {
    handleEditSoin(s)
    setEditingSoinId(null)
    setFormData((current) => ({
      ...current,
      date: todayLocalISO(),
      datePrevue: todayLocalISO(),
      fait: false,
    }))
    setIsDialogOpen(true)
  }
  const [animaux, setAnimaux] = React.useState<{ id: number; nom: string | null; identifiant: string | null; especeAnimale?: { id?: string; nom?: string; filiere?: string | null } }[]>([])
  // Cibles proposées dans « Nouveau soin » scopées à l'atelier courant : on ne
  // veut pas soigner une chèvre depuis l'atelier « Chiens & chats ».
  // Les sélecteurs proposent les animaux et lots PRÉSENTS ; un soin d'un
  // animal sorti ou d'un lot terminé (historique) garde pourtant sa cible à la
  // modification, annoncée comme telle.
  const soinEnEdition = editingSoinId != null ? soins.find((s) => s.id === editingSoinId) : undefined
  const animauxCibles = React.useMemo(() => {
    const base = animaux.filter((a) => filiereMatch(filiereSel, a.especeAnimale?.filiere))
    const cible = soinEnEdition?.animal
    if (!cible || base.some((a) => a.id === cible.id)) return base
    return [
      ...base,
      {
        id: cible.id,
        nom: cible.nom,
        identifiant: cible.identifiant,
        especeAnimale: cible.especeAnimale
          ? { id: cible.especeAnimale.id, nom: undefined, filiere: cible.especeAnimale.filiere }
          : undefined,
        statut: cible.statut ?? "sorti",
        sexe: cible.sexe ?? null,
        dateSortie: cible.dateSortie ?? null,
      },
    ]
  }, [animaux, filiereSel, soinEnEdition])
  const lotsCibles = React.useMemo(() => {
    const base = lots.filter((l) => filiereMatch(filiereSel, l.especeAnimale?.filiere))
    const cible = soinEnEdition?.lot
    if (!cible || base.some((l) => l.id === cible.id)) return base
    return [...base, { id: cible.id, nom: `${cible.nom || `Lot #${cible.id}`} (terminé)`, quantiteActuelle: 0, especeAnimale: cible.especeAnimale }]
  }, [lots, filiereSel, soinEnEdition])
  const [produits, setProduits] = React.useState<{
    id: string
    nom: string
    substanceActive: string | null
    tempsAttenteLaitJ: number
    tempsAttenteOeufsJ?: number
    tempsAttenteViandeJ: number
    autoriseAB: boolean
    delaiAttenteSource?: "referentiel_espece" | "referentiel_produit" | "cascade"
    couvertAmmPourEspece?: boolean
  }[]>([])
  const [stocksMedicaments, setStocksMedicaments] = React.useState<Array<{
    id: string
    produitId: string
    numeroLot: string
    quantite: number
    unite: string
    datePeremption: string | null
    ordonnanceUrl: string | null
  }>>([])
  // L'ordonnance suit le lot choisi ; celle saisie à la main reste.
  const ordonnanceDuLot = (id: string) => stocksMedicaments.find((stock) => stock.id === id)?.ordonnanceUrl ?? ""
  const soinMedicamenteux = Boolean(
    formData.produitId &&
    ["Vaccination", "Vermifuge", "Traitement vétérinaire"].includes(formData.type),
  )
  // Lot déjà porté par le soin en cours de modification : il reste valide et
  // proposé même épuisé ou mis au rebut. Sans cela, le soin qui a vidé le
  // flacon ne se modifiait plus (« Lot de pharmacie requis »), et le serveur
  // refuse d'en choisir un autre : il ne restait qu'à le supprimer.
  const lotDuSoinModifie = editingSoinId !== null
    ? soins.find((soin) => soin.id === editingSoinId)?.stockMedicamentId ?? null
    : null
  const stocksProduitDisponibles = React.useMemo(
    () => stocksMedicaments.filter(
      (stock) =>
        stock.produitId === formData.produitId &&
        (stock.id === lotDuSoinModifie || stockMedicamentEstDisponible(stock, formData.date)),
    ),
    [formData.date, formData.produitId, lotDuSoinModifie, stocksMedicaments],
  )
  const stockSelectionneDisponible = stocksProduitDisponibles.some(
    (stock) => stock.id === formData.stockMedicamentId,
  )
  const lotPharmacieManquant = soinMedicamenteux && !stockSelectionneDisponible
  const uniteLotSelectionne = formData.stockMedicamentId
    ? stocksMedicaments.find((stock) => stock.id === formData.stockMedicamentId)?.unite ?? null
    : null

  const especeIdSelectionnee = React.useMemo(() => {
    if (formData.cible === "animal") {
      return animaux.find((animal) => String(animal.id) === formData.animalId)?.especeAnimale?.id ?? null
    }
    return lots.find((lot) => String(lot.id) === formData.lotId)?.especeAnimale?.id ?? null
  }, [animaux, formData.animalId, formData.cible, formData.lotId, lots])

  // La dernière demande gagne, et un rechargement après une action relit avec
  // les filtres affichés (jamais ceux de la fermeture qui l'a lancé).
  const chargerSoins = React.useCallback(async (estActuelle: () => boolean) => {
    setIsLoading(true)
    try {
      let url = periode === "toutes"
        ? `/api/elevage/soins?annee=all&limit=${limiteSoins}`
        : `/api/elevage/soins?annee=${anneeExercice}&limit=${limiteSoins}`
      if (filterFait !== 'all') url += `&fait=${filterFait}`
      const [soinsRes, lotsRes, animauxRes, stocksRes] = await Promise.all([
        fetch(url),
        fetch('/api/elevage/lots?statut=actif'),
        fetch('/api/elevage/animaux?statut=actif'),
        fetch('/api/elevage/stock-medicaments'),
      ])
      const echecs = [
        [soinsRes, "soins"],
        [lotsRes, "lots"],
        [animauxRes, "animaux"],
        [stocksRes, "pharmacie"],
      ] as const
      const premierEchec = echecs.find(([response]) => !response.ok)
      if (premierEchec) {
        const [response, ressource] = premierEchec
        const payload = await response.json().catch(() => null)
        throw new Error(`${ressource} : ${payload?.error || `HTTP ${response.status}`}`)
      }
      const [soinsJson, lotsJson, animauxJson, stocksJson] = await Promise.all([soinsRes.json(), lotsRes.json(), animauxRes.json(), stocksRes.json()])
      if (!estActuelle()) return
      setSoins(soinsJson.data)
      setTotalSoins(soinsJson.meta?.total ?? soinsJson.data.length)
      setLots(lotsJson.data)
      setAnimaux(animauxJson.data)
      setStocksMedicaments(stocksJson.data)
      setNonCharge(false)
    } catch (error) {
      if (!estActuelle()) return
      setNonCharge(true)
      toast({
        variant: "destructive",
        title: "Chargement incomplet",
        description: `${error instanceof Error ? error.message : "ressource inconnue"}. Actualisez la vue ; les données déjà chargées restent affichées.`,
      })
    } finally {
      if (estActuelle()) setIsLoading(false)
    }
  }, [filterFait, periode, anneeExercice, limiteSoins, toast])
  const fetchData = useDernierChargeur(chargerSoins)

  React.useEffect(() => { void fetchData() }, [fetchData, chargerSoins])

  React.useEffect(() => {
    const suffix = especeIdSelectionnee
      ? `?especeId=${encodeURIComponent(especeIdSelectionnee)}`
      : ""
    // La dernière espèce gagne : le catalogue lent d'un autre animal ne
    // préremplit plus les délais d'attente du soin en cours de saisie.
    let actif = true
    // Le catalogue d'une autre espèce ne reste pas proposé pendant la lecture : ses
    // délais d'attente ne s'appliquent pas à l'animal ou au lot choisi.
    // Pas en modification d'un soin : son produit rattaché doit rester lisible dans la liste.
    if (editingSoinIdRef.current === null) setProduits([])
    fetch(`/api/elevage/produits-veterinaires${suffix}`)
      .then((response) => response.ok ? response.json() : Promise.reject(new Error("catalogue")))
      .then((payload) => {
        if (!actif) return
        const data = payload.data ?? []
        setProduits(data)
        setFormData((current) =>
          preremplirDelaisDepuisCatalogue(current, data, editingSoinIdRef.current !== null))
      })
      .catch(() => {
        if (!actif) return
        toast({
          variant: "destructive",
          title: "Référentiel vétérinaire indisponible",
          description: "La saisie libre reste disponible ; réessayez avant d’utiliser un délai prérempli.",
        })
      })
    return () => { actif = false }
  }, [especeIdSelectionnee, toast])

  const ajouterLotPharmacie = async () => {
    const quantite = Number(lotPharmacieForm.quantite)
    if (!formData.produitId) {
      setLotPharmacieError("Sélectionnez d’abord un produit vétérinaire.")
      return
    }
    if (!lotPharmacieForm.numeroLot.trim()) {
      setLotPharmacieError("Le numéro de lot est requis.")
      return
    }
    if (!Number.isFinite(quantite) || quantite <= 0) {
      setLotPharmacieError("La quantité disponible doit être supérieure à zéro.")
      return
    }
    if (!lotPharmacieForm.unite.trim()) {
      setLotPharmacieError("L’unité de stock est requise.")
      return
    }
    // QA cmswtt0ee — le DOM gagne s'il porte une valeur, sinon l'état React.
    if (lotPeremptionRef.current?.validity?.badInput) {
      setLotPharmacieError("Date de péremption incomplète : saisissez jj/mm/aaaa ou utilisez le calendrier.")
      return
    }
    const peremptionSoumise =
      (lotPeremptionRef.current?.value || "").trim() || lotPharmacieForm.datePeremption

    setIsSavingLotPharmacie(true)
    setLotPharmacieError(null)
    try {
      const response = await fetch("/api/elevage/stock-medicaments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          produitId: formData.produitId,
          numeroLot: lotPharmacieForm.numeroLot.trim(),
          quantite,
          unite: lotPharmacieForm.unite.trim(),
          datePeremption: peremptionSoumise || null,
          fournisseur: lotPharmacieForm.fournisseur.trim() || null,
          ordonnanceUrl: lotPharmacieForm.ordonnanceUrl.trim() || null,
        }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok || !payload?.data) {
        const fieldErrors = payload?.details?.fieldErrors as Record<string, string[]> | undefined
        const firstFieldError = fieldErrors
          ? Object.values(fieldErrors).find((messages) => messages.length > 0)?.[0]
          : null
        throw new Error(firstFieldError || payload?.error || "Impossible d’ajouter le lot de pharmacie.")
      }

      const stock = payload.data as {
        id: string
        produitId: string
        numeroLot: string
        quantite: number
        unite: string
        datePeremption: string | null
        ordonnanceUrl: string | null
      }
      setStocksMedicaments((current) => [
        stock,
        ...current.filter((item) => item.id !== stock.id),
      ])
      setFormData((current) => ({
        ...current,
        stockMedicamentId: stock.id,
        unite: stock.unite,
        ordonnanceUrl: apresChangementDeChoix(current.ordonnanceUrl, ordonnanceDuLot(current.stockMedicamentId), stock.ordonnanceUrl ?? ""),
      }))
      setAjoutLotPharmacieOuvert(false)
      setLotPharmacieForm(lotPharmacieFormVide())
      toast({
        title: "Lot de pharmacie ajouté",
        description: `Le lot ${stock.numeroLot} est sélectionné ; votre brouillon de soin a été conservé.`,
      })
    } catch (error) {
      const description =
        error instanceof Error ? error.message : "Impossible d’ajouter le lot de pharmacie."
      setLotPharmacieError(description)
      toast({ variant: "destructive", title: "Lot non ajouté", description })
    } finally {
      setIsSavingLotPharmacie(false)
    }
  }

  const { validerSoin, dialogue: dialogueDelais } = useSaisieDelaisAttente()

  const envoyerInjection = async (
    soinId: number,
    injectionId: string,
    corps: { statut?: "a_faire" | "realisee" | "annulee"; dateRealisee?: string | null; annulation?: DemandeAnnulationSoin; etatVu?: string },
    titre: string,
  ): Promise<"enregistree" | "a_relire" | "refusee"> => {
    let aRelire = false
    try {
      const res = await validerSoin(`/api/elevage/soins/${soinId}/injections`, { injectionId, ...corps })
      if (!res.ok) {
        const { motif, change } = await refusValidationSoin(res)
        aRelire = change
        if (change) fetchData()
        throw new Error(motif || "Mise à jour impossible")
      }
      toast({ title: titre })
      fetchData()
      return "enregistree"
    } catch (error) {
      toast({ variant: "destructive", title: "Erreur", description: error instanceof Error ? error.message : "Mise à jour impossible" })
      return aRelire ? "a_relire" : "refusee"
    }
  }

  const changerInjection = async (
    soinId: number,
    injection: { id: string; numero: number; datePrevue: string; statut?: "a_faire" | "realisee" | "annulee"; vu?: string },
    statut: "a_faire" | "realisee" | "annulee",
  ) => {
    if (statut === "realisee") {
      // Une injection prévue il y a plus d'un jour est presque toujours une
      // ressaisie : on demande sa date réelle (pré-remplie avec la date
      // prévue) au lieu d'horodater l'instant du clic, qui fausserait le
      // délai d'attente. Une injection du jour reste validée en un clic.
      const prevue = new Date(injection.datePrevue)
      if (Date.now() - prevue.getTime() > 24 * 3_600_000) {
        setDatationInjection({ soinId, injectionId: injection.id, numero: injection.numero, valeur: versDateHeureLocale(prevue), marquerFaite: true, vu: injection.vu })
        return
      }
      await envoyerInjection(soinId, injection.id, { statut, dateRealisee: new Date().toISOString(), etatVu: injection.vu }, "Injection enregistrée")
      return
    }
    let annulation: DemandeAnnulationSoin | null = null
    if (injection.statut === "realisee") {
      annulation = await demanderAnnulation(
        statut === "annulee" ? `Annuler l’injection n° ${injection.numero}` : `Rouvrir l’injection n° ${injection.numero}`,
        CONSEQUENCE_REOUVERTURE_INJECTION,
        statut === "annulee" ? "Annuler l’injection" : "Rouvrir l’injection",
      )
      if (!annulation) return
    }
    await envoyerInjection(
      soinId,
      injection.id,
      { statut, dateRealisee: null, etatVu: injection.vu, ...(annulation ? { annulation } : {}) },
      statut === "annulee" ? "Injection annulée" : "Injection rouverte",
    )
  }

  const ouvrirDatation = (soinId: number, injection: { id: string; numero: number; datePrevue: string; dateRealisee: string | null; vu?: string }) => {
    setDatationInjection({
      soinId,
      injectionId: injection.id,
      numero: injection.numero,
      valeur: versDateHeureLocale(injection.dateRealisee ?? injection.datePrevue),
      marquerFaite: false,
      vu: injection.vu,
    })
  }

  const validerDatation = async () => {
    if (!datationInjection) return
    const date = new Date(datationInjection.valeur)
    if (!datationInjection.valeur || Number.isNaN(date.getTime())) {
      toast({ variant: "destructive", title: "Date invalide", description: "Saisissez la date et l'heure de l'injection." })
      return
    }
    const suite = await envoyerInjection(
      datationInjection.soinId,
      datationInjection.injectionId,
      { statut: "realisee", dateRealisee: date.toISOString(), etatVu: datationInjection.vu },
      datationInjection.marquerFaite ? "Injection enregistrée" : "Date de l'injection corrigée",
    )
    // Changée ailleurs, l'injection se reprend depuis la liste relue : laissée ouverte, la fenêtre serait refusée sans fin.
    if (suite !== "refusee") setDatationInjection(null)
  }

  // Bug testeur 2026-05-31 — arrivée depuis « + Soin » d'une fiche animale :
  // on pré-ouvre le formulaire « Nouveau soin » ciblé sur cet animal. Une seule
  // fois : `onOpened` rend le lien au parent, sinon le formulaire se rouvrait
  // après sa fermeture, au retour sur l'onglet.
  React.useEffect(() => {
    if (!initialAnimalId && !initialOpen) return
    resetSoinForm()
    if (initialAnimalId) setFormData({ ...soinFormVide(), cible: "animal", animalId: initialAnimalId })
    setIsDialogOpen(true)
    onOpened?.()
  }, [initialAnimalId, initialOpen, onOpened, resetSoinForm])

  const stockSelectionne = stocksMedicaments.find((stock) => stock.id === formData.stockMedicamentId) ?? null

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isSavingSoin) return
    setSoinSubmitError(null)
    // QA cmsp5ckbx — filet FormData bidirectionnel : le DOM gagne s'il porte une
    // valeur, sinon l'état React. Construit avant tout await (currentTarget est
    // remis à null après).
    const formulaireSoumis = e.currentTarget
    const champsSoumis = new FormData(formulaireSoumis)
    const dateSoinSoumise =
      String(champsSoumis.get("dateSoin") || "").trim() || formData.date
    const datePrevueSoumise =
      String(champsSoumis.get("datePrevue") || "").trim() || formData.datePrevue
    for (const [champName, label] of [
      ["dateSoin", "du soin"],
      ["datePrevue", "de rappel"],
    ] as const) {
      const champ = formulaireSoumis.elements.namedItem(champName) as HTMLInputElement | null
      if (champ?.validity?.badInput) {
        setSoinSubmitError(`Date ${label} incomplète : saisissez jj/mm/aaaa ou utilisez le calendrier.`)
        return
      }
    }
    // Le serveur garde un jour de marge pour les fuseaux en avance : c'est
    // l'écran qui connaît le jour de l'utilisateur (D282). Un soin ancien déjà
    // enregistré ainsi reste modifiable tant que sa date ne change pas.
    const dejaFaitCeJour = !!soinEnEdition?.fait && jourCivilStocke(soinEnEdition.date) === dateSoinSoumise
    if (formData.fait && dateSoinSoumise > todayLocalISO() && !dejaFaitCeJour) {
      setSoinSubmitError(MESSAGE_SOIN_FAIT_FUTUR)
      return
    }
    if (lotPharmacieManquant) {
      toast({
        variant: "destructive",
        title: "Lot de pharmacie requis",
        description: "Ajoutez puis sélectionnez le lot réellement administré pour conserver la traçabilité du soin.",
      })
      return
    }
    // QA cmsjhh9bb — un soin avec lot de pharmacie mais sans quantité était
    // refusé en 422 par l'API : le testeur croyait le soin enregistré et le
    // perdait. On bloque AVANT l'envoi avec un message qui désigne le champ.
    if (stockSelectionne && !(parseFloat(formData.quantite) > 0)) {
      toast({
        variant: "destructive",
        title: "Quantité prélevée requise",
        description: `Renseignez la quantité prélevée sur le lot ${stockSelectionne.numeroLot} (en ${stockSelectionne.unite}) : elle décompte la pharmacie.`,
      })
      return
    }
    // C9 : décocher « Fait » sur un soin administré passe par l'annulation motivée.
    let annulationEdition: DemandeAnnulationSoin | null = null
    if (soinEnEdition?.fait && !formData.fait) {
      if (reouvertureParInjection(soinEnEdition.injections)) {
        toast({ variant: "destructive", title: "Soin non rouvert", description: MESSAGE_REOUVERTURE_PAR_INJECTION })
        return
      }
      annulationEdition = await demanderAnnulation(
        "Remettre le soin « à faire »",
        CONSEQUENCE_REOUVERTURE,
        "Remettre à faire",
      )
      if (!annulationEdition) return
    }
    // « 2,50 » vaut 2,5 quel que soit le navigateur (D72).
    const coutLu = lireNombreSaisi(formData.cout)
    if (coutLu !== null && (!Number.isFinite(coutLu) || coutLu < 0)) {
      toast({ variant: "destructive", title: "Coût invalide", description: "Saisissez un montant positif, par exemple 2,50." })
      return
    }
    setIsSavingSoin(true)
    try {
      // Ticket cmvnp6s3z : un jour non touché renvoie la date stockée intacte
      // (heure réelle comprise) ; seul un jour modifié part en « AAAA-MM-JJ ».
      const payload: Record<string, unknown> = {
        date: soinEnEdition ? dateSoinARenvoyer(dateSoinSoumise, soinEnEdition.date) : dateSoinSoumise,
        type: formData.type,
        description: formData.description || null,
        produit: formData.produit || null,
        produitId: formData.produitId || null,
        stockMedicamentId: formData.stockMedicamentId || null,
        dose: formData.dose || null,
        voie: formData.voie || null,
        motif: formData.motif || null,
        ordonnanceUrl: formData.ordonnanceUrl || null,
        veterinaire: formData.veterinaire || null,
        datePrevue: datePrevueSoumise
          ? (soinEnEdition ? dateSoinARenvoyer(datePrevueSoumise, soinEnEdition.datePrevue) : datePrevueSoumise)
          : null,
        quantite: formData.quantite ? parseFloat(formData.quantite) : null,
        unite: uniteLotSelectionne ?? (formData.unite || null),
        cout: coutLu,
        fait: formData.fait,
        ...(annulationEdition ? { annulation: annulationEdition } : {}),
        notes: formData.notes || null,
        // PROMPT 30 — traitement à plusieurs injections
        nbInjections: Math.max(1, parseInt(formData.nbInjections, 10) || 1),
        intervalleInjectionsHeures:
          (parseInt(formData.nbInjections, 10) || 1) > 1 && formData.intervalleInjectionsHeures
            ? parseInt(formData.intervalleInjectionsHeures, 10)
            : null,
        // QA caprin cms1v5j14 — délais d'attente saisis (défaut = produit,
        // surcharge = prescription vétérinaire)
        tempsAttenteLaitJ: formData.tempsAttenteLaitJ === "" ? null : Math.max(0, parseInt(formData.tempsAttenteLaitJ, 10) || 0),
        tempsAttenteOeufsJ: formData.tempsAttenteOeufsJ === "" ? null : Math.max(0, parseInt(formData.tempsAttenteOeufsJ, 10) || 0),
        tempsAttenteViandeJ: formData.tempsAttenteViandeJ === "" ? null : Math.max(0, parseInt(formData.tempsAttenteViandeJ, 10) || 0),
      }
      // Les deux cibles partent toujours : celle qui n'est pas choisie vaut null,
      // pour qu'une correction de lot vers animal détache bien le lot.
      payload.animalId = formData.cible === "animal" && formData.animalId ? parseInt(formData.animalId) : null
      payload.lotId = formData.cible !== "animal" && formData.lotId ? parseInt(formData.lotId) : null

      const isEdit = editingSoinId !== null
      if (isEdit) payload.id = editingSoinId
      const response = await fetch('/api/elevage/soins', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isEdit ? versionSoin.joindre(payload) : payload),
      })
      // Soin modifié ailleurs : la saisie reste ouverte, un second envoi l'impose.
      const refusVersion = isEdit ? await refusDansDialogue(response, versionSoin) : null
      if (refusVersion) {
        setSoinSubmitError(refusVersion)
        toast({ variant: "destructive", title: "Modifié ailleurs", description: refusVersion })
        return
      }
      const json = await response.json()
      if (!response.ok) {
        setSoinSubmitError(json.error || "Enregistrement du soin impossible.")
        toast({ variant: "destructive", title: "Erreur", description: json.error || "Échec" })
        return
      }
      // QA cmv29egw6 — dire ce qui a été retenu pour le rappel : le serveur ne
      // matérialise un rappel que si le soin est fait ET la date de rappel
      // postérieure au soin (sinon la date est gardée sur un soin fait, que
      // les listes « à faire » n'affichent jamais) ; l'éleveur le découvrait
      // au calendrier. Le retour nomme la date du rappel créé, ou dit pourquoi
      // la date demandée n'en a pas produit. Une date jamais arrivée au
      // serveur (saisie non prise) ne peut pas être annoncée ici.
      const dateRappelDemandee = datePrevueSoumise
        ? jourAffiche(datePrevueSoumise)
        : null
      const infosRappel = json.rappel?.id
        ? (String(json.info ?? "").includes("Rappel planifié") ? null : `Rappel planifié le ${dateRappelDemandee}.`)
        : !isEdit && formData.fait && dateRappelDemandee
          ? `Aucun rappel créé : la date ${dateRappelDemandee} n'est pas postérieure au soin.`
          : null
      toast({
        title: isEdit ? "Soin mis à jour" : "Soin enregistré",
        description: [
          json.info,
          infosRappel,
          periode === "exercice" && filterFait !== "false" && rangeeAilleurs(!formData.fait && datePrevueSoumise ? datePrevueSoumise : dateSoinSoumise, anneeExercice),
        ].filter(Boolean).join(" ") || undefined,
      })
      setIsDialogOpen(false)
      resetSoinForm()
      fetchData()
      signalerFromagesEcartes(json)
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "Impossible d'enregistrer le soin" })
    } finally {
      setIsSavingSoin(false)
    }
  }

  const toggleFait = async (id: number, fait: boolean) => {
    // Échéance ancienne : la date réelle est demandée, pas l'instant du clic.
    const soinCoche = soins.find((soin) => soin.id === id)
    const dateFait = fait ? undefined : dateRealisationPourFait(soinCoche?.datePrevue ?? soinCoche?.date)
    if (dateFait === null) return
    // Décocher un soin fait : erreur de saisie motivée (C9).
    let annulation: DemandeAnnulationSoin | null = null
    if (fait) {
      if (reouvertureParInjection(soinCoche?.injections)) {
        toast({ variant: "destructive", title: "Soin non rouvert", description: MESSAGE_REOUVERTURE_PAR_INJECTION })
        return
      }
      annulation = await demanderAnnulation(
        "Remettre le soin « à faire »",
        CONSEQUENCE_REOUVERTURE,
        "Remettre à faire",
      )
      if (!annulation) return
    }
    try {
      const response = await validerSoin('/api/elevage/soins', { id, fait: !fait, date: dateFait, versionLue: soinCoche?.version, ...(annulation ? { annulation } : {}) })
      if (!response.ok) {
        const { motif, change } = await refusValidationSoin(response)
        if (change) fetchData()
        throw new Error(motif || 'Mise à jour impossible')
      }
      fetchData()
    } catch (error) {
      toast({ variant: "destructive", title: "Erreur", description: error instanceof Error ? error.message : undefined })
    }
  }

  return (
    <div className="space-y-4">
      <DialogueAnnulationSoin requete={requeteAnnulation} onFermer={() => setRequeteAnnulation(null)} />
      <Dialog open={sortRappels !== null} onOpenChange={(ouvert) => { if (!ouvert) repondreRappels(null) }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{(sortRappels?.nombre ?? 1) > 1 ? "Que deviennent ses rappels ?" : "Que devient son rappel ?"}</DialogTitle>
            <DialogDescription>{sortRappels?.question}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
            <Button type="button" variant="ghost" className="min-h-11 sm:min-h-9" onClick={() => repondreRappels(null)}>Ne rien supprimer</Button>
            <Button type="button" variant="outline" className="min-h-11 sm:min-h-9" onClick={() => repondreRappels("garder")}>{(sortRappels?.nombre ?? 1) > 1 ? "Garder les rappels" : "Garder le rappel"}</Button>
            <Button type="button" variant="destructive" className="min-h-11 sm:min-h-9" onClick={() => repondreRappels("annuler")}>{(sortRappels?.nombre ?? 1) > 1 ? "Annuler aussi les rappels" : "Annuler aussi le rappel"}</Button>
          </div>
        </DialogContent>
      </Dialog>
      {dialogueDelais}
      {/* Filtres + Actions */}
      <div className="flex flex-wrap items-center gap-3">
        <Select value={filterFait} onValueChange={setFilterFait}>
          <SelectTrigger className="w-[140px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous</SelectItem>
            <SelectItem value="false">À faire</SelectItem>
            <SelectItem value="true">Faits</SelectItem>
          </SelectContent>
        </Select>
        <SelecteurPeriodeExercice annee={anneeExercice} periode={periode} onChange={setPeriode} libelle="Période des soins affichés" />
        <div className="flex items-center gap-2 ml-auto">
          <Button variant="outline" size="sm" onClick={fetchData} aria-label="Actualiser" title="Actualiser"><RefreshCw className="h-4 w-4" /></Button>
          <Dialog open={isDialogOpen} onOpenChange={(open) => { setIsDialogOpen(open); if (!open) resetSoinForm() }}>
            <DialogTrigger asChild><Button size="sm" onClick={() => setEditingSoinId(null)}><Plus className="h-4 w-4 mr-1" />Nouveau soin</Button></DialogTrigger>
            <DialogContent className="w-[calc(100%-2rem)] max-w-md p-4 sm:p-6">
              <DialogHeader><DialogTitle>{editingSoinId ? "Modifier le soin" : "Enregistrer un soin"}</DialogTitle><DialogDescription>{editingSoinId ? `Édition du soin #${editingSoinId}` : "Vaccination, vermifuge, traitement..."}</DialogDescription></DialogHeader>
              <form onSubmit={handleSubmit} onChange={() => { setSoinSubmitError(null); setLotPharmacieError(null) }} className="space-y-3 max-h-[70dvh] overflow-y-auto sm:pr-2">
                {/* Cible : animal ou lot */}
                <div className="space-y-2">
                  <Label>Cible *</Label>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant={formData.cible === "animal" ? "default" : "outline"} onClick={() => setFormData(f => ({ ...f, cible: "animal", lotId: "" }))}>
                      Animal individuel
                    </Button>
                    <Button type="button" size="sm" variant={formData.cible === "lot" ? "default" : "outline"} onClick={() => setFormData(f => ({ ...f, cible: "lot", animalId: "" }))}>
                      Lot
                    </Button>
                  </div>
                  {formData.cible === "animal" ? (
                    <AnimalCombobox
                      animaux={animauxCibles}
                      value={formData.animalId}
                      onChange={(v) => setFormData(f => ({ ...f, animalId: v }))}
                      placeholder={caps.identificationPuce ? "N° de puce ou nom…" : "N° de boucle ou nom…"}
                      emptyLabel="— Sélectionner un animal —"
                    />
                  ) : (
                    <select className="w-full h-10 rounded-md border border-slate-300 px-2 bg-white text-sm" value={formData.lotId} onChange={(e) => setFormData(f => ({ ...f, lotId: e.target.value }))}>
                      <option value="">— Sélectionner un lot —</option>
                      {lotsCibles.map(l => <option key={l.id} value={l.id}>{l.nom || `Lot #${l.id}`}</option>)}
                    </select>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Type *</Label>
                    {/* Actes communs à toutes les filières + actes de rente
                        (tonte, parage, prophylaxie réglementaire, tarissement…)
                        masqués pour compagnie/équin/NAC. */}
                    <select className="w-full h-10 rounded-md border border-slate-300 px-2 bg-white text-sm" value={formData.type} onChange={(e) => setFormData(f => ({ ...f, type: e.target.value }))}>
                      {TYPES_SOIN.filter((t) => !t.rente || caps.productionRente).map((t) => (
                        <option key={t.valeur} value={t.valeur}>{t.valeur}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <Label>Date</Label>
                    <Input
                      type="date"
                      required
                      name="dateSoin"
                      value={formData.date}
                      onChange={(e) => setFormData(f => ({ ...f, date: e.target.value }))}
                      onBlur={(e) => {
                        const v = e.currentTarget.value
                        if (v) setFormData(f => (f.date === v ? f : { ...f, date: v }))
                      }}
                    />
                  </div>
                </div>

                {/* Produit / médicament. Le référentiel vétérinaire (délais
                    d'attente lait/viande) ne concerne que la rente : le catalogue
                    ne contient que des produits bovin/ovin/caprin/porcin/volaille.
                    Pour un chien/chat/cheval/NAC on ne propose donc que la saisie
                    libre — pas de produit ovin, pas de « remise en vente »
                    (feedback Guillaume 2026-07-25). */}
                {caps.delaisAttente ? (
                  <div className="space-y-2">
                    <Label>Produit vétérinaire (référentiel)</Label>
                    <select className="w-full h-10 rounded-md border border-slate-300 px-2 bg-white text-sm" value={formData.produitId} onChange={(e) => {
                      const p = produits.find(x => x.id === e.target.value)
                      setFormData(f => ({
                        ...f,
                        produitId: e.target.value,
                        stockMedicamentId: "",
                        ordonnanceUrl: apresChangementDeChoix(f.ordonnanceUrl, ordonnanceDuLot(f.stockMedicamentId), ""),
                        produit: p?.nom || f.produit,
                        // Pré-remplissage des délais d'attente depuis le produit,
                        // surchargeables ensuite (prescription vétérinaire).
                        tempsAttenteLaitJ: p ? String(p.tempsAttenteLaitJ) : "",
                        tempsAttenteOeufsJ: p?.tempsAttenteOeufsJ ? String(p.tempsAttenteOeufsJ) : "",
                        tempsAttenteViandeJ: p ? String(p.tempsAttenteViandeJ) : "",
                      }))
                    }}>
                      <option value="">— Aucun (saisie libre) —</option>
                      {produits.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.nom} {p.substanceActive ? `(${p.substanceActive})` : ""} — TA lait {p.tempsAttenteLaitJ}j / viande {p.tempsAttenteViandeJ}j{p.delaiAttenteSource === "cascade" ? " · cascade" : ""}{p.autoriseAB ? " ✓AB" : ""}
                        </option>
                      ))}
                    </select>
                    {soinMedicamenteux && (
                      <div className="space-y-1">
                        <Label className="text-xs">Lot de pharmacie *</Label>
                        <select
                          required
                          className="w-full h-11 rounded-md border border-slate-300 px-2 bg-white text-sm"
                          value={formData.stockMedicamentId}
                          onChange={(event) => {
                            const stock = stocksMedicaments.find((item) => item.id === event.target.value)
                            setFormData((form) => ({
                              ...form,
                              stockMedicamentId: event.target.value,
                              unite: stock?.unite || form.unite,
                              ordonnanceUrl: apresChangementDeChoix(form.ordonnanceUrl, ordonnanceDuLot(form.stockMedicamentId), stock?.ordonnanceUrl ?? ""),
                            }))
                          }}
                        >
                          <option value="">— Sélectionner le lot administré —</option>
                          {stocksMedicaments
                            .filter((stock) => stock.produitId === formData.produitId)
                            .map((stock) => {
                              const perime = lotMedicamentPerime(stock.datePeremption, formData.date)
                              return (
                                <option key={stock.id} value={stock.id} disabled={perime || stock.quantite <= 0}>
                                  Lot {stock.numeroLot} · {formatNombre(stock.quantite, 3)} {stock.unite}
                                  {stock.datePeremption ? ` · péremption ${jourAffiche(stock.datePeremption)}` : ""}
                                  {perime ? " · PÉRIMÉ" : stock.quantite <= 0 ? " · ÉPUISÉ" : ""}
                                </option>
                              )
                            })}
                        </select>
                        {stocksProduitDisponibles.length === 0 && (
                          <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-2">
                            <p className="text-xs text-amber-800">
                              Aucun lot disponible pour ce produit. Le soin ne peut pas être enregistré sans le lot réellement administré.
                            </p>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 border-amber-300 bg-white text-amber-900 hover:bg-amber-100"
                              onClick={() => {
                                setLotPharmacieError(null)
                                setLotPharmacieForm((current) => ({
                                  ...current,
                                  unite: formData.unite || current.unite,
                                  ordonnanceUrl: formData.ordonnanceUrl || current.ordonnanceUrl,
                                }))
                                setAjoutLotPharmacieOuvert((open) => !open)
                              }}
                            >
                              <Plus className="mr-1 h-3.5 w-3.5" />
                              {ajoutLotPharmacieOuvert
                                ? "Masquer l’ajout du lot"
                                : "Ajouter le lot ici sans perdre le soin"}
                            </Button>
                            {ajoutLotPharmacieOuvert && (
                              <div className="space-y-2 rounded-md border border-amber-300 bg-white p-3">
                                <p className="text-xs font-medium text-amber-900">
                                  Ajoutez le stock administré : le soin, la dose et le protocole restent dans ce formulaire.
                                </p>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                  <div className="space-y-1">
                                    <Label className="text-xs">N° de lot *</Label>
                                    <Input
                                      value={lotPharmacieForm.numeroLot}
                                      onChange={(event) => setLotPharmacieForm((current) => ({
                                        ...current,
                                        numeroLot: event.target.value,
                                      }))}
                                      placeholder="Lot fabricant"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label className="text-xs">Péremption</Label>
                                    <Input
                                      type="date"
                                      name="lotPeremption"
                                      ref={lotPeremptionRef}
                                      value={lotPharmacieForm.datePeremption}
                                      onChange={(event) => setLotPharmacieForm((current) => ({
                                        ...current,
                                        datePeremption: event.target.value,
                                      }))}
                                      onBlur={(event) => {
                                        const v = event.currentTarget.value
                                        if (v) setLotPharmacieForm((current) => (
                                          current.datePeremption === v ? current : { ...current, datePeremption: v }
                                        ))
                                      }}
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label className="text-xs">Quantité disponible *</Label>
                                    <ChampNombre
                                      min="0.01"
                                      step="0.01"
                                      value={lotPharmacieForm.quantite}
                                      onChange={(event) => setLotPharmacieForm((current) => ({
                                        ...current,
                                        quantite: event.target.value,
                                      }))}
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label className="text-xs">Unité *</Label>
                                    <Input
                                      value={lotPharmacieForm.unite}
                                      onChange={(event) => setLotPharmacieForm((current) => ({
                                        ...current,
                                        unite: event.target.value,
                                      }))}
                                      placeholder="mL, doses…"
                                    />
                                  </div>
                                  <div className="space-y-1 sm:col-span-2">
                                    <Label className="text-xs">Fournisseur</Label>
                                    <Input
                                      value={lotPharmacieForm.fournisseur}
                                      onChange={(event) => setLotPharmacieForm((current) => ({
                                        ...current,
                                        fournisseur: event.target.value,
                                      }))}
                                    />
                                  </div>
                                  <div className="space-y-1 sm:col-span-2">
                                    <Label className="text-xs">URL ordonnance</Label>
                                    <Input
                                      value={lotPharmacieForm.ordonnanceUrl}
                                      onChange={(event) => setLotPharmacieForm((current) => ({
                                        ...current,
                                        ordonnanceUrl: event.target.value,
                                      }))}
                                      placeholder="https://…"
                                    />
                                  </div>
                                </div>
                                {lotPharmacieError && (
                                  <p role="alert" className="text-xs text-red-700">
                                    {lotPharmacieError}
                                  </p>
                                )}
                                <div className="flex flex-wrap justify-end gap-2">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    disabled={isSavingLotPharmacie}
                                    onClick={() => {
                                      setAjoutLotPharmacieOuvert(false)
                                      setLotPharmacieError(null)
                                    }}
                                  >
                                    Annuler l’ajout
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={isSavingLotPharmacie}
                                    onClick={ajouterLotPharmacie}
                                  >
                                    {isSavingLotPharmacie
                                      ? "Ajout…"
                                      : "Ajouter et sélectionner ce lot"}
                                  </Button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    <Input value={formData.produit} onChange={(e) => setFormData(f => ({ ...f, produit: e.target.value }))} placeholder="Libellé produit (si saisie libre)" />
                    {/* QA caprin cms1v5j14 — TA surchargeables : la valeur AMM du
                        produit n'est qu'un défaut. En usage hors AMM (cascade),
                        le vétérinaire prescrit un délai majoré (minima 7 j lait /
                        28 j viande) : l'éleveur doit pouvoir saisir l'ordonnance. */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label className="text-xs">Délai d&apos;attente lait (j) — espèces laitières</Label>
                        <ChampNombre entier min="0" max="365" value={formData.tempsAttenteLaitJ}
                          onChange={(e) => setFormData(f => ({ ...f, tempsAttenteLaitJ: e.target.value }))}
                          placeholder={formData.produitId ? "" : "—"} />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Délai d&apos;attente viande (j)</Label>
                        <ChampNombre entier min="0" max="365" value={formData.tempsAttenteViandeJ}
                          onChange={(e) => setFormData(f => ({ ...f, tempsAttenteViandeJ: e.target.value }))}
                          placeholder={formData.produitId ? "" : "—"} />
                      </div>
                      {/* QA 2026-07-30 — Les volailles ont un délai de retrait
                          sur les œufs, absent du formulaire : l'éleveur saisissait
                          son délai dans « lait », affiché comme une remise en
                          vente du lait. Sur une espèce non laitière, l'API
                          reporte automatiquement un délai lait saisi ici. */}
                      <div className="space-y-1 sm:col-span-2">
                        <Label className="text-xs">Délai d&apos;attente œufs (j) — volailles pondeuses</Label>
                        <ChampNombre entier min="0" max="365" value={formData.tempsAttenteOeufsJ}
                          onChange={(e) => setFormData(f => ({ ...f, tempsAttenteOeufsJ: e.target.value }))}
                          placeholder={formData.produitId ? "" : "—"} />
                      </div>
                      {(() => {
                        const p = produits.find(x => x.id === formData.produitId)
                        const taLait = formData.tempsAttenteLaitJ === "" ? null : parseInt(formData.tempsAttenteLaitJ, 10)
                        const taViande = formData.tempsAttenteViandeJ === "" ? null : parseInt(formData.tempsAttenteViandeJ, 10)
                        const surcharge = p && ((taLait ?? 0) !== p.tempsAttenteLaitJ || (taViande ?? 0) !== p.tempsAttenteViandeJ)
                        return (
                          <p className="sm:col-span-2 text-[11px] text-muted-foreground -mt-1">
                            {p?.delaiAttenteSource === "cascade"
                              ? "Espèce hors AMM : planchers cascade appliqués (7 j lait / 28 j viande). "
                              : p?.delaiAttenteSource === "referentiel_espece"
                                ? "Pré-remplis depuis la matrice produit × espèce. "
                                : "Pré-remplis depuis le produit. "}
                            Ajustez selon l&apos;ordonnance du vétérinaire.
                            {surcharge ? <span className="text-amber-700 font-medium"> Valeur prescrite par le vétérinaire — reportée au registre.</span> : null}
                          </p>
                        )
                      })()}
                    </div>
                    {(() => {
                      const taLait = parseInt(formData.tempsAttenteLaitJ, 10) || 0
                      const taOeufs = parseInt(formData.tempsAttenteOeufsJ, 10) || 0
                      const taViande = parseInt(formData.tempsAttenteViandeJ, 10) || 0
                      if ((!taLait && !taOeufs && !taViande) || !formData.date) return null
                      // PROMPT 30 — l'attente court depuis la DERNIÈRE injection.
                      const nb = Math.max(1, parseInt(formData.nbInjections, 10) || 1)
                      const interH = parseInt(formData.intervalleInjectionsHeures, 10) || 0
                      const base = new Date(formData.date)
                      const theorique = nb > 1 && interH ? new Date(base.getTime() + (nb - 1) * interH * 3_600_000) : base
                      // En modification, tant que le calendrier n'a pas changé, la
                      // fin d'attente part de la dernière injection RÉELLE, comme
                      // le fait le serveur : une injection faite en retard
                      // repoussait la remise en vente, l'aperçu l'annonçait deux
                      // jours trop tôt (équipe debug, D302).
                      const calendrierInchange = !!soinEnEdition &&
                        jourCivilStocke(soinEnEdition.date) === formData.date &&
                        (soinEnEdition.nbInjections ?? 1) === nb &&
                        (soinEnEdition.intervalleInjectionsHeures ?? 0) === interH
                      const reelles = calendrierInchange
                        ? (soinEnEdition?.injections ?? [])
                            .filter((i) => i.statut !== 'annulee')
                            .map((i) => new Date(i.dateRealisee ?? i.datePrevue).getTime())
                            .filter((t) => !Number.isNaN(t))
                        : []
                      const derniere = reelles.length > 0 ? new Date(Math.max(...reelles)) : theorique
                      const remise = (j: number) => { const d = new Date(derniere); d.setDate(d.getDate() + j + 1); return jourAffiche(d) }
                      return (
                        <div className="text-xs rounded-md bg-amber-50 border border-amber-200 p-2 text-amber-800">
                          Remise en vente
                          {taLait ? <> · lait le <b>{remise(taLait)}</b></> : null}
                          {taOeufs ? <> · œufs le <b>{remise(taOeufs)}</b></> : null}
                          {taViande ? <> · viande le <b>{remise(taViande)}</b></> : null}
                          {nb > 1 ? <span className="text-amber-600"> (dès la {nb}ᵉ injection)</span> : null}
                          {!formData.fait ? <span className="text-amber-600"> — actif dès que le soin sera « fait »</span> : null}
                        </div>
                      )
                    })()}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Label>Produit / médicament</Label>
                    <Input value={formData.produit} onChange={(e) => setFormData(f => ({ ...f, produit: e.target.value, produitId: "" }))} placeholder="Nom du vaccin, vermifuge, dosage…" />
                  </div>
                )}

                {/* PROMPT 30 — protocole à plusieurs injections (ex. Pénijectyl J0/J1/J2) */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Nombre d&apos;injections</Label>
                    <ChampNombre entier min="1" max="30" value={formData.nbInjections} onChange={(e) => setFormData(f => ({ ...f, nbInjections: e.target.value }))} />
                  </div>
                  <div className="space-y-2">
                    <Label>Intervalle entre injections</Label>
                    <select
                      className="w-full h-10 rounded-md border border-slate-300 px-2 bg-white text-sm disabled:opacity-50"
                      value={formData.intervalleInjectionsHeures}
                      disabled={(parseInt(formData.nbInjections, 10) || 1) <= 1}
                      onChange={(e) => setFormData(f => ({ ...f, intervalleInjectionsHeures: e.target.value }))}
                    >
                      <option value="12">12 h</option>
                      <option value="24">24 h (1 / jour)</option>
                      <option value="48">48 h (1 / 2 jours)</option>
                      <option value="72">72 h</option>
                      <option value="168">1 semaine</option>
                    </select>
                  </div>
                  {(parseInt(formData.nbInjections, 10) || 1) > 1 && (
                    <p className="sm:col-span-2 text-xs text-muted-foreground">
                      {formData.nbInjections} injections espacées de {formData.intervalleInjectionsHeures} h — 1 seul traitement.
                      Le délai d&apos;attente démarre à la dernière injection.
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="space-y-2"><Label>Dose</Label><Input value={formData.dose} onChange={(e) => setFormData(f => ({ ...f, dose: e.target.value }))} placeholder="2 ml/10 kg" /></div>
                  <div className="space-y-2">
                    <Label>Voie</Label>
                    <select className="w-full h-10 rounded-md border border-slate-300 px-2 bg-white text-sm" value={formData.voie} onChange={(e) => setFormData(f => ({ ...f, voie: e.target.value }))}>
                      <option value="">—</option>
                      <option value="IM">IM</option>
                      <option value="SC">SC</option>
                      <option value="IV">IV</option>
                      <option value="PO">PO (orale)</option>
                      <option value="Local">Local</option>
                      <option value="IN">IN (nasale)</option>
                      <option value="Vaginal">Vaginal</option>
                      <option value="Intra-mamm.">Intra-mamm.</option>
                      <option value="Pour-on">Pour-on</option>
                      <option value="Autre">Autre</option>
                    </select>
                  </div>
                  <div className="space-y-2"><Label>Coût ({symbole})</Label><ChampDecimal value={formData.cout} onValeur={(cout) => setFormData(f => ({ ...f, cout }))} placeholder="0,00" /></div>
                </div>

                <div className="space-y-2">
                  <Label>Motif clinique</Label>
                  <Input value={formData.motif} onChange={(e) => setFormData(f => ({ ...f, motif: e.target.value }))} placeholder="Indication, symptômes..." />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Vétérinaire</Label>
                    <Input value={formData.veterinaire} onChange={(e) => setFormData(f => ({ ...f, veterinaire: e.target.value }))} placeholder="Nom (registre sanitaire)" />
                  </div>
                  <div className="space-y-2">
                    <Label>URL ordonnance (PDF)</Label>
                    <Input value={formData.ordonnanceUrl} onChange={(e) => setFormData(f => ({ ...f, ordonnanceUrl: e.target.value }))} placeholder="https://..." />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>
                      {stockSelectionne ? `Quantité prélevée (${stockSelectionne.unite}) *` : "Quantité"}
                    </Label>
                    <ChampNombre
                      step="0.01"
                      min={stockSelectionne ? "0.01" : undefined}
                      required={Boolean(stockSelectionne)}
                      value={formData.quantite}
                      onChange={(e) => setFormData(f => ({ ...f, quantite: e.target.value }))}
                    />
                    {stockSelectionne && (
                      <p className="text-xs text-muted-foreground">
                        Décomptée du lot {stockSelectionne.numeroLot} ({formatNombre(stockSelectionne.quantite, 3)} {stockSelectionne.unite} en stock).
                      </p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label>Unité</Label>
                    {/* Avec un lot de pharmacie, l'unité est celle du lot : la quantité saisie en est prélevée. */}
                    <Input
                      value={uniteLotSelectionne ?? formData.unite}
                      onChange={(e) => setFormData(f => ({ ...f, unite: e.target.value }))}
                      placeholder="mL, doses..."
                      disabled={uniteLotSelectionne !== null}
                      title={uniteLotSelectionne !== null ? "Unité du lot de pharmacie sélectionné" : undefined}
                    />
                  </div>
                </div>

                <div className="space-y-2"><Label>Notes</Label><Textarea value={formData.notes} onChange={(e) => setFormData(f => ({ ...f, notes: e.target.value }))} rows={2} /></div>

                <div className="grid grid-cols-1 gap-3 items-end sm:grid-cols-2">
                  <div className="flex items-center gap-2">
                    <Checkbox id="fait" checked={formData.fait} onCheckedChange={(c) => setFormData(f => ({ ...f, fait: !!c }))} />
                    <Label htmlFor="fait">Déjà effectué</Label>
                  </div>
                  <div className="space-y-2">
                    <Label>Rappel planifié (date)</Label>
                    {/* QA cmsp5ckbx — champ contrôlé sans name : un remplissage
                        qui ne déclenche pas onChange envoyait datePrevue à null
                        et le rappel disparaissait sans message. */}
                    <Input
                      type="date"
                      name="datePrevue"
                      value={formData.datePrevue}
                      onChange={(e) => setFormData(f => ({ ...f, datePrevue: e.target.value }))}
                      onBlur={(e) => {
                        const v = e.currentTarget.value
                        if (v) setFormData(f => (f.datePrevue === v ? f : { ...f, datePrevue: v }))
                      }}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  {soinSubmitError && (
                    <p role="alert" className="mr-auto text-sm text-red-600">{soinSubmitError}</p>
                  )}
                  {editingSoinId !== null && (
                    <Button
                      type="button"
                      variant="ghost"
                      className={`text-red-600 hover:bg-red-50 hover:text-red-700 ${soinSubmitError ? "" : "mr-auto"}`}
                      onClick={() => void supprimerSoin()}
                      disabled={isDeletingSoin || isSavingSoin}
                    >
                      <Trash2 className="mr-1 h-4 w-4" />
                      {isDeletingSoin ? "Suppression…" : "Supprimer ce soin"}
                    </Button>
                  )}
                  <Button type="button" variant="outline" onClick={() => { setIsDialogOpen(false); resetSoinForm() }}>Annuler</Button>
                  <Button
                    type="submit"
                    disabled={
                      isSavingSoin ||
                      (formData.cible === "lot" ? !formData.lotId : !formData.animalId) ||
                      lotPharmacieManquant
                    }
                  >
                    {isSavingSoin ? "Enregistrement..." : "Enregistrer"}
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
          <Dialog open={datationInjection !== null} onOpenChange={(o) => { if (!o) setDatationInjection(null) }}>
            <DialogContent className="max-w-sm">
              <DialogHeader>
                <DialogTitle>Date réelle de l&apos;injection n°{datationInjection?.numero}</DialogTitle>
                <DialogDescription>
                  Le délai d&apos;attente court depuis la dernière injection réalisée.
                  Corriger la première injection corrige aussi la date du soin.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor="date-injection">Date et heure</Label>
                <Input
                  id="date-injection"
                  type="datetime-local"
                  value={datationInjection?.valeur ?? ""}
                  onChange={(e) => {
                    const valeur = e.target.value
                    setDatationInjection((d) => (d ? { ...d, valeur } : d))
                  }}
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setDatationInjection(null)}>Annuler</Button>
                <Button type="button" onClick={validerDatation}>Enregistrer</Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-8 space-y-4">{[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
          ) : (
            <>
            {/* Desktop : tableau détaillé */}
            <div className="hidden lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[50px]"></TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Lot/Animal</TableHead>
                  <TableHead>Produit</TableHead>
                  {caps.delaisAttente && <TableHead>Remise en vente</TableHead>}
                  <TableHead className="text-right">Coût</TableHead>
                  <TableHead>Notes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleSoins.map((soin) => {
                  // Bug feedback testeur 2026-05-26 (cmplp16kb) — afficher
                  // distinctement la date prévue et la date de réalisation
                  // pour ne pas perdre l'historique du planning. Badge "En
                  // retard" en rouge si datePrevue < aujourd'hui et !fait.
                  // QA cmsqlj7bn — un soin FAIT s'affiche à sa date d'exécution.
                  // Afficher sa date prévue faisait apparaître un soin administré
                  // le 12/08 comme daté du 19/08, « fait en avance ». Le repli sur
                  // datePrevue ne concerne que les soins encore à faire.
                  const dateAffichee = soin.fait ? soin.date : (soin.datePrevue ?? soin.date)
                  // Même échéance que la date affichée : un soin à faire sans
                  // rappel, daté du mois dernier, est en retard lui aussi.
                  const enRetard = !soin.fait && new Date(dateAffichee) < new Date(new Date().toDateString())
                  const realiseDiffPrevue =
                    soin.fait &&
                    !!soin.datePrevue &&
                    new Date(soin.datePrevue).toDateString() !== new Date(soin.date).toDateString()
                  // Bug feedback testeur 2026-05-31 — un soin marqué "fait" à une
                  // date antérieure à sa date prévue (réalisation anticipée) est
                  // souvent un clic par erreur : on le signale en ambre au lieu
                  // du vert "réalisé normalement". Non bloquant (l'avance peut
                  // être volontaire en élevage).
                  const realiseEnAvance =
                    realiseDiffPrevue &&
                    new Date(soin.date) < new Date(new Date(soin.datePrevue!).toDateString())
                  return (
                  <TableRow key={soin.id} className={!soin.fait ? (enRetard ? "bg-red-50" : "bg-blue-50") : ""}>
                    <TableCell>
                      <div className="flex items-center gap-0.5">
                        <Button variant="ghost" size="sm" disabled={!peutEcrire} onClick={() => toggleFait(soin.id, soin.fait)} title={titreCoche(etatProtocole(soin), soin)} className={classeCoche(etatProtocole(soin))}>
                          <Check className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => handleEditSoin(soin)} title="Modifier" className="text-slate-600 hover:text-slate-900">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => dupliquerSoin(soin)} title="Reprendre ce soin" className="text-blue-600 hover:text-blue-800">
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{jourAffiche(dateAffichee)}</span>
                        {enRetard && (
                          <span className="text-[10px] font-medium text-red-700 uppercase tracking-wide">En retard</span>
                        )}
                        {realiseDiffPrevue && (
                          <span className={`text-[10px] ${realiseEnAvance ? "font-medium text-amber-700" : "text-emerald-700"}`}>
                            {realiseEnAvance ? "Fait en avance le " : "Fait le "}
                            {jourAffiche(soin.date)}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell><Badge variant="outline">{libelleTypeSoin(soin.type)}</Badge></TableCell>
                    <TableCell>{soin.lot ? nomLot(soin.lot) : soin.animal ? nomAnimal(soin.animal) : '-'}</TableCell>
                    <TableCell>
                      <div>{soin.produit || '-'}</div>
                      {soin.nbInjections != null && soin.nbInjections > 1 && (
                        <Badge variant="outline" className="ml-1 text-[10px] bg-blue-50 text-blue-700 border-blue-200">
                          ×{soin.nbInjections} inj.{soin.intervalleInjectionsHeures ? ` /${soin.intervalleInjectionsHeures}h` : ''}
                        </Badge>
                      )}
                      {soin.injections?.length > 1 && (
                        <div className="mt-1 space-y-1">
                          {soin.injections.map((injection) => (
                            <div key={injection.id} className="flex items-center gap-1 text-[11px] whitespace-nowrap">
                              <span className={injection.statut === "realisee" ? "text-green-700" : injection.statut === "annulee" ? "text-slate-400 line-through" : "text-amber-700"}>
                                #{injection.numero} · {dateAfficheeInjection(injection)}
                              </span>
                              {injection.statut === "a_faire" ? (
                                <>
                                  <Button type="button" variant="ghost" size="sm" className="h-6 px-1.5 text-[11px]" disabled={!peutEcrire} onClick={() => changerInjection(soin.id, injection, "realisee")}>Faite</Button>
                                  <Button type="button" variant="ghost" size="sm" className="h-6 px-1.5 text-[11px]" disabled={!peutEcrire} onClick={() => changerInjection(soin.id, injection, "annulee")}>Annuler</Button>
                                </>
                              ) : (
                                <>
                                  {injection.statut === "realisee" && (
                                    <Button type="button" variant="ghost" size="sm" className="h-6 px-1.5 text-[11px]" onClick={() => ouvrirDatation(soin.id, injection)} title={`Corriger la date réelle de l'injection n°${injection.numero}`}>Corriger la date</Button>
                                  )}
                                  <Button type="button" variant="ghost" size="sm" className="h-6 px-1.5 text-[11px]" disabled={!peutEcrire} onClick={() => changerInjection(soin.id, injection, "a_faire")}>Rouvrir</Button>
                                </>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </TableCell>
                    {caps.delaisAttente && (
                    <TableCell className="text-xs">
                      {(() => {
                        const rvLait = remiseEnVente(soin.finAttenteLait)
                        const rvOeufs = remiseEnVente(soin.finAttenteOeufs ?? null)
                        const rvViande = remiseEnVente(soin.finAttenteViande)
                        // QA caprin cms1v4sw4 : les \uXXXX en noeud texte JSX
                        // s'affichaient bruts ; et un pictogramme ne doit jamais
                        // porter seul une info de conformite -> libelles texte.
                        if (!rvLait && !rvOeufs && !rvViande) return <span className="text-slate-400">{'\u2014'}</span>
                        const auj = new Date(new Date().toDateString())
                        const cls = (d: Date | null) => (d && d > auj ? "text-amber-700 font-medium" : "text-slate-500")
                        const badge = (actif: boolean) =>
                          `inline-block w-11 text-center rounded px-1 py-0.5 text-[10px] font-semibold uppercase tracking-wide mr-1 ${actif ? "bg-amber-100 text-amber-800 border border-amber-300" : "bg-slate-100 text-slate-500 border border-slate-200"}`
                        return (
                          <div className="space-y-0.5 whitespace-nowrap">
                            {rvLait && <div className={cls(rvLait)}><span className={badge(rvLait > auj)}>Lait</span>{jourAffiche(rvLait)}</div>}
                            {rvOeufs && <div className={cls(rvOeufs)}><span className={badge(rvOeufs > auj)}>Œufs</span>{jourAffiche(rvOeufs)}</div>}
                            {rvViande && <div className={cls(rvViande)}><span className={badge(rvViande > auj)}>Viande</span>{jourAffiche(rvViande)}</div>}
                          </div>
                        )
                      })()}
                    </TableCell>
                    )}
                    <TableCell className="text-right">{soin.cout ? formatMontant(soin.cout) : '-'}</TableCell>
                    <TableCell className="text-muted-foreground text-sm max-w-[200px] truncate">{soin.notes || '-'}</TableCell>
                  </TableRow>
                  )
                })}
                {visibleSoins.length === 0 && <TableRow><TableCell colSpan={caps.delaisAttente ? 8 : 7} className="text-center py-8 text-muted-foreground">{nonCharge ? LISTE_NON_CHARGEE : listeVide("Aucun soin enregistré", { annee: periode === "exercice" && anneeExercice, selection: filterFait !== "all" || filiereSel !== "toutes" })}</TableCell></TableRow>}
              </TableBody>
            </Table>
            </div>

            {/* Mobile : cartes opérationnelles — évite le défilement horizontal du
                tableau (dose/voie/boutons hors écran), une carte par soin avec
                validation en un appui (ticket cmrz0tiph). */}
            <div className="lg:hidden divide-y">
              {visibleSoins.length === 0 ? (
                <p className="text-center py-8 text-muted-foreground text-sm">{nonCharge ? LISTE_NON_CHARGEE : listeVide("Aucun soin enregistré", { annee: periode === "exercice" && anneeExercice, selection: filterFait !== "all" || filiereSel !== "toutes" })}</p>
              ) : visibleSoins.map((soin) => {
                // Même règle que la vue tableau (QA cmsqlj7bn) : un soin fait
                // s'affiche à sa date d'exécution, pas à sa date prévue.
                const dateAffichee = soin.fait ? soin.date : (soin.datePrevue ?? soin.date)
                const enRetard = !soin.fait && new Date(dateAffichee) < new Date(new Date().toDateString())
                const auj = new Date(new Date().toDateString())
                const rvLait = remiseEnVente(soin.finAttenteLait)
                const rvOeufs = remiseEnVente(soin.finAttenteOeufs ?? null)
                const rvViande = remiseEnVente(soin.finAttenteViande)
                const cible = soin.lot?.nom || soin.animal?.nom || soin.animal?.identifiant || "—"
                const boucle = soin.animal?.identifiant
                const doseVoie = [soin.dose, soin.voie].filter(Boolean).join(" · ")
                return (
                  <div key={soin.id} className={`p-3 ${!soin.fait ? (enRetard ? "bg-red-50" : "bg-blue-50") : ""}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium">{cible}</span>
                          {boucle && boucle !== cible && <span className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">{boucle}</span>}
                          <Badge variant="outline" className="text-xs">{libelleTypeSoin(soin.type)}</Badge>
                        </div>
                        <div className="mt-1 text-sm">
                          {soin.produit || "—"}
                          {doseVoie && <span className="text-muted-foreground"> · {doseVoie}</span>}
                          {soin.nbInjections != null && soin.nbInjections > 1 && (
                            <Badge variant="outline" className="ml-1 text-[10px] bg-blue-50 text-blue-700 border-blue-200">
                              ×{soin.nbInjections} inj.{soin.intervalleInjectionsHeures ? ` /${soin.intervalleInjectionsHeures}h` : ""}
                            </Badge>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <Button variant="ghost" size="sm" disabled={!peutEcrire} onClick={() => toggleFait(soin.id, soin.fait)} title={titreCoche(etatProtocole(soin), soin)} className={classeCoche(etatProtocole(soin))}>
                          <Check className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => handleEditSoin(soin)} title="Modifier" className="text-slate-600">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => dupliquerSoin(soin)} title="Reprendre ce soin" aria-label="Reprendre ce soin" className="text-blue-600">
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <span className="text-muted-foreground">{jourAffiche(dateAffichee)}</span>
                      {enRetard && <span className="font-medium text-red-700 uppercase tracking-wide">En retard</span>}
                      {soin.cout ? <span className="text-muted-foreground">{formatMontant(soin.cout)}</span> : null}
                      {rvLait && <span className={rvLait > auj ? "text-amber-700 font-medium" : "text-slate-500"}>Lait : {jourAffiche(rvLait)}</span>}
                      {rvOeufs && <span className={rvOeufs > auj ? "text-amber-700 font-medium" : "text-slate-500"}>Œufs : {jourAffiche(rvOeufs)}</span>}
                      {rvViande && <span className={rvViande > auj ? "text-amber-700 font-medium" : "text-slate-500"}>Viande : {jourAffiche(rvViande)}</span>}
                    </div>
                    {soin.injections?.length > 1 && (
                      <div className="mt-2 space-y-1.5 rounded-md bg-white/70 p-2">
                        {soin.injections.map((injection) => (
                          <div key={injection.id} className="flex items-center justify-between gap-2 text-xs">
                            <span className={injection.statut === "realisee" ? "text-green-700" : injection.statut === "annulee" ? "text-slate-400 line-through" : "text-amber-700"}>
                              #{injection.numero} · {dateAfficheeInjection(injection)}
                            </span>
                            {injection.statut === "a_faire" ? (
                              <div className="flex gap-1 shrink-0">
                                <Button type="button" variant="outline" size="sm" className="h-8 px-2 text-xs" disabled={!peutEcrire} onClick={() => changerInjection(soin.id, injection, "realisee")}>Injection faite</Button>
                                <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs" disabled={!peutEcrire} onClick={() => changerInjection(soin.id, injection, "annulee")}>Annuler</Button>
                              </div>
                            ) : (
                              <div className="flex gap-1 shrink-0">
                                {injection.statut === "realisee" && (
                                  <Button type="button" variant="outline" size="sm" className="h-8 px-2 text-xs" onClick={() => ouvrirDatation(soin.id, injection)} title={`Corriger la date réelle de l'injection n°${injection.numero}`}>Corriger la date</Button>
                                )}
                                <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs" disabled={!peutEcrire} onClick={() => changerInjection(soin.id, injection, "a_faire")}>Rouvrir</Button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    {soin.notes && <p className="mt-2 text-xs text-muted-foreground break-words">{soin.notes}</p>}
                  </div>
                )
              })}
            </div>
            </>
          )}
          {!isLoading && <SuiteListe affichees={soins.length} total={totalSoins} nom="soins" onSuite={() => setLimiteSoins((n) => n + PAS_LISTE)} />}
        </CardContent>
      </Card>
    </div>
  )
}
