"use client"

import { useDevise } from "@/hooks/use-devise"

/**
 * Onglet Opérations - Liste des opérations avec filtres et dialog d'ajout
 */

import * as React from "react"
import { useDerniereDemande } from "@/hooks/use-derniere-demande"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { EchecChargement } from "@/components/verger/EchecChargement"
import Link from "next/link"
import { format } from "date-fns"
import { ColumnDef } from "@tanstack/react-table"
import { Wrench, ListTodo, Check, CheckCircle, AlertTriangle, ChevronRight, HelpCircle, X } from "lucide-react"
import { checkOperationSaison } from "@/lib/tree-care-calendar"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { BOUTON_NOM_LONG, Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { DataTable } from "@/components/tables/DataTable"
import { useToast } from "@/hooks/use-toast"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { confirmDialog } from "@/lib/global-dialog"
import { LIBELLES_NATURE_PRODUIT, NATURES_PRODUIT_DECLAREES } from "@/lib/phyto/delai-avant-recolte"
import { WeatherFieldset, EMPTY_WEATHER, type WeatherData } from "@/components/phyto/WeatherFieldset"
import { MaterielFieldset } from "@/components/phyto/MaterielFieldset"
import { libelleOperationArbre, nomOperationArbre } from "@/lib/verger/operation-label"
import { statutOperationArbre } from "@/lib/operation-arbre-statut"
import {
  anneeOperationArbre,
  dateReferenceOperationArbre,
  operationArbreDansAnnee,
  resumeCoutOperations,
  resteADecider,
  resteAFaire,
} from "@/lib/verger/annee-operation"
import { formatNombre, symboleDevise, formatMontantDevise, todayLocalISO } from "@/lib/format-utils"
import { MESSAGE_REALISEE_FUTURE } from "@/lib/interventions/date-realisee"
import { updateDashboardSearchParams } from "@/lib/dashboard-navigation"
import { lireArbreOuverture, operationsDeLArbre } from "@/lib/verger/lien-operations-arbre"
import { cibleDe, lireValeurCible, type ArbreCible, type LotCible } from "@/lib/verger/cible"
import type { OperationDetail } from "@/lib/verger/detail-operation"
import { lireNoterOuverture, requeteNoterSurLot, type OuvertureNoter } from "@/lib/verger/noter-sur-lot"
import {
  corpsNouvelleOperation,
  dateDeReference,
  detailsRemplis,
  echeanceContradictoire,
  EXEMPLE_DESCRIPTION,
  gesteAvecProduit,
  MODES_OPERATION,
  saisieEcartee,
  saisieOperationVierge,
  type SaisieOperation,
} from "@/lib/verger/saisie-operation"
import { ArbreChoisi, lireLotsArbres, lotChoisi, NomCible, OptionsCibles, precisionCible, PrecisionLot, varieteDe, type LotArbresChoix } from "@/components/verger/ChoixCible"
import { ApresRecolteDialog } from "@/components/verger/ApresRecolteDialog"
import { DetailOperationDialog } from "@/components/verger/DetailOperationDialog"
import { DelaiTraitementDialog } from "@/components/verger/DelaiTraitementDialog"
import { CoutOperationDialog } from "@/components/verger/CoutOperationDialog"
import { confirmerAvantEcheance } from "@/components/verger/confirmer-echeance"
import { estTraitementDeLotPrevu, useTraitementLotFait } from "@/components/verger/TraitementLotFait"
import { traitementPourRegistre } from "@/lib/verger/planifier-traitement"
import { AIDE_COUT_TRAVAIL } from "@/lib/interventions/couts"
import { lireCoutOperation } from "@/lib/verger/cout-operation"
import { delaiTraitementASaisir, type OperationDelai } from "@/lib/verger/delai-traitement"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { jourCivilStocke, jourAffiche } from "@/lib/jour-civil"
import { avecEtatVu, vueTravail } from "@/lib/api/etat-vu"

const FILTER_STATES = [
  { value: "all", label: "Toutes", icon: Wrench },
  { value: "afaire", label: "À faire", icon: ListTodo },
  { value: "adecider", label: "À décider", icon: HelpCircle },
  { value: "fait", label: "Réalisées", icon: CheckCircle },
] as const

const TYPES_OPERATIONS = [
  { value: "taille", label: "Taille" },
  { value: "greffe", label: "Greffe" },
  { value: "traitement", label: "Traitement" },
  { value: "fertilisation", label: "Fertilisation" },
  { value: "autre", label: "Autre" },
]

type Arbre = ArbreCible

interface OperationArbre extends OperationDetail {
  fenetreDebut: string | null
  dateLimite: string | null
  abandonneeLe: string | null
  /** Un arbre, ou un lot d'arbres : l'un des deux, voir src/lib/verger/cible.ts. */
  arbre: Arbre | null
  lotArbres?: LotCible | null
}

const kiloPeses = (op: OperationArbre) => (op.recoltes ?? []).reduce((total, r) => total + r.quantite, 0)

const jourLisible = (jour: string) => new Date(`${jour}T00:00:00`).toLocaleDateString("fr-FR")

function createColumns(
  onToggleFait: (op: OperationArbre) => void,
  onDelai: (op: OperationArbre) => void,
  onCout: (op: OperationArbre) => void,
  onPeser: (op: OperationArbre) => void,
  devise: import("@/lib/territoires").Devise | null,
  peutEcrire: boolean,
): ColumnDef<OperationArbre>[] {
  return [
    {
      id: "fait_toggle",
      header: "Fait",
      cell: ({ row }) => {
        const op = row.original
        return (
          <Button
            variant="ghost"
            size="sm"
            // Bouton bascule : le nom reste le même, l'état « enfoncé » dit si c'est fait (FB-SDKOQN).
            aria-pressed={op.fait}
            aria-label={`Fait : ${nomOperationArbre(op)}`}
            title={op.fait ? "Annuler « fait »" : "Marquer comme fait"}
            disabled={!peutEcrire}
            onClick={(e) => {
              e.stopPropagation()
              onToggleFait(op)
            }}
          >
            {op.fait ? (
              <Check className="h-4 w-4 text-green-600" />
            ) : (
              <div className="h-4 w-4 border-2 rounded" />
            )}
          </Button>
        )
      },
    },
    {
      accessorKey: "date",
      header: "Date",
      cell: ({ row }) => {
        // Bug #8 — Pour une opération non faite, c'est la `datePrevue` qui
        // porte la date métier (la `date` colonne est juste un default now()
        // au moment du seed, raison pour laquelle 7 ops Boskoop étaient
        // toutes affichées au 14/05).
        // Bug feedback testeur 2026-05-26 (cmplp0rb) — Ajout du badge "En
        // retard" pour les opérations non faites dont datePrevue est
        // dépassée.
        // Fenêtre saisonnière (2026-08-03) : le badge suit désormais la règle
        // partagée. Une opération générée dont la fenêtre est ouverte n'est pas
        // en retard, et une fenêtre refermée est un rendez-vous manqué pour la
        // saison, pas un retard qui s'aggrave chaque jour.
        // QA 2026-10-19 — même date que celle qui range l'opération dans une
        // année (src/lib/verger/annee-operation.ts).
        return <EcheanceOperation op={row.original} />
      },
    },
    {
      id: "cible",
      // La recherche trouve aussi la variété et la parcelle écrites sous le nom du lot.
      accessorFn: (op) => {
        const cible = cibleDe(op)
        return [cible.libelle, varieteDe(cible), cible.repere, cible.parcelle].filter(Boolean).join(" ")
      },
      header: "Arbre ou lot",
      cell: ({ row }) => <span className="font-medium"><NomCible ligne={row.original} /></span>,
    },
    {
      accessorKey: "type",
      header: "Type",
      cell: ({ getValue }) => {
        // Bug #17 — mapping code → label accentué (les codes en DB sont
        // sans accents pour rester compatibles avec les seeds historiques).
        const label = libelleOperationArbre((getValue() as string) ?? "")
        return (
          <Badge variant="outline" className="text-xs capitalize">
            {label}
          </Badge>
        )
      },
    },
    {
      accessorKey: "description",
      header: "Description",
      cell: ({ getValue }) => getValue() || "-",
    },
    {
      accessorKey: "produit",
      header: "Produit",
      cell: ({ getValue }) => getValue() || "-",
    },
    {
      id: "dar",
      header: "Délai avant récolte",
      cell: ({ row }) => {
        const op = row.original
        if (op.type !== "traitement") return "-"
        const delai = op.dar != null ? `${op.dar} j` : delaiTraitementASaisir(op) ? "À saisir" : "Aucun"
        if (!peutEcrire) return delai
        return (
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0"
            onClick={(e) => {
              e.stopPropagation()
              onDelai(op)
            }}
          >
            {delai}
          </Button>
        )
      },
    },
    {
      id: "quantiteUnite",
      header: "Qté",
      cell: ({ row }) => {
        const op = row.original
        if (op.type === "recolte" && op.fait) {
          const kilos = kiloPeses(op)
          const texte = kilos > 0 ? `${formatNombre(kilos, 3)} kg` : null
          if (!peutEcrire) return texte ?? "-"
          return (
            <Button
              variant="link"
              size="sm"
              className="h-11 min-w-11 px-1"
              aria-label={`${texte ? `Récolte pesée : ${texte}` : "Saisir le poids récolté"}, ${nomOperationArbre(op)}`}
              onClick={(e) => {
                e.stopPropagation()
                onPeser(op)
              }}
            >
              {texte ?? "Peser"}
            </Button>
          )
        }
        if (!op.quantite) return "-"
        return `${formatNombre(op.quantite, 6)}${op.unite ? ` ${op.unite}` : ""}`
      },
    },
    {
      accessorKey: "tempsHeures",
      header: "Temps",
      cell: ({ row }) => {
        const op = row.original
        const temps = op.tempsHeures ? `${formatNombre(op.tempsHeures, 2)} h` : null
        // Le temps se note une fois le travail fait.
        if (!peutEcrire || !op.fait) return temps ?? "-"
        return (
          <Button
            variant="link"
            size="sm"
            className="h-11 min-w-11 px-1"
            aria-label={`${temps ? `Modifier le temps : ${temps}` : "Saisir le temps"}, ${nomOperationArbre(op)}`}
            onClick={(e) => {
              e.stopPropagation()
              onCout(op)
            }}
          >
            {temps ?? "Saisir"}
          </Button>
        )
      },
    },
    {
      accessorKey: "cout",
      header: "Coût",
      cell: ({ row }) => {
        const op = row.original
        const montant = op.cout ? (devise === null ? "—" : formatMontantDevise(op.cout, devise)) : null
        if (!peutEcrire) return montant ?? "-"
        return (
          <Button
            variant="link"
            size="sm"
            className="h-11 min-w-11 px-1"
            aria-label={montant ? `Modifier le coût : ${montant}` : "Saisir le coût"}
            title={montant ? "Modifier le coût" : "Saisir le coût"}
            onClick={(e) => {
              e.stopPropagation()
              onCout(op)
            }}
          >
            {montant ?? "Saisir"}
          </Button>
        )
      },
    },
  ]
}

/** Date et état d'une opération, dans le tableau comme sur la carte du téléphone. */
function EcheanceOperation({ op }: { op: OperationArbre }) {
  const effective = dateReferenceOperationArbre(op)
  const statut = statutOperationArbre(op)
  return (
    <span className={!op.fait ? "text-slate-600" : ""}>
      {effective ? jourAffiche(effective) : "-"}
      {statut === "a_venir" || statut === "a_faire" ? <span className="ml-1 text-xs text-slate-600">(prévu)</span> : null}
      {statut === "a_confirmer" ? (
        <Badge className="ml-1 border border-slate-300 bg-slate-50 text-[10px] text-slate-700" variant="outline">
          À décider
        </Badge>
      ) : null}
      {statut === "en_retard" ? (
        <Badge className="ml-1 bg-red-100 text-red-700 text-[10px] border border-red-300" variant="outline">
          En retard
        </Badge>
      ) : null}
      {statut === "fenetre_depassee" ? (
        <Badge className="ml-1 bg-amber-100 text-amber-800 text-[10px] border border-amber-300" variant="outline">
          Fenêtre dépassée
        </Badge>
      ) : null}
      {statut === "soldee" ? (
        <Badge className="ml-1 bg-slate-100 text-slate-600 text-[10px] border border-slate-300" variant="outline">
          Soldée
        </Badge>
      ) : null}
    </span>
  )
}

/** Au téléphone : l'arbre, la consigne, l'échéance et le bouton ensemble ; le reste s'ouvre avec la carte. */
function CarteOperation({ op, peutEcrire, onOuvrir, onToggleFait }: {
  op: OperationArbre
  peutEcrire: boolean
  onOuvrir: (op: OperationArbre) => void
  onToggleFait: (op: OperationArbre) => void
}) {
  const cible = cibleDe(op)
  const precision = precisionCible(cible)
  return (
    <div className="space-y-2 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words font-medium">{cible.libelle}</p>
          {precision && <p className="break-words text-xs text-muted-foreground">{precision}</p>}
        </div>
        <Button
          type="button"
          variant={op.fait ? "secondary" : "outline"}
          className="h-11 shrink-0"
          aria-pressed={op.fait}
          aria-label={`Fait : ${nomOperationArbre(op)}`}
          disabled={!peutEcrire}
          onClick={() => onToggleFait(op)}
        >
          {op.fait && <Check className="mr-1 h-4 w-4 text-green-600" aria-hidden="true" />}
          Fait
        </Button>
      </div>
      <p className="break-words">
        <span className="font-medium">{libelleOperationArbre(op.type)}</span>
        {op.description ? ` : ${op.description}` : ""}
      </p>
      <div className="flex items-center justify-between gap-3">
        <EcheanceOperation op={op} />
        <Button type="button" variant="link" className="h-11 px-0" aria-label={`Détails : ${nomOperationArbre(op)}`} onClick={() => onOuvrir(op)}>
          Détails
        </Button>
      </div>
    </div>
  )
}

interface OperationsTabProps {
  /** Année du sélecteur du verger (URL `?annee=`, voir useAnneeModule). */
  annee: number
}

export function OperationsTab({ annee }: OperationsTabProps) {
  const peutEcrire = usePeutEcrire()
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  const { toast } = useToast()
  const [data, setData] = React.useState<OperationArbre[]>([])
  const [arbres, setArbres] = React.useState<Arbre[]>([])
  const [lots, setLots] = React.useState<LotArbresChoix[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [filterFait, setFilterFait] = React.useState("all")
  // QA cmvnorxov — arbre choisi depuis sa fiche (« Voir les opérations »),
  // comparé par identifiant. Paramètre d'ouverture `?arbreId=` lu au montage
  // puis retiré de l'URL, le reste de la requête gardé (motif 7) ; le filtre
  // vit ensuite dans l'état de l'onglet et se retire par son bouton.
  const [arbreFiltreId, setArbreFiltreId] = React.useState<number | null>(null)
  const [showDialog, setShowDialog] = React.useState(false)
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [saisie, setSaisie] = React.useState(() => saisieOperationVierge(todayLocalISO()))
  const noter = (champs: Partial<SaisieOperation>) => setSaisie((prev) => ({ ...prev, ...champs }))
  const [detailsOuverts, setDetailsOuverts] = React.useState(false)
  const [opWeather, setOpWeather] = React.useState<WeatherData>(EMPTY_WEATHER)
  const [opMateriel, setOpMateriel] = React.useState<string[]>([])

  const lotsCharges = React.useRef(false)
  const [echec, setEchec] = React.useState(false)
  const [ciblesNonLues, setCiblesNonLues] = React.useState<string[]>([])
  const derniereDemande = useDerniereDemande()
  const fetchData = React.useCallback(async () => {
    const actuelle = derniereDemande()
    setIsLoading(true)
    try {
      // QA 2026-10-19 — la liste et le coût suivent l'année du sélecteur du
      // verger : la route filtre par la règle partagée (annee-operation.ts).
      const [opsRes, arbresRes, lotsRes] = await Promise.all([
        fetch(`/api/arbres/operations?annee=${annee}`),
        fetch("/api/arbres"),
        fetch("/api/arbres/lots"),
      ])
      // QA cmsnnybbg — un GET en échec laissait la table sur « Aucune
      // opération trouvée », indiscernable d'un verger vide.
      // Un avis en effaçait un autre, et les lignes de l'année précédente
      // restaient sous la nouvelle : chaque échec se dit à sa place.
      const [ops, arbresLus, lotsLus] = await Promise.all([
        opsRes.ok ? opsRes.json() : null,
        arbresRes.ok ? arbresRes.json() : null,
        lireLotsArbres(lotsRes),
      ])
      if (!actuelle()) return
      setEchec(!ops)
      if (ops) setData(ops)
      if (arbresLus) setArbres(arbresLus)
      lotsCharges.current = lotsLus !== null
      if (lotsLus) setLots(lotsLus)
      setCiblesNonLues([...(arbresLus ? [] : ["arbres"]), ...(lotsLus ? [] : ["lots d’arbres"])])
    } catch {
      if (actuelle()) setEchec(true)
    } finally {
      if (actuelle()) setIsLoading(false)
    }
  }, [annee, derniereDemande])

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  React.useEffect(() => {
    const { arbreId, requete } = lireArbreOuverture(window.location.search)
    if (requete === null) return
    if (arbreId !== null) setArbreFiltreId(arbreId)
    // Nettoyage par l'API History, état `null` (cf. dashboard-navigation.ts).
    updateDashboardSearchParams(new URLSearchParams(requete), "replace")
  }, [])

  // « Noter un travail » depuis la carte d'un lot : le formulaire s'ouvre une
  // fois les lots lus, ce lot déjà choisi.
  const [cibleANoter, setCibleANoter] = React.useState<string | null>(null)
  // Traitement à venir repris de Santé & Phyto : le formulaire s'ouvre rempli.
  const prevuANoter = React.useRef<OuvertureNoter["prevu"]>(undefined)
  React.useEffect(() => {
    const { valeur, requete, prevu } = lireNoterOuverture(window.location.search)
    if (requete === null) return
    prevuANoter.current = prevu
    setCibleANoter(valeur)
    updateDashboardSearchParams(requete, "replace")
  }, [])
  React.useEffect(() => {
    // Lots non lus : la demande attend « Actualiser », l'échec est déjà dit.
    if (!cibleANoter || isLoading || !lotsCharges.current) return
    setCibleANoter(null)
    if (!lotChoisi(lots, cibleANoter)) {
      toast({ variant: "destructive", title: "Lot d’arbres introuvable", description: "Il a peut-être été supprimé. Choisissez un arbre ou un lot dans la liste." })
      return
    }
    const prevu = prevuANoter.current
    prevuANoter.current = undefined
    setSaisie((prev) => ({ ...prev, effectifConcerne: null, ...prevu, cible: cibleANoter }))
    setShowDialog(true)
  }, [cibleANoter, isLoading, lots, toast])

  const dataArbre = React.useMemo(() => operationsDeLArbre(data, arbreFiltreId), [data, arbreFiltreId])

  const filteredData = React.useMemo(() => {
    if (filterFait === "fait") return dataArbre.filter((op) => op.fait)
    if (filterFait === "afaire") return dataArbre.filter(resteAFaire)
    if (filterFait === "adecider") return dataArbre.filter(resteADecider)
    return dataArbre
  }, [dataArbre, filterFait])

  // Nom affiché du filtre : la liste des arbres du compte, à défaut une
  // opération chargée de cet arbre. Un arbre introuvable n'a pas de fiche à
  // ouvrir : son libellé reste un texte simple.
  const nomArbreConnu =
    arbreFiltreId === null
      ? null
      : arbres.find((a) => a.id === arbreFiltreId)?.nom ??
        data.find((op) => op.arbreId === arbreFiltreId)?.arbre?.nom ??
        null
  const nomArbreFiltre =
    arbreFiltreId === null
      ? null
      : nomArbreConnu ?? (isLoading ? "…" : `n° ${arbreFiltreId} (introuvable)`)

  const coutAnnee = resumeCoutOperations(dataArbre)

  const [delaiOp, setDelaiOp] = React.useState<OperationDelai | null>(null)
  const [coutOp, setCoutOp] = React.useState<OperationArbre | null>(null)
  const [detailId, setDetailId] = React.useState<number | null>(null)
  const [recolteOp, setRecolteOp] = React.useState<OperationArbre | null>(null)
  // Travail noté sur un autre arbre que celui de la liste : il n'y paraît pas, on propose d'aller le voir.
  const [ailleurs, setAilleurs] = React.useState<{ id: number; nom: string } | null>(null)
  const corriger = React.useCallback((maj: { id: number }) =>
    // Une date corrigée peut changer l'opération d'année : elle quitte alors cette liste.
    setData((prev) => prev.map((o) => (o.id === maj.id ? { ...o, ...maj } : o)).filter((o) => o.id !== maj.id || operationArbreDansAnnee(o, annee))), [annee])

  const basculerFait = React.useCallback(
    async (op: OperationArbre) => {
      // Feedback Marc 2026-05-16 — V2 Bug 2 : la précédente version
      // utilisait `!op.fait` à la fois pour le corps PUT, pour le
      // setData et pour le toast. Si plusieurs clics enchaînés ou un
      // état désynchronisé survenaient, le `op.fait` capturé dans la
      // closure ne reflétait plus l'état réel → "Fait !" affiché mais
      // bouton restant orange. On verrouille désormais la nouvelle
      // valeur (`nextFait`) en lecture d'état au moment du clic, on
      // utilise la réponse serveur comme source de vérité et on
      // corrige aussi l'accent ("Annule" → "Annulé").
      const nextFait = !op.fait
      if (nextFait && !(await confirmerAvantEcheance([op]))) return
      // Bug feedback testeur 2026-05-26 (cmpm70td5) — au passage "fait", on
      // enregistre la date RÉELLE de réalisation (aujourd'hui) au lieu de
      // laisser la date prévue ; à l'annulation, on revient à la date prévue
      // si elle existe. La datePrevue reste inchangée (planification).
      const today = format(new Date(), "yyyy-MM-dd")
      const nextDate = nextFait
        ? today
        : (jourCivilStocke(op.datePrevue) ?? undefined)
      try {
        const res = await fetch(`/api/arbres/operations/${op.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fait: nextFait, ...(nextDate ? { date: nextDate } : {}) }),
        })
        if (!res.ok) {
          const refus = await res.json().catch(() => null)
          toast({ variant: "destructive", title: "Mise à jour refusée", description: refus?.error })
          // L'arbre a été retiré, le lot clos ou le travail supprimé ailleurs : la liste montre l'état du moment.
          if (res.status === 409 || res.status === 404) void fetchData()
          return
        }
        const updated = (await res.json().catch(() => null)) as OperationArbre | null
        // L'arbre et le lot de la réponse sont réduits : la ligne garde les siens.
        const suivante: OperationArbre = { ...op, ...(updated ?? {}), arbre: op.arbre, lotArbres: op.lotArbres, fait: updated?.fait ?? nextFait }
        // Le travail de récolte est noté ; le poids, lui, reste à saisir.
        if (suivante.fait && suivante.type === "recolte") setRecolteOp(suivante)
        // Traitement coché « fait » sans délai : on le demande sur place.
        if (suivante.fait && delaiTraitementASaisir(suivante)) setDelaiOp(suivante)
        // QA 2026-10-19 — réalisée aujourd'hui, une opération prévue une autre
        // année change d'exercice : elle quitte la liste, et on le dit.
        const anneeSuivante = anneeOperationArbre(suivante)
        setData((prev) =>
          prev
            .map((o) => (o.id === op.id ? suivante : o))
            .filter((o) => o.id !== op.id || operationArbreDansAnnee(o, annee))
        )
        toast({
          title: nextFait ? "Fait !" : "Annulé",
          description:
            anneeSuivante !== null && anneeSuivante !== annee
              ? `Opération désormais rangée en ${anneeSuivante} : choisissez cette année pour la retrouver.`
              : undefined,
        })
      } catch {
        toast({ variant: "destructive", title: "Erreur" })
      }
    },
    [toast, annee, fetchData]
  )
  // Traitement prévu sur un lot : le registre se remplit avant de cocher.
  const { demander: demanderRegistre, dialogue: traitementFait } = useTraitementLotFait<OperationArbre>((op) => void basculerFait(op))
  const handleToggleFait = React.useCallback((op: OperationArbre) => {
    if (estTraitementDeLotPrevu(op)) demanderRegistre(op)
    else void basculerFait(op)
  }, [basculerFait, demanderRegistre])

  const columns = React.useMemo(() => createColumns(handleToggleFait, setDelaiOp, setCoutOp, setRecolteOp, devise, peutEcrire), [handleToggleFait, devise, peutEcrire])

  const resetForm = () => {
    setSaisie(saisieOperationVierge(todayLocalISO()))
    setOpWeather(EMPTY_WEATHER)
    setOpMateriel([])
    setDetailsOuverts(false)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return
    const submitted = new FormData(e.currentTarget as HTMLFormElement)
    // Certains agents/navigateurs remplissent input[type=date] juste avant le
    // submit sans déclencher l'état React. Le DOM soumis est la source finale.
    // QA cmsnnybbg — l'arbre affiché dans le champ gagne sur l'état React.
    // QA cmv2r0t6a — sûr depuis le <select> natif : sans choix, l'option vide
    // (désactivée, donc absente du FormData) laisse l'état vide, et la garde
    // ci-dessous refuse au lieu d'envoyer le premier arbre de la liste.
    const lu = (champ: string, etat: string) => String(submitted.get(champ) || "").trim() || etat
    const envoyee: SaisieOperation = {
      ...saisie,
      cible: lu("arbreId", saisie.cible),
      type: lu("type", saisie.type),
      date: lu("date", saisie.date),
      datePrevue: lu("datePrevue", saisie.datePrevue),
    }
    const faite = envoyee.mode === "realisee"
    const cible = lireValeurCible(envoyee.cible)

    // Famille C — au lieu d'un bouton grisé muet, on valide explicitement
    // l'arbre requis avec un message clair.
    if (!cible) {
      toast({ title: lots.length > 0 ? "Sélectionnez un arbre ou un lot" : "Sélectionnez un arbre", variant: "destructive" })
      document.getElementById("operation-arbre")?.focus()
      return
    }
    if (!faite && !envoyee.datePrevue) {
      toast({
        title: "Date prévue requise",
        description: "Une opération à faire doit avoir une date de planification.",
        variant: "destructive",
      })
      return
    }
    if (faite && !envoyee.date) {
      toast({ title: "Date de réalisation requise", variant: "destructive" })
      return
    }
    if (faite && envoyee.date > todayLocalISO()) {
      toast({ title: "Date à corriger", description: MESSAGE_REALISEE_FUTURE, variant: "destructive" })
      return
    }
    const lectureCout = lireCoutOperation(envoyee.cout)
    if ("refus" in lectureCout) {
      toast({ title: "Coût à corriger", description: lectureCout.refus, variant: "destructive" })
      return
    }
    setIsSubmitting(true)
    try {
      if (echeanceContradictoire(envoyee, todayLocalISO())) {
        const ok = await confirmDialog(
          `Vous notez cette opération comme déjà réalisée le ${jourLisible(envoyee.date)}, alors que sa date prévue est le ${jourLisible(envoyee.datePrevue)}. Si elle reste à faire, revenez au formulaire et choisissez «\u00a0Planifier\u00a0».`,
          { title: "Déjà réalisée, avant la date prévue\u00a0?", confirmLabel: "Oui, elle est faite", cancelLabel: "Revenir au formulaire", variant: "warning" }
        )
        if (!ok) return
      }
      // Bug feedback testeur 2026-05-26 (cmpmqugqr) — un traitement phyto sans
      // produit/dose rend le registre non conforme (Bio/HVE). On confirme
      // explicitement avant d'enregistrer une fiche incomplète.
      if (envoyee.type === "traitement" && (!envoyee.produit.trim() || !envoyee.quantite.trim())) {
        const ok = await confirmDialog(
          "Traitement sans produit et/ou dose : la fiche sera incomplète et non conforme au registre phytosanitaire (Bio/HVE). Enregistrer quand même ?",
          { title: "Traitement incomplet", confirmLabel: "Enregistrer quand même", variant: "warning" }
        )
        if (!ok) return
      }
      const corps = corpsNouvelleOperation(envoyee, cible, lectureCout.cout ?? null, { meteo: opWeather, materiel: opMateriel })
      const res = await fetch("/api/arbres/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corps),
      })

      if (res.ok) {
        // QA 2026-10-19 — une opération d'une autre année que celle affichée
        // n'apparaît pas dans la liste : le dire plutôt que la laisser « disparaître ».
        const anneeCreee = anneeOperationArbre({ fait: corps.fait, date: corps.date || null, datePrevue: corps.datePrevue })
        setShowDialog(false)
        resetForm()
        const autre = arbreFiltreId !== null && cible.arbreId !== arbreFiltreId ? arbres.find((a) => a.id === cible.arbreId) : undefined
        setAilleurs(autre ? { id: autre.id, nom: autre.nom } : null)
        toast({
          title: faite ? "Opération enregistrée" : `Opération planifiée le ${jourLisible(envoyee.datePrevue)}`,
          description:
            anneeCreee !== null && anneeCreee !== annee
              ? `Rangée en ${anneeCreee} : choisissez cette année dans le sélecteur pour la voir.`
              : undefined,
        })
        fetchData()
      } else {
        const data = await res.json().catch(() => ({}))
        toast({ title: "Échec de l'enregistrement", description: data.error || `Erreur ${res.status}`, variant: "destructive" })
      }
    } catch {
      toast({ title: "Erreur", variant: "destructive" })
    } finally {
      setIsSubmitting(false)
    }
  }

  const realisee = saisie.mode === "realisee"
  const lot = lotChoisi(lots, saisie.cible)
  const cibleSaison = lot ?? arbres.find((a) => String(a.id) === saisie.cible)
  const dateSaison = dateDeReference(saisie)
  const alerteSaison = cibleSaison && dateSaison ? checkOperationSaison(cibleSaison.espece, saisie.type, dateSaison, cibleSaison.variete) : null
  const mesuresSaisies = { meteo: Object.values(opWeather).some((v) => v !== null), materiel: opMateriel.length > 0 }
  const remplis = detailsRemplis(saisie, mesuresSaisies)
  const ecartes = saisieEcartee(saisie, mesuresSaisies)

  // Champ principal quand on planifie, simple rappel dans les détails sinon.
  const champDatePrevue = (principal: boolean) => (
    <div>
      <Label htmlFor="operation-date-prevue">{principal ? "Date prévue *" : "Date prévue au départ"}</Label>
      <Input id="operation-date-prevue"
        name="datePrevue"
        type="date"
        required={principal}
        value={saisie.datePrevue}
        onChange={(e) => noter({ datePrevue: e.target.value })}
        onBlur={(e) => { if (e.target.value) noter({ datePrevue: e.target.value }) }}
      />
    </div>
  )

  const champsProduit = (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
      <div className="col-span-2 sm:col-span-1">
        <Label htmlFor="operation-produit-utilise">{realisee ? "Produit utilisé" : "Produit prévu"}</Label>
        <Input id="operation-produit-utilise"
          value={saisie.produit}
          onChange={(e) => noter({ produit: e.target.value })}
          placeholder={saisie.type === "fertilisation" ? "Ex. : compost" : saisie.type === "greffe" ? "Ex. : mastic à greffer" : "Ex. : bouillie bordelaise"}
        />
      </div>
      <div>
        <Label htmlFor="operation-quantite">Quantité</Label>
        <ChampNombre id="operation-quantite"
          step="0.1"
          value={saisie.quantite}
          onChange={(e) => noter({ quantite: e.target.value })}
        />
      </div>
      <div>
        <Label htmlFor="operation-unite">Unité</Label>
        <Input id="operation-unite"
          value={saisie.unite}
          onChange={(e) => noter({ unite: e.target.value })}
          placeholder="L, kg, g"
        />
      </div>
    </div>
  )

  return (
    <div className="space-y-4">
      <DelaiTraitementDialog
        operation={delaiOp}
        onClose={() => setDelaiOp(null)}
        onSaved={(maj) => setData((prev) => prev.map((o) => (o.id === maj.id ? { ...o, ...maj } : o)))}
      />
      {traitementFait}
      <CoutOperationDialog
        operation={coutOp}
        symbole={symbole}
        onClose={() => setCoutOp(null)}
        onSaved={(maj) => setData((prev) => prev.map((o) => (o.id === maj.id ? { ...o, ...maj } : o)))}
      />
      <DetailOperationDialog
        operation={data.find((o) => o.id === detailId) ?? null}
        symbole={symbole}
        montant={formatMontant}
        onClose={() => setDetailId(null)}
        onSaved={corriger}
        onDeleted={(id) => { setDetailId(null); setData((prev) => prev.filter((o) => o.id !== id)) }}
        onPerimee={() => void fetchData()}
      />
      <ApresRecolteDialog
        operation={recolteOp}
        onClose={() => setRecolteOp(null)}
        onChange={(recoltes) => recolteOp && corriger({ id: recolteOp.id, recoltes } as { id: number })}
      />
      <ListesNonLues listes={{ nonLues: ciblesNonLues, enCours: isLoading, reessayer: () => void fetchData() }} suite="" />
      {/* Stats cout de l'année (QA 2026-10-19 : suit le sélecteur d'année) */}
      {!echec && <Card>
        <CardContent className="pt-4 pb-3">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              Coût des opérations {annee}
              {nomArbreFiltre !== null ? ` pour ${nomArbreFiltre}` : ""}
            </p>
            <p className="text-xl font-bold" data-testid="cout-operations-annee">{formatMontant(coutAnnee.total)}</p>
          </div>
          {coutAnnee.prevu > 0 && (
            <p className="text-xs text-muted-foreground text-right">
              dont {formatMontant(coutAnnee.realise)} réalisés et {formatMontant(coutAnnee.prevu)} prévus
            </p>
          )}
          <p className="mt-1 text-xs text-muted-foreground">
            Année {annee} : opérations réalisées en {annee}, et opérations à faire prévues en {annee}.
            Une opération à faire d&apos;une autre année reste rangée sous son année ; le Calendrier
            regroupe tout ce qui reste à faire.
          </p>
        </CardContent>
      </Card>}

      {/* Filtres */}
      <Tabs value={filterFait} onValueChange={setFilterFait}>
        <TabsList className="flex-wrap h-auto gap-1">
          {/* QA cmswxt8a8 — sous 640 px, le libellé était masqué sans aucun
              équivalent accessible : trois icônes ambiguës (clé, liste, coche)
              pour « Toutes / À faire / Réalisées ». Les trois libellés tiennent
              largement dans 375 px, on les garde ; l'aria-label couvre les
              lecteurs d'écran et l'affichage compact éventuel. */}
          {FILTER_STATES.map(({ value, label, icon: Icon }) => (
            <TabsTrigger
              key={value}
              value={value}
              aria-label={label}
              title={label}
              className="flex items-center gap-1 text-xs sm:text-sm"
            >
              <Icon className="h-4 w-4 shrink-0" />
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {arbreFiltreId !== null && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-md border border-lime-200 bg-lime-50 px-3 py-2 text-sm"
          data-testid="filtre-arbre-operations"
        >
          <span>
            Opérations de l&apos;arbre{" "}
            {nomArbreConnu !== null ? (
              <Link href={`/verger/${arbreFiltreId}`} className="font-medium text-lime-800 underline">
                {nomArbreConnu}
              </Link>
            ) : (
              <span className="font-medium">{nomArbreFiltre}</span>
            )}{" "}
            en {annee}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2"
            onClick={() => { setArbreFiltreId(null); setAilleurs(null) }}
            title="Retirer le filtre sur l'arbre"
          >
            <X className="h-3.5 w-3.5 mr-1" />
            Tous les arbres
          </Button>
        </div>
      )}

      {ailleurs && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-md border border-lin bg-papier px-3 py-2 text-sm">
          <span className="min-w-0 break-words">Travail noté sur « {ailleurs.nom} », pas sur l’arbre de cette liste.</span>
          <Button variant="outline" size="sm" className={`${BOUTON_NOM_LONG} min-h-11`} onClick={() => { setArbreFiltreId(ailleurs.id); setAilleurs(null) }}>
            Voir l’historique de {ailleurs.nom}
          </Button>
        </div>
      )}

      {echec && !isLoading ? <EchecChargement message={`Les opérations de ${annee} n’ont pas pu être chargées.`} onReessayer={() => void fetchData()} /> : <DataTable
        columns={columns}
        data={filteredData}
        onRowClick={(op) => setDetailId(op.id)}
        renderCarte={(op) => <CarteOperation op={op} peutEcrire={peutEcrire} onOuvrir={(o) => setDetailId(o.id)} onToggleFait={handleToggleFait} />}
        isLoading={isLoading}
        showPagination={true}
        pageSize={50}
        // Le brouillon revient, sans l'arbre ni le lot : une fenêtre fermée puis
        // rouverte ne note pas un travail sur le lot précédent. Venu de la fiche
        // d'un arbre vivant, c'est lui qui est choisi.
        onAdd={() => {
          noter({ cible: arbres.some((a) => a.id === arbreFiltreId) ? String(arbreFiltreId) : "", effectifConcerne: null })
          setShowDialog(true)
        }}
        onRefresh={fetchData}
        onRowDelete={async (row) => {
          if (!(await confirmDialog("Supprimer cette opération ?"))) return
          try {
            const res = await fetch(avecEtatVu(`/api/arbres/operations/${row.id}`, vueTravail(row)), { method: "DELETE" })
            if (!res.ok) {
              const p = await res.json().catch(() => null)
              toast({ variant: "destructive", title: "Suppression impossible", description: p?.error || "Réessayez dans un instant." })
              // Faite ou chiffrée entre-temps : la liste montre l'état du moment.
              if (res.status === 409 || res.status === 404) void fetchData()
              return
            }
            toast({ title: "Opération supprimée" })
            fetchData()
          } catch {
            toast({ variant: "destructive", title: "Erreur" })
          }
        }}
        searchPlaceholder="Rechercher une opération..."
        emptyMessage={
          arbreFiltreId !== null ? `Aucune opération de cet arbre en ${annee}.` : "Aucune opération trouvée."
        }
        tableClassName="min-w-[880px]"
      />}

      {/* Dialog nouvelle operation */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Enregistrer une opération</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Fiche du 2026-12-27 : prévu ou fait se choisit AVANT les dates.
                La case « Opération réalisée », cochée d'office sous le coût,
                enregistrait faite une greffe dont on ne notait que l'échéance. */}
            <fieldset>
              <legend className="text-sm font-medium">Cette opération</legend>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                {MODES_OPERATION.map((mode) => {
                  const choisi = saisie.mode === mode.valeur
                  return (
                    <label
                      key={mode.valeur}
                      className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                        choisi ? "border-sauge bg-sauge-doux font-medium text-encre" : "border-lin bg-craie text-ardoise hover:bg-papier"
                      }`}
                    >
                      <input
                        type="radio"
                        name="mode"
                        value={mode.valeur}
                        checked={choisi}
                        onChange={() => noter({ mode: mode.valeur })}
                        className="size-4 shrink-0 accent-sauge"
                      />
                      {mode.libelle}
                    </label>
                  )
                })}
              </div>
              <p role="status" className={ecartes.length > 0 ? "mt-1.5 text-xs text-amber-800" : "sr-only"}>
                {ecartes.length > 0 && `Non gardé pour une opération à venir : ${ecartes.join(", ")}.`}
              </p>
            </fieldset>
            {/* Une colonne : le nom de l'arbre prend toute la largeur. */}
            <div className="grid grid-cols-1 gap-4">
              <div>
                <Label htmlFor="operation-arbre">{lots.length > 0 ? "Arbre ou lot *" : "Arbre *"}</Label>
                {/* QA cmv2r0t6a — <select> natif avec une option vide : le
                    select caché du Select Radix n'en avait pas tant que rien
                    n'était choisi, le navigateur y sélectionnait donc le
                    premier arbre, que la relecture FormData envoyait. */}
                <SelectNatif
                  id="operation-arbre"
                  name="arbreId"
                  value={saisie.cible}
                  onChange={(e) => noter({ cible: e.target.value, effectifConcerne: null })}
                >
                  <option value="" disabled>
                    {lots.length > 0 ? "— Sélectionner un arbre ou un lot —" : "— Sélectionner un arbre —"}
                  </option>
                  <OptionsCibles arbres={arbres} lots={lots} valeur={saisie.cible} />
                </SelectNatif>
                <ArbreChoisi arbres={arbres} valeur={saisie.cible} />
              </div>
              <div>
                <Label htmlFor="operation-type">Type *</Label>
                {/* Même motif que l'arbre (cmv2r0t6a) : le type, relu dans le
                    FormData à l'envoi, passe en <select> natif. */}
                <SelectNatif
                  id="operation-type"
                  name="type"
                  value={saisie.type}
                  onChange={(e) => noter({ type: e.target.value })}
                >
                  {/* Un type hors liste (ligne ancienne) reste affiché tel
                      quel : un <select> natif retomberait sur « Taille » et le
                      renverrait à l'enregistrement. */}
                  {saisie.type && !TYPES_OPERATIONS.some((t) => t.value === saisie.type) && (
                    <option value={saisie.type}>{saisie.type}</option>
                  )}
                  {TYPES_OPERATIONS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </SelectNatif>
              </div>
            </div>
            {lot && (
              <PrecisionLot
                lot={lot}
                valeur={saisie.effectifConcerne}
                onChange={(effectifConcerne) => noter({ effectifConcerne })}
                aide="Temps, coût et produit se notent une seule fois, pour l’ensemble : rien n’est multiplié par le nombre d’arbres."
              />
            )}
            {realisee ? (
              <div>
                <Label htmlFor="operation-date-realisation">Date de réalisation *</Label>
                <Input id="operation-date-realisation"
                  name="date"
                  type="date"
                  required
                  max={todayLocalISO()}
                  value={saisie.date}
                  onChange={(e) => noter({ date: e.target.value })}
                  onBlur={(e) => {
                    // Un remplissage programmatique (agent, autofill) pose la
                    // valeur DOM sans onChange : on resynchronise l'état pour
                    // que le prochain re-render ne l'efface pas (cmsoaxmok).
                    if (e.target.value) noter({ date: e.target.value })
                  }}
                />
              </div>
            ) : (
              champDatePrevue(true)
            )}
            {/* Alerte agronomique hors-saison (cmpmqshr3, cmpm719ks) — non
                bloquante, basée sur le calendrier d'entretien par espèce. Elle
                lit l'échéance quand on planifie (QA cmsqn4nmi). */}
            {alerteSaison && (
              <div
                className={`flex items-start gap-2 rounded-md border p-2 text-xs ${
                  alerteSaison.niveau === "alerte"
                    ? "border-red-300 bg-red-50 text-red-700"
                    : "border-amber-300 bg-amber-50 text-amber-800"
                }`}
              >
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{alerteSaison.message}</span>
              </div>
            )}
            <div>
              <Label htmlFor="operation-description">Description</Label>
              <Input id="operation-description"
                value={saisie.description}
                placeholder={EXEMPLE_DESCRIPTION[saisie.type]}
                onChange={(e) => noter({ description: e.target.value })}
              />
            </div>
            {gesteAvecProduit(saisie.type) && champsProduit}

            {/* Lot dar-cadre-legal-blocage : un traitement saisi ici entre au
                contrôle du délai avant récolte. Sans délai ni nature, le
                produit est présumé sous AMM (3 jours, arrêté du 4 mai 2017). */}
            {saisie.type === "traitement" && (
              <>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="operation-nature-produit">Nature du produit</Label>
                    <SelectNatif
                      id="operation-nature-produit"
                      value={saisie.natureProduit}
                      onChange={(e) => noter({ natureProduit: e.target.value })}
                    >
                      <option value="">Non précisée</option>
                      {NATURES_PRODUIT_DECLAREES.map((nature) => (
                        <option key={nature} value={nature}>
                          {LIBELLES_NATURE_PRODUIT[nature]}
                        </option>
                      ))}
                    </SelectNatif>
                  </div>
                  <div>
                    <Label htmlFor="operation-dar">Délai avant récolte (jours)</Label>
                    <ChampNombre entier
                      id="operation-dar"
                      min="0"
                      step="1"
                      value={saisie.dar}
                      onChange={(e) => noter({ dar: e.target.value })}
                      placeholder="Lu sur l’étiquette"
                    />
                  </div>
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    Sans délai renseigné, un produit avec AMM bloque la mise en vente des fruits récoltés
                    dans les 3 jours suivant le traitement (arrêté du 4 mai 2017, art. 3). Pour une substance
                    de base, le délai dépend de ses conditions d’approbation.
                  </p>
                </div>
                {/* DEV3 #6 — Si type = Traitement, redirige vers le formulaire phyto complet */}
                <div className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs">
                  <p className="font-semibold text-amber-800 mb-1">Traitement phytosanitaire</p>
                  <p className="text-amber-800">
                    Pour saisir un traitement phytosanitaire complet (Certiphyto, ZNT, EPI),
                    utilisez plutôt l&apos;onglet <strong>Santé &amp; Phyto</strong> qui ouvre le
                    formulaire conforme à l&apos;arrêté du 4 mai 2017 modifié.
                  </p>
                  {lot && realisee && (
                    <Button type="button" variant="outline" size="sm" className="mt-2 h-auto min-h-11 whitespace-normal"
                      onClick={() => updateDashboardSearchParams(requeteNoterSurLot(window.location.search, "sante", lot.id, traitementPourRegistre(saisie, saisie.date || todayLocalISO())), "push")}>
                      Continuer dans ce formulaire pour {lot.nom}
                    </Button>
                  )}
                  {lot && realisee && (saisie.cout || saisie.tempsHeures || detailsOuverts) && (
                    <p className="mt-1 text-amber-800">Le coût, le temps et la météo notés ici n’y sont pas repris.</p>
                  )}
                </div>
              </>
            )}

            <div className={realisee ? "grid grid-cols-2 gap-4" : undefined}>
              {realisee && (
                <div>
                  <Label htmlFor="operation-temps-de-travail">Temps de travail (h)</Label>
                  <ChampNombre id="operation-temps-de-travail"
                    step="any"
                    min="0"
                    value={saisie.tempsHeures}
                    onChange={(e) => noter({ tempsHeures: e.target.value })}
                    placeholder="2,5"
                  />
                </div>
              )}
              <div>
                <Label htmlFor="operation-cout">{realisee ? "Coût" : "Coût prévu"} ({symbole})</Label>
                <ChampNombre
                  id="operation-cout"
                  step="0.01"
                  min="0"
                  value={saisie.cout}
                  onChange={(e) => noter({ cout: e.target.value })}
                  aria-describedby={[!realisee && "operation-cout-prevu", saisie.type !== "traitement" && "operation-cout-aide"].filter(Boolean).join(" ") || undefined}
                />
              </div>
            </div>
            {!realisee && <p id="operation-cout-prevu" className="!mt-1.5 text-xs text-muted-foreground">Prévision : la dépense s’enregistre seulement quand l’opération est faite.</p>}
            {saisie.type !== "traitement" && <p id="operation-cout-aide" className="!mt-1.5 text-xs text-muted-foreground">{AIDE_COUT_TRAVAIL}</p>}

            {/* Replié, jamais muet : le titre nomme ce qui est rempli dedans. */}
            <details
              className="rounded-md border border-input"
              open={detailsOuverts}
              onToggle={(e) => setDetailsOuverts(e.currentTarget.open)}
              // Une valeur refusée dans un repli fermé bloquerait l'envoi sans rien montrer.
              onInvalidCapture={() => setDetailsOuverts(true)}
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md px-3 py-2 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-sauge [&::-webkit-details-marker]:hidden">
                <ChevronRight className={`h-4 w-4 shrink-0 ${detailsOuverts ? "rotate-90" : ""}`} aria-hidden="true" />
                <span>
                  Détails facultatifs
                  {remplis.length > 0 && <span className="font-normal text-muted-foreground"> : {remplis.join(", ")}</span>}
                </span>
              </summary>
              <div className="space-y-4 px-3 pb-3 pt-1">
                {realisee && champDatePrevue(false)}
                {!gesteAvecProduit(saisie.type) && champsProduit}
                <div>
                  <Label htmlFor="operation-operateur">Opérateur</Label>
                  <Input id="operation-operateur"
                    value={saisie.operateur}
                    onChange={(e) => noter({ operateur: e.target.value })}
                    placeholder="Nom de l'opérateur"
                  />
                </div>
                {realisee && (
                  <>
                    {/* DEV3 #6 — Bloc Météo (composant partagé avec registre phyto) */}
                    <WeatherFieldset value={opWeather} onChange={setOpWeather} legend="Météo de l'opération" />
                    {/* DEV3 #6 — Matériel utilisé (multi-select libre) */}
                    <MaterielFieldset value={opMateriel} onChange={setOpMateriel} />
                  </>
                )}
                <div>
                  <Label htmlFor="operation-notes">Notes</Label>
                  {/* Plusieurs lignes : sur une seule, le navigateur collait les mentions
                      du traitement, que le registre ne retrouvait plus. */}
                  <Textarea id="operation-notes" rows={3}
                    value={saisie.notes}
                    onChange={(e) => noter({ notes: e.target.value })}
                  />
                </div>
              </div>
            </details>
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Enregistrement…" : realisee ? "Enregistrer l’opération faite" : "Planifier l’opération"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
