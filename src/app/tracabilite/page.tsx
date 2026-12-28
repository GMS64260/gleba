"use client"

import { useDevise } from "@/hooks/use-devise"
import { formatMontantDevise, formatNombre } from "@/lib/format-utils"

/**
 * Page Traçabilité reglementaire
 * Registre phytosanitaire, Registre de culture, Résumé sanitaire
 */

import { LotsBloques } from "@/components/blocage/LotsBloques"
import { LieuTraitementRegistre } from "@/components/tracabilite/LieuTraitementRegistre"
import * as React from "react"
import { messageErreurReponse } from "@/lib/api-erreur"
import { flushSync } from "react-dom"
import { getAvailableYears } from "@/components/year-selector"
import { useSession } from "next-auth/react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { AppHeader } from "@/components/shell/AppHeader"
import { ErreurChargementPlanification } from "@/components/maraichage/SelecteurAnneePlanification"
import { libelleTypeIntervention } from "@/lib/interventions/types"
import { libelleTypeSoin, optionsFiltreTypeSoin } from "@/lib/elevage/types-soin"
import {
  REGISTRE_PAR_DEFAUT,
  lireEtatTracabilite,
  urlTracabilite,
  type EtatTracabilite,
  type RegistreTracabilite,
} from "@/lib/tracabilite/registre-url"
import {
  Bird,
  FileText,
  Shield,
  Leaf,
  Printer,
  Filter,
  ChevronDown,
  ChevronRight,
  AlertCircle,
} from "lucide-react"


// ============================================================
// TYPES
// ============================================================

interface PhytoEntry {
  id: number
  date: string
  culture: string
  espece: string
  parcelle: string
  localisation: string
  // Contexte figé au jour du traitement (CR-PHY-03), restitué comme à l'export.
  localisationReglementaire?: string | null
  conduiteBio?: boolean | null
  contexteFige?: boolean
  nuisibleCible: string | null
  produit: string | null
  numAMM: string | null
  doseAppliquee: number | null
  uniteDose: string | null
  surfaceTraitee: number | null
  dar: number | null
  darAConfirmer?: boolean
  delaiReentree: number | null
  zntDistanceM: number | null
  zntRespectee: boolean | null
  conditionsMeteo: string | null
  applicateur: string
  intrantNumLot: string | null
  notes: string | null
  description: string | null
  champsManquants: string[]
  complet: boolean
}

interface PhytoData {
  registre: PhytoEntry[]
  stats: {
    totalTraitements: number
    produitsUtilises: string[]
    nbProduitsDistincts: number
    surfaceTotalTraitee: number
    nbIncomplets: number
    periodeDebut: string | null
    periodeFin: string | null
  }
}

interface CultureEntry {
  id: number
  identification: {
    espece: string
    famille: string | null
    variete: string | null
    bio: boolean
    planche: string | null
    surface: number | null
    ilot: string | null
    typePlanche: string | null
  }
  dates: {
    semis: string | null
    plantation: string | null
    premiereRecolte: string | null
    derniereRecolte: string | null
  }
  avancement: {
    semisFait: boolean
    plantationFaite: boolean
    recolteFaite: boolean
    terminee: string | null
  }
  recoltes: {
    id: number
    date: string
    quantite: number
    statut: string
    prixKg: number | null
    prixTotal: number | null
    notes: string | null
  }[]
  totalRecolte: number
  /** « 12 kg + 360 tiges » : total ventilé par unité, à afficher tel quel. */
  totalRecolteTexte?: string
  interventions: {
    id: number
    date: string
    type: string
    description: string | null
    dureeMinutes: number | null
    notes: string | null
  }[]
  fertilisations: {
    id: number
    date: string
    fertilisant: string
    type: string | null
    quantite: number
    npk: string
    notes: string | null
  }[]
  traitementsPhyto: {
    id: number
    date: string
    produit: string | null
    numAMM: string | null
    dose: number | null
    uniteDose: string | null
    surface: number | null
    dar: number | null
    cible: string | null
    meteo: string | null
  }[]
  chronologie: {
    date: string
    type: string
    description: string
    precision?: string
    details?: Record<string, unknown>
  }[]
  notes: string | null
}

interface CultureData {
  registre: CultureEntry[]
  parEspece: Record<string, CultureEntry[]>
  stats: {
    totalCultures: number
    nbEspeces: number
    totalRecoltes: number
    totalRecoltesTexte?: string
    totalInterventions: number
  }
}

interface SanitaireEntry {
  id: number
  date: string
  animalLot: string
  espece: string
  animalId: number | null
  lotId: number | null
  type: string
  typeLabel: string
  description: string | null
  produit: string | null
  quantite: number | null
  unite: string | null
  cout: number | null
  veterinaire: string | null
  datePrevue: string | null
  fait: boolean
  notes: string | null
  /** Animaux du lot traités, figé au jour du soin (null : inconnu). */
  effectifTraite?: number | null
}

interface SanitaireData {
  carnet: SanitaireEntry[]
  meta?: {
    avertissement?: string
    dossierComplet?: { libelle: string; url: string }
  }
  stats: {
    totalSoins: number
    parType: Record<string, number>
    nbAnimauxOuLots: number
    coutTotal: number
    periodeDebut: string | null
    periodeFin: string | null
  }
}

interface RegistreElevageEntry {
  date: string
  type: 'entree' | 'sortie' | 'naissance' | 'deces' | 'soin'
  animal: string
  espece: string
  identifiant: string
  detail: string
  lot: string
}

interface RegistreElevageData {
  annee: number
  ferme: { nom: string; siret: string; adresse: string }
  entries: RegistreElevageEntry[]
  stats: {
    totalEntrees: number
    totalSorties: number
    totalNaissances: number
    totalDeces: number
    totalSoins: number
  }
}

// ============================================================
// TABS
// ============================================================

// `id` = valeur du paramètre d'URL `registre` (`src/lib/tracabilite/registre-url.ts`).
const TABS: readonly { id: RegistreTracabilite; label: string; icon: typeof Shield; shortLabel: string }[] = [
  { id: "phyto", label: "Registre phytosanitaire", icon: Shield, shortLabel: "Phyto" },
  { id: "culture", label: "Registre de culture", icon: Leaf, shortLabel: "Cultures" },
  // C10 (2026-11-13) : résumé des soins, pas le dossier de contrôle.
  { id: "sanitaire", label: "Résumé sanitaire", icon: Bird, shortLabel: "Sanitaire" },
  { id: "elevage", label: "Registre d'élevage", icon: FileText, shortLabel: "Élevage" },
]

type TabId = RegistreTracabilite

// QA Camille 2026-05-15 — bonus : plage factorisée [N+1 … N-4]
const currentYearNow = new Date().getFullYear()
const availableYears = getAvailableYears()

// ============================================================
// HELPERS
// ============================================================

// Audit fuseaux 2026-07 (#72) : les dates d'événements des registres sont des
// dates « jour seul » stockées à minuit UTC. On les formate en UTC pour éviter
// le décalage d'un jour en Outre-mer (offset négatif) et rester cohérent avec
// l'agrégation serveur (toISOString().slice(0,10)) et l'export PDF.
// Le Registre de culture reçoit déjà des jours civils « AAAA-MM-JJ »
// (`jourCivilStocke`, ticket cmvnulry1) : lus minuit UTC, ils gardent leur jour.
function formatDate(iso: string | null): string {
  if (!iso) return "-"
  return new Date(iso).toLocaleDateString("fr-FR", {
    timeZone: "UTC",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  })
}

function formatDateShort(iso: string | null): string {
  if (!iso) return "-"
  return new Date(iso).toLocaleDateString("fr-FR", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
  })
}

// ============================================================
// CHRONOLOGY TYPE COLORS
// ============================================================

const TYPE_COLORS: Record<string, { bg: string; border: string; text: string; dot: string }> = {
  semis: { bg: "bg-amber-50", border: "border-amber-300", text: "text-amber-700", dot: "bg-amber-500" },
  plantation: { bg: "bg-green-50", border: "border-green-300", text: "text-green-700", dot: "bg-green-500" },
  recolte: { bg: "bg-emerald-50", border: "border-emerald-300", text: "text-emerald-700", dot: "bg-emerald-500" },
  sortie: { bg: "bg-orange-50", border: "border-orange-300", text: "text-orange-700", dot: "bg-orange-500" },
  fertilisation: { bg: "bg-cyan-50", border: "border-cyan-300", text: "text-cyan-700", dot: "bg-cyan-500" },
  traitement_phyto: { bg: "bg-red-50", border: "border-red-300", text: "text-red-700", dot: "bg-red-500" },
  desherbage: { bg: "bg-lime-50", border: "border-lime-300", text: "text-lime-700", dot: "bg-lime-500" },
  binage: { bg: "bg-orange-50", border: "border-orange-300", text: "text-orange-700", dot: "bg-orange-500" },
  paillage: { bg: "bg-yellow-50", border: "border-yellow-300", text: "text-yellow-700", dot: "bg-yellow-500" },
  arrosage: { bg: "bg-blue-50", border: "border-blue-300", text: "text-blue-700", dot: "bg-blue-500" },
  taille: { bg: "bg-purple-50", border: "border-purple-300", text: "text-purple-700", dot: "bg-purple-500" },
}

function getTypeStyle(type: string) {
  return TYPE_COLORS[type] || { bg: "bg-slate-50", border: "border-slate-300", text: "text-slate-700", dot: "bg-slate-500" }
}


// ============================================================
// MAIN PAGE
// ============================================================

export default function TraçabilitéPage() {
  return (
    <React.Suspense fallback={null}>
      <TraçabilitéContent />
    </React.Suspense>
  )
}

function TraçabilitéContent() {
  const { data: session } = useSession()
  const [activeTab, setActiveTab] = React.useState<TabId>(REGISTRE_PAR_DEFAUT)
  const [refusRegistre, setRefusRegistre] = React.useState<string | null>(null)
  // Lecture en échec : dite à l'écran, jamais montrée comme un registre vide.
  const [lectureEchouee, setLectureEchouee] = React.useState(false)
  const [essai, setEssai] = React.useState(0)
  const [selectedYear, setSelectedYear] = React.useState(currentYearNow)
  // Ticket QA cmvntzwng — registre et année vivent dans l'URL
  // (`?registre=culture&annee=2027`) pour survivre à un rechargement ou à un
  // lien partagé. Lus APRÈS le montage : la page est prérendue au build, une
  // lecture de `window.location` au rendu ferait diverger l'hydratation. La
  // première lecture des données attend cette restauration, sinon le registre
  // phytosanitaire de l'année courante se chargeait avant le bon.
  const [etatRestaure, setEtatRestaure] = React.useState(false)
  React.useEffect(() => {
    const etat = lireEtatTracabilite(window.location.search, {
      annees: availableYears,
      anneeParDefaut: currentYearNow,
    })
    setActiveTab(etat.registre)
    setSelectedYear(etat.annee)
    setEtatRestaure(true)
  }, [])
  // Un choix de registre ou d'année réécrit l'URL sans entrée d'historique.
  // API History et état `null` (motif 7) : `router.replace` sur le même chemin
  // est ignoré après préchargement, et avec l'état de Next le routeur
  // réécrirait l'URL sans le paramètre à sa prochaine mise à jour.
  const afficherRegistre = (etat: EtatTracabilite) => {
    setActiveTab(etat.registre)
    setSelectedYear(etat.annee)
    window.history.replaceState(null, "", urlTracabilite(window.location, etat))
  }

  // Data states
  const [phytoData, setPhytoData] = React.useState<PhytoData | null>(null)
  const [cultureData, setCultureData] = React.useState<CultureData | null>(null)
  const [sanitaireData, setSanitaireData] = React.useState<SanitaireData | null>(null)
  const [elevageData, setElevageData] = React.useState<RegistreElevageData | null>(null)
  const [loading, setLoading] = React.useState(true)

  // Filters
  const [sanitaireFilter, setSanitaireFilter] = React.useState<string>("all")

  // Expanded cultures
  const [expandedCultures, setExpandedCultures] = React.useState<Set<number>>(new Set())
  // Bug feedback testeur 2026-05-26 (cmpm732hg) — garde-fou export :
  // si des fiches sont non conformes (N° AMM / dose / DAR manquants),
  // on confirme explicitement avant l'export (registre incomplet =
  // non opposable lors d'un contrôle HVE/AB/DDPP).
  const [pendingExport, setPendingExport] = React.useState<string | null>(null)
  // Date d'édition de l'en-tête imprimé, lue APRÈS le montage : la page est
  // prérendue au build, un `new Date()` au rendu y figeait le jour du build et
  // l'hydratation échouait sur ce texte dès le lendemain (React #418,
  // 2026-10-25). Relue juste avant l'impression, le jour ayant pu changer.
  const [dateEdition, setDateEdition] = React.useState<string | null>(null)
  // À l'impression, toutes les cultures sont dépliées : repliées, elles
  // sortaient sans leur chronologie, donc sans apport ni traitement.
  const [impression, setImpression] = React.useState(false)
  React.useEffect(() => {
    const dater = () => new Date().toLocaleDateString("fr-FR")
    setDateEdition(dater())
    const avantImpression = () => flushSync(() => {
      setDateEdition(dater())
      setImpression(true)
    })
    const apresImpression = () => setImpression(false)
    window.addEventListener("beforeprint", avantImpression)
    window.addEventListener("afterprint", apresImpression)
    return () => {
      window.removeEventListener("beforeprint", avantImpression)
      window.removeEventListener("afterprint", apresImpression)
    }
  }, [])

  const handlePhytoExport = React.useCallback(
    (format: "pdf" | "csv") => {
      const url = `/api/registre-phyto/export?from=${selectedYear}-01-01&to=${selectedYear}-12-31&format=${format}`
      if ((phytoData?.stats.nbIncomplets ?? 0) > 0) {
        setPendingExport(url)
      } else {
        window.open(url, "_blank", "noopener,noreferrer")
      }
    },
    [selectedYear, phytoData]
  )

  // Fetch data when tab or year changes
  React.useEffect(() => {
    if (!session?.user || !etatRestaure) return

    // Registre d'un module fermé au membre connecté (élevage, culture) : la
    // route répond 403 ; son message s'affiche à la place du registre.
    // Le dernier registre demandé gagne : la réponse lente d'un autre onglet
    // ou d'une autre année ne remplace plus le registre affiché.
    let actif = true
    const refusDe = async (res: Response) => {
      if (res.status !== 403) throw new Error(`HTTP ${res.status}`)
      const message = await messageErreurReponse(res)
      if (actif) setRefusRegistre(message)
    }
    const ranger = async <T,>(res: Response, appliquer: (donnees: T) => void) => {
      if (!res.ok) return refusDe(res)
      const donnees = (await res.json()) as T
      if (actif) appliquer(donnees)
    }
    const fetchData = async () => {
      setLoading(true)
      setRefusRegistre(null)
      setLectureEchouee(false)
      // Le registre de l'onglet demandé est vidé avant la lecture : s'il échoue,
      // celui d'une autre année ne reste pas affiché ni imprimable sous la nouvelle.
      if (activeTab === "phyto") setPhytoData(null)
      else if (activeTab === "culture") setCultureData(null)
      else if (activeTab === "sanitaire") setSanitaireData(null)
      else if (activeTab === "elevage") setElevageData(null)
      try {
        if (activeTab === "phyto") {
          const res = await fetch(`/api/tracabilite/registre-phyto?annee=${selectedYear}`)
          await ranger(res, setPhytoData)
        } else if (activeTab === "culture") {
          const res = await fetch(`/api/tracabilite/registre-culture?annee=${selectedYear}`)
          await ranger(res, setCultureData)
        } else if (activeTab === "sanitaire") {
          const res = await fetch(`/api/tracabilite/carnet-sanitaire?annee=${selectedYear}`)
          await ranger(res, setSanitaireData)
        } else if (activeTab === "elevage") {
          const res = await fetch(`/api/tracabilite/registre-elevage?annee=${selectedYear}`)
          await ranger(res, setElevageData)
        }
      } catch (err) {
        console.error("Erreur chargement tracabilite:", err)
        if (actif) setLectureEchouee(true)
      } finally {
        if (actif) setLoading(false)
      }
    }

    fetchData()
    return () => { actif = false }
  }, [activeTab, selectedYear, session?.user, etatRestaure, essai])

  const toggleCulture = (id: number) => {
    setExpandedCultures((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handlePrint = () => {
    window.print()
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-slate-50 to-slate-50">
      {/* Print header (hidden in screen, shown in print) */}
      <div className="print-header hidden">
        <h1 style={{ fontSize: "16pt", fontWeight: "bold", textAlign: "center", marginBottom: "4pt" }}>
          {activeTab === "phyto" && `Registre Phytosanitaire - Année ${selectedYear}`}
          {activeTab === "culture" && `Registre de Culture - Année ${selectedYear}`}
          {activeTab === "sanitaire" && `Résumé sanitaire de l'élevage - Année ${selectedYear}`}
          {activeTab === "elevage" && `Registre d'Élevage - Année ${selectedYear}`}
        </h1>
        <p style={{ textAlign: "center", fontSize: "10pt", color: "#666", marginBottom: "12pt" }}>
          {dateEdition ? `Document généré le ${dateEdition} - Gleba` : "\u00a0"}
        </p>
        <hr style={{ borderTop: "2px solid #333", marginBottom: "12pt" }} />
      </div>

      {/* ============================================================ */}
      {/* HEADER */}
      {/* ============================================================ */}
      <AppHeader className="no-print" />

      {/* ============================================================ */}
      {/* NAV TABS + YEAR SELECTOR */}
      {/* ============================================================ */}
      <nav className="border-b bg-white sticky top-[var(--app-header-h,61px)] z-40 no-print">
        <div className="container mx-auto px-4 max-w-[1600px]">
          {/* D408 — onglets puis commandes, sur deux lignes dès qu'ils ne tiennent
              pas côte à côte : les boutons d'export sortaient de l'écran du téléphone
              et, sur ordinateur, cachaient le dernier onglet. */}
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            <div className="flex items-center -mb-px overflow-x-auto min-w-0 max-w-full">
              {TABS.map((tab) => {
                const isActive = activeTab === tab.id
                return (
                  <button
                    key={tab.id}
                    onClick={() => afficherRegistre({ registre: tab.id, annee: selectedYear })}
                    className={`flex items-center gap-1.5 px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                      isActive
                        ? "border-indigo-600 text-indigo-700"
                        : "border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300"
                    }`}
                  >
                    <tab.icon className={`h-4 w-4 ${isActive ? "text-indigo-600" : ""}`} />
                    <span className="hidden md:inline">{tab.label}</span>
                    <span className="md:hidden">{tab.shortLabel}</span>
                  </button>
                )
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 py-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handlePrint}
                aria-label="Imprimer / PDF"
                title="Imprimer / PDF"
                className="text-indigo-700 border-indigo-300 hover:bg-indigo-50"
              >
                <Printer className="h-4 w-4 mr-1" aria-hidden="true" />
                <span className="hidden sm:inline">Imprimer / PDF</span>
              </Button>
              {/* PROMPT 11 LOT C — Export PDF / CSV du registre phyto (arrêté du 4 mai 2017 modifié).
                  Fermé tant que le registre n'est pas lu : l'avertissement
                  « registre incomplet » compte ses lignes. */}
              {activeTab === "phyto" && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handlePhytoExport("pdf")}
                    disabled={!phytoData}
                    className="text-emerald-700 border-emerald-300 hover:bg-emerald-50"
                  >
                    <FileText className="h-4 w-4 mr-1" />
                    <span className="hidden sm:inline">Export PDF officiel</span>
                    <span className="sm:hidden">PDF</span>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handlePhytoExport("csv")}
                    disabled={!phytoData}
                    className="text-emerald-700 border-emerald-300 hover:bg-emerald-50"
                  >
                    <FileText className="h-4 w-4 mr-1" />
                    <span className="hidden sm:inline">Export CSV (Excel)</span>
                    <span className="sm:hidden">CSV</span>
                  </Button>
                </>
              )}
              <select
                value={selectedYear}
                onChange={(e) => afficherRegistre({ registre: activeTab, annee: parseInt(e.target.value, 10) })}
                className="h-8 px-2 text-sm border rounded-md bg-white"
              >
                {availableYears.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </nav>

      {/* ============================================================ */}
      {/* CONTENT */}
      {/* ============================================================ */}
      <main className="container mx-auto px-4 py-6 max-w-[1600px] print-content">
        <LotsBloques />
        {refusRegistre ? (
          <p role="alert" className="max-w-prose rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-base leading-7 text-amber-900">
            {refusRegistre}
          </p>
        ) : lectureEchouee ? (
          <ErreurChargementPlanification
            message={`Le registre de ${selectedYear} n’a pas pu être chargé.`}
            onReessayer={() => setEssai((n) => n + 1)}
          />
        ) : (<>
        {activeTab === "phyto" && (
          <PhytoTab data={phytoData} loading={loading} year={selectedYear} />
        )}
        {activeTab === "culture" && (
          <CultureTab
            data={cultureData}
            loading={loading}
            year={selectedYear}
            expandedCultures={expandedCultures}
            toutDeplier={impression}
            toggleCulture={toggleCulture}
          />
        )}
        {activeTab === "sanitaire" && (
          <SanitaireTab
            data={sanitaireData}
            loading={loading}
            year={selectedYear}
            filter={sanitaireFilter}
            setFilter={setSanitaireFilter}
          />
        )}
        {activeTab === "elevage" && (
          <ElevageRegistreTab data={elevageData} loading={loading} year={selectedYear} />
        )}
        </>)}
      </main>

      {/* Garde-fou export registre phyto incomplet (cmpm732hg). */}
      <ConfirmDialog
        open={pendingExport !== null}
        onOpenChange={(o) => !o && setPendingExport(null)}
        title="Registre incomplet — export non conforme"
        description={
          <span>
            {phytoData?.stats.nbIncomplets ?? 0} traitement(s) ont des champs obligatoires
            manquants (N° AMM, dose, surface ou DAR). Un registre incomplet n&apos;est{" "}
            <strong>pas opposable</strong> lors d&apos;un contrôle (HVE, AB, DDPP). Complétez les
            fiches signalées « Non conforme » avant l&apos;export, ou exportez quand même pour un
            usage interne.
          </span>
        }
        confirmLabel="Exporter quand même"
        cancelLabel="Compléter d'abord"
        variant="warning"
        onConfirm={() => {
          if (pendingExport) window.open(pendingExport, "_blank", "noopener,noreferrer")
          setPendingExport(null)
        }}
      />
    </div>
  )
}

// ============================================================
// TAB 1 - REGISTRE PHYTOSANITAIRE
// ============================================================

function PhytoTab({
  data,
  loading,
  year,
}: {
  data: PhytoData | null
  loading: boolean
  year: number
}) {
  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (!data || data.registre.length === 0) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <Shield className="h-12 w-12 mx-auto text-slate-300 mb-4" />
          <p className="text-muted-foreground text-lg">
            Aucun traitement phytosanitaire enregistré pour {year}
          </p>
          <p className="text-sm text-muted-foreground mt-2">
            Les interventions de type &quot;Traitement phyto&quot; apparaîtront ici automatiquement.
          </p>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      {/* Stats summary */}
      <div className="grid grid-cols-2 gap-3 md:gap-4 max-md:[&>*>*]:px-3 max-md:[&>*>*:first-child]:pt-3 max-md:[&>*>*:last-child]:pb-3 max-md:[&_.text-2xl]:text-xl md:grid-cols-4">
        <Card className="bg-gradient-to-br from-indigo-500 to-indigo-600 text-white">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-indigo-100">
              Total traitements
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{data.stats.totalTraitements}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Produits utilisés</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{data.stats.nbProduitsDistincts}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Surface totale traitée</CardTitle>
          </CardHeader>
          <CardContent>
            {/* QA cmswxf83f — la valeur brute sortait l'artefact de la somme de
                flottants (« 1849.8999999999999 m² »). On arrondit et on
                localise, comme partout ailleurs dans l'écran. */}
            <p className="text-2xl font-bold">
              {data.stats.surfaceTotalTraitee > 10000
                ? `${(data.stats.surfaceTotalTraitee / 10000).toLocaleString("fr-FR", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })} ha`
                : `${data.stats.surfaceTotalTraitee.toLocaleString("fr-FR", {
                    maximumFractionDigits: 1,
                  })} m²`}
            </p>
          </CardContent>
        </Card>
        {data.stats.nbIncomplets > 0 && (
          <Card className="border-red-200 bg-red-50">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-red-600 flex items-center gap-1">
                <AlertCircle className="h-4 w-4" />
                Fiches incomplètes
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold text-red-700">{data.stats.nbIncomplets}</p>
              <p className="text-xs text-red-500 mt-1">Champs obligatoires manquants</p>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Table */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-indigo-600" />
            Registre phytosanitaire - {year}
          </CardTitle>
          <CardDescription>
            Période : {data.stats.periodeDebut ? formatDate(data.stats.periodeDebut) : "-"} au{" "}
            {data.stats.periodeFin ? formatDate(data.stats.periodeFin) : "-"}
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-indigo-50">
                <th className="text-left p-2 font-semibold">Date</th>
                <th className="text-left p-2 font-semibold">Culture</th>
                <th className="text-left p-2 font-semibold">Localisation</th>
                <th className="text-left p-2 font-semibold">Nuisible cible</th>
                <th className="text-left p-2 font-semibold">Produit</th>
                <th className="text-left p-2 font-semibold">N. AMM</th>
                <th className="text-left p-2 font-semibold">Dose</th>
                <th className="text-left p-2 font-semibold">Surface</th>
                <th className="text-left p-2 font-semibold">DAR (j)</th>
                <th className="text-left p-2 font-semibold">ZNT</th>
                <th className="text-left p-2 font-semibold">Météo</th>
                <th className="text-left p-2 font-semibold">Applicateur</th>
              </tr>
            </thead>
            <tbody>
              {data.registre.map((entry) => (
                <tr
                  key={entry.id}
                  className={`border-b hover:bg-slate-50 ${!entry.complet ? "bg-red-50/50" : ""}`}
                >
                  <td className="p-2 whitespace-nowrap">
                    {formatDate(entry.date)}
                    {!entry.complet && (
                      <span
                        className="mt-0.5 flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-wide text-red-600"
                        title={`Non conforme — champs obligatoires manquants ou invalides : ${entry.champsManquants.join(", ")}`}
                      >
                        <AlertCircle className="h-3 w-3" />
                        Non conforme
                      </span>
                    )}
                  </td>
                  <td className="p-2">
                    {/* Un traitement saisi sur une planche seule n'a pas de culture :
                        ce n'est « manquant » que si la planche l'est aussi. */}
                    <span className="font-medium">
                      {entry.culture === "Non renseigné" && entry.parcelle !== "Non renseigné" ? "— (planche seule)" : entry.culture}
                    </span>
                    {entry.champsManquants.includes("culture/parcelle") ? <MissingField /> : null}
                  </td>
                  <td className="p-2">
                    <LieuTraitementRegistre entry={entry} />
                  </td>
                  <td className="p-2">
                    {entry.nuisibleCible || <MissingFieldOptional />}
                  </td>
                  {/* Revue cmvgeltj1 — « Manquant » en rouge seulement quand la
                      règle de conformité de la ligne exige le champ (un
                      traitement de biocontrôle du verger n'exige ni AMM ni
                      surface) ; sinon « - ». */}
                  <td className="p-2">
                    {entry.produit ? (
                      <span className="font-medium">{entry.produit}</span>
                    ) : (
                      <ChampAbsent requis={entry.champsManquants.includes("produitPhyto")} />
                    )}
                    {entry.intrantNumLot && (
                      <p className="text-xs text-muted-foreground">Lot {entry.intrantNumLot}</p>
                    )}
                  </td>
                  <td className="p-2">
                    {entry.numAMM ? (
                      <code className="text-xs bg-slate-100 px-1 rounded">{entry.numAMM}</code>
                    ) : (
                      <ChampAbsent requis={entry.champsManquants.includes("numAMM")} />
                    )}
                  </td>
                  <td className="p-2 whitespace-nowrap">
                    {entry.doseAppliquee ? (
                      <>
                        {formatNombre(entry.doseAppliquee, 6)}{" "}
                        {entry.uniteDose || <ChampAbsent requis={entry.champsManquants.includes("uniteDose")} />}
                      </>
                    ) : (
                      <ChampAbsent requis={entry.champsManquants.includes("doseAppliquee")} />
                    )}
                  </td>
                  <td className="p-2 whitespace-nowrap">
                    {entry.surfaceTraitee ? (
                      <>
                        {entry.surfaceTraitee > 10000
                          ? `${(entry.surfaceTraitee / 10000).toLocaleString("fr-FR", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })} ha`
                          : `${entry.surfaceTraitee.toLocaleString("fr-FR", {
                              maximumFractionDigits: 1,
                            })} m²`}
                      </>
                    ) : (
                      <ChampAbsent requis={entry.champsManquants.includes("surfaceTraitee")} />
                    )}
                  </td>
                  <td className="p-2">
                    {entry.dar !== null ? (
                      <span>
                        {entry.dar} j
                        {entry.darAConfirmer && (
                          <span
                            className="ml-1 text-xs text-amber-700"
                            title="Délai repris du catalogue Gleba, non opposable à la vente : vérifiez-le sur l'étiquette et confirmez-le en modifiant le traitement."
                          >
                            indicatif, à confirmer
                          </span>
                        )}
                      </span>
                    ) : (
                      <ChampAbsent requis={entry.champsManquants.includes("dar")} />
                    )}
                  </td>
                  <td className="p-2 whitespace-nowrap">
                    {entry.zntDistanceM !== null ? (
                      <span title={entry.zntRespectee === false ? "ZNT non respectée" : entry.zntRespectee ? "ZNT respectée" : undefined}>
                        {formatNombre(entry.zntDistanceM, 2)} m
                        {entry.zntRespectee === false && (
                          <AlertCircle className="inline h-3 w-3 ml-0.5 text-red-500" />
                        )}
                      </span>
                    ) : (
                      <MissingFieldOptional />
                    )}
                  </td>
                  <td className="p-2 text-xs max-w-[120px] truncate" title={entry.conditionsMeteo || ""}>
                    {entry.conditionsMeteo || <MissingFieldOptional />}
                  </td>
                  <td className="p-2 text-xs">{entry.applicateur}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  )
}

function MissingField() {
  return (
    <span className="inline-flex items-center gap-0.5 text-red-500 text-xs font-medium">
      <AlertCircle className="h-3 w-3" />
      Manquant
    </span>
  )
}

function MissingFieldOptional() {
  return <span className="text-slate-400 text-xs">-</span>
}

/** Champ vide : « Manquant » s'il est exigé de cette ligne, sinon « - ». */
function ChampAbsent({ requis }: { requis: boolean }) {
  return requis ? <MissingField /> : <MissingFieldOptional />
}

// ============================================================
// TAB 2 - REGISTRE DE CULTURE
// ============================================================

function CultureTab({
  data,
  loading,
  year,
  expandedCultures,
  toutDeplier,
  toggleCulture,
}: {
  data: CultureData | null
  loading: boolean
  year: number
  expandedCultures: Set<number>
  toutDeplier: boolean
  toggleCulture: (id: number) => void
}) {
  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (!data || data.registre.length === 0) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <Leaf className="h-12 w-12 mx-auto text-slate-300 mb-4" />
          <p className="text-muted-foreground text-lg">
            Aucune culture enregistrée pour {year}
          </p>
          <p className="text-sm text-muted-foreground mt-2">
            Les cultures avec leurs semis, plantations et récoltes apparaîtront ici.
          </p>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      {/* Stats summary */}
      <div className="grid grid-cols-2 gap-3 md:gap-4 max-md:[&>*>*]:px-3 max-md:[&>*>*:first-child]:pt-3 max-md:[&>*>*:last-child]:pb-3 max-md:[&_.text-2xl]:text-xl md:grid-cols-4">
        <Card className="bg-gradient-to-br from-indigo-500 to-indigo-600 text-white">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-indigo-100">Total cultures</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{data.stats.totalCultures}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Espèces</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{data.stats.nbEspeces}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Récolte totale</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{data.stats.totalRecoltesTexte ?? `${formatNombre(data.stats.totalRecoltes, 1)} kg`}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Interventions</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{data.stats.totalInterventions}</p>
          </CardContent>
        </Card>
      </div>

      {/* Grouped by species */}
      {Object.entries(data.parEspece)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([espece, cultures]) => (
          <Card key={espece} className="culture-group">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Leaf className="h-5 w-5 text-green-600" />
                {espece}
                <span className="text-sm font-normal text-muted-foreground">
                  ({cultures.length} culture{cultures.length > 1 ? "s" : ""})
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {cultures.map((culture) => {
                const isExpanded = toutDeplier || expandedCultures.has(culture.id)
                return (
                  <div key={culture.id} className="border rounded-lg">
                    {/* Culture header (clickable) */}
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => toggleCulture(culture.id)}
                      className="w-full flex items-center justify-between p-3 hover:bg-slate-50 transition-colors text-left"
                    >
                      <div className="flex items-center gap-3">
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4 text-slate-500" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-slate-500" />
                        )}
                        <div>
                          <span className="font-medium">
                            {culture.identification.espece}
                            {culture.identification.variete && (
                              <span className="text-muted-foreground font-normal">
                                {" "}
                                - {culture.identification.variete}
                              </span>
                            )}
                          </span>
                          <div className="flex items-center gap-3 text-xs text-muted-foreground mt-0.5">
                            {culture.identification.planche && (
                              <span>Planche: {culture.identification.planche}</span>
                            )}
                            {culture.identification.surface && (
                              <span>{culture.identification.surface.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} m²</span>
                            )}
                            {culture.identification.bio && (
                              <span className="text-green-600 font-medium">BIO</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-4 text-xs text-muted-foreground">
                        <span>{culture.dates.semis ? formatDateShort(culture.dates.semis) : "-"}</span>
                        <span className="text-slate-300">&rarr;</span>
                        <span>{culture.dates.premiereRecolte ? formatDateShort(culture.dates.premiereRecolte) : "-"}</span>
                        {(culture.totalRecolteTexte ?? (culture.totalRecolte > 0 ? `${formatNombre(culture.totalRecolte, 1)} kg` : '')) !== '' && culture.totalRecolteTexte !== '0 kg' && (
                          <span className="font-medium text-emerald-600">
                            {culture.totalRecolteTexte ?? `${formatNombre(culture.totalRecolte, 1)} kg`}
                          </span>
                        )}
                      </div>
                    </button>

                    {/* Expanded content */}
                    {isExpanded && (
                      <div className="border-t px-4 py-3 bg-slate-50/50">
                        {/* Timeline */}
                        {culture.chronologie.length > 0 ? (
                          <div className="space-y-1">
                            <h4 className="text-sm font-semibold text-slate-700 mb-3">Chronologie</h4>
                            <div className="relative pl-6">
                              {/* Vertical line */}
                              <div className="absolute left-[9px] top-1 bottom-1 w-0.5 bg-slate-200" />

                              {culture.chronologie.map((event, idx) => {
                                const style = getTypeStyle(event.type)
                                return (
                                  <div key={idx} className="relative flex items-start gap-3 mb-3 timeline-item">
                                    {/* Dot */}
                                    <div
                                      className={`absolute -left-6 top-1.5 w-3 h-3 rounded-full border-2 border-white ${style.dot} timeline-dot`}
                                    />
                                    {/* Content */}
                                    <div className={`flex-1 rounded-md px-3 py-1.5 text-sm ${style.bg} border ${style.border}`}>
                                      <div className="flex items-center justify-between">
                                        <span className={`font-medium ${style.text}`}>
                                          {libelleTypeIntervention(event.type)}
                                        </span>
                                        <span className="text-xs text-slate-500">
                                          {formatDate(event.date)}
                                        </span>
                                      </div>
                                      <p className="text-xs text-slate-600 mt-0.5">
                                        {event.description}
                                      </p>
                                      {event.precision && (
                                        <p className="mt-0.5 break-words text-xs text-slate-600">{event.precision}</p>
                                      )}
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                        ) : (
                          <p className="text-sm text-muted-foreground">Aucun événement enregistré</p>
                        )}

                        {/* Notes */}
                        {culture.notes && (
                          <div className="mt-3 p-2 bg-yellow-50 border border-yellow-200 rounded text-sm">
                            <span className="font-medium text-yellow-800">Notes :</span>{" "}
                            <span className="text-yellow-700">{culture.notes}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </CardContent>
          </Card>
        ))}
    </div>
  )
}

// ============================================================
// TAB 3 - RÉSUMÉ SANITAIRE (anciennement « carnet sanitaire »)
// ============================================================

// Couleur de pastille par clé de type de soin (`cleTypeSoin`).
const COULEUR_TYPE_SOIN: Record<string, string> = {
  Vaccination: "bg-blue-100 text-blue-700",
  Vermifuge: "bg-purple-100 text-purple-700",
  "Traitement vétérinaire": "bg-red-100 text-red-700",
}

const DOSSIER_SANITAIRE_COMPLET = {
  libelle: "Registre sanitaire & pharmacie (registre d'élevage complet)",
  url: "/elevage?tab=alimentation&sub=registre",
}

/**
 * C10 (revue réglementaire du 2026-11-12) : cet écran résume les soins
 * réalisés ; il ne remplace pas le dossier de contrôle (délais d'attente,
 * durée, ordonnances, fournisseurs et preuves d'achat), réuni par le registre
 * d'élevage complet et son archive.
 */
function AvertissementResumeSanitaire({ meta, annee }: { meta?: SanitaireData["meta"]; annee: number }) {
  const dossier = meta?.dossierComplet ?? DOSSIER_SANITAIRE_COMPLET
  return (
    <div role="note" className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-left text-sm text-amber-900">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p>
        {meta?.avertissement ??
          "Résumé des soins réalisés. Ce n'est pas le dossier de contrôle : délais d'attente, durée du traitement, ordonnances, fournisseurs et preuves d'achat figurent dans le registre d'élevage complet et son archive."}{" "}
        {/* L'exercice suit : le dossier et ses trois PDF s'ouvraient sur l'année en cours (FB-OJUGYA). */}
        <a href={`${dossier.url}&annee=${annee}`} className="font-medium underline underline-offset-2 no-print">
          Ouvrir le {dossier.libelle}
        </a>
      </p>
    </div>
  )
}

function SanitaireTab({
  data,
  loading,
  year,
  filter,
  setFilter,
}: {
  data: SanitaireData | null
  loading: boolean
  year: number
  filter: string
  setFilter: (v: string) => void
}) {
  const devise = useDevise()
  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (!data || data.carnet.length === 0) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <AvertissementResumeSanitaire meta={data?.meta} annee={year} />
          <Bird className="h-12 w-12 mx-auto text-slate-300 mb-4 mt-6" />
          <p className="text-muted-foreground text-lg">
            Aucun soin animal enregistré pour {year}
          </p>
          <p className="text-sm text-muted-foreground mt-2">
            Les soins (vaccinations, vermifuges, traitements) apparaîtront ici automatiquement.
          </p>
        </CardContent>
      </Card>
    )
  }

  // `type` est la clé de `cleTypeSoin` (API) : filtre, résumé et colonne
  // partagent la table unique des types de soin (`src/lib/elevage/types-soin.ts`).
  const filteredEntries =
    filter === "all" ? data.carnet : data.carnet.filter((e) => e.type === filter)
  // Le type filtré reste proposé même absent de l'année affichée : sinon le
  // sélecteur afficherait « Tous les types » sur une liste filtrée et vide.
  const optionsType = optionsFiltreTypeSoin([
    ...data.carnet.map((e) => e.type),
    ...(filter !== "all" ? [filter] : []),
  ])

  return (
    <div className="space-y-4">
      <AvertissementResumeSanitaire meta={data.meta} annee={year} />
      {/* Stats summary */}
      <div className="grid grid-cols-2 gap-3 md:gap-4 max-md:[&>*>*]:px-3 max-md:[&>*>*:first-child]:pt-3 max-md:[&>*>*:last-child]:pb-3 max-md:[&_.text-2xl]:text-xl md:grid-cols-4">
        <Card className="bg-gradient-to-br from-indigo-500 to-indigo-600 text-white">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-indigo-100">Total soins</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{data.stats.totalSoins}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Animaux/Lots traités</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{data.stats.nbAnimauxOuLots}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Coût total</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">
              {devise === null ? "—" : formatMontantDevise(data.stats.coutTotal, devise)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Par type</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-1">
              {Object.entries(data.stats.parType).map(([type, count]) => (
                <span
                  key={type}
                  className="inline-flex items-center text-xs px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700"
                >
                  {libelleTypeSoin(type)} : {count}
                </span>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filter + Table */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Bird className="h-5 w-5 text-indigo-600" />
              Résumé sanitaire - {year}
            </CardTitle>
            <div className="flex items-center gap-2 no-print">
              <Filter className="h-4 w-4 text-slate-400" />
              <select
                aria-label="Filtrer par type de soin"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                className="text-sm border rounded-md px-2 py-1 bg-white"
              >
                <option value="all">Tous les types</option>
                {optionsType.map((type) => (
                  <option key={type} value={type}>{libelleTypeSoin(type)}</option>
                ))}
              </select>
            </div>
          </div>
          <CardDescription>
            Période : {data.stats.periodeDebut ? formatDate(data.stats.periodeDebut) : "-"} au{" "}
            {data.stats.periodeFin ? formatDate(data.stats.periodeFin) : "-"}
            {filter !== "all" && (
              <span className="ml-2 text-indigo-600">
                (filtre : {libelleTypeSoin(filter)}, {filteredEntries.length} résultat{filteredEntries.length > 1 ? "s" : ""})
              </span>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-indigo-50">
                <th className="text-left p-2 font-semibold">Date</th>
                <th className="text-left p-2 font-semibold">Animal / Lot</th>
                <th className="text-left p-2 font-semibold">Type</th>
                <th className="text-left p-2 font-semibold">Description</th>
                <th className="text-left p-2 font-semibold">Produit</th>
                <th className="text-left p-2 font-semibold">Quantité</th>
                <th className="text-left p-2 font-semibold">Vétérinaire</th>
                <th className="text-left p-2 font-semibold">Notes</th>
              </tr>
            </thead>
            <tbody>
              {filteredEntries.map((entry) => (
                <tr key={entry.id} className="border-b hover:bg-slate-50">
                  <td className="p-2 whitespace-nowrap">{formatDate(entry.date)}</td>
                  <td className="p-2">
                    <span className="font-medium">{entry.animalLot}</span>
                    {entry.espece && (
                      <span className="text-xs text-slate-500 block">{entry.espece}</span>
                    )}
                  </td>
                  <td className="p-2">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                        COULEUR_TYPE_SOIN[entry.type] ?? "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {entry.typeLabel}
                    </span>
                  </td>
                  <td className="p-2 max-w-[200px] truncate" title={entry.description || ""}>
                    {entry.description || "-"}
                  </td>
                  <td className="p-2">{entry.produit || "-"}</td>
                  <td className="p-2 whitespace-nowrap">
                    {entry.quantite ? `${formatNombre(entry.quantite, 3)} ${entry.unite || ""}` : "-"}
                  </td>
                  <td className="p-2">{entry.veterinaire || "-"}</td>
                  <td className="p-2 text-xs max-w-[150px] truncate" title={entry.notes || ""}>
                    {entry.notes || "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  )
}

// ============================================================
// TAB 4 - REGISTRE D'ELEVAGE (obligation legale)
// ============================================================

const ELEVAGE_TYPE_STYLES: Record<string, { bg: string; text: string; label: string }> = {
  entree: { bg: "bg-green-100", text: "text-green-700", label: "Entrée" },
  sortie: { bg: "bg-orange-100", text: "text-orange-700", label: "Sortie" },
  naissance: { bg: "bg-pink-100", text: "text-pink-700", label: "Naissance" },
  deces: { bg: "bg-red-100", text: "text-red-700", label: "Décès" },
  soin: { bg: "bg-blue-100", text: "text-blue-700", label: "Soin" },
}

function ElevageRegistreTab({
  data,
  loading,
  year,
}: {
  data: RegistreElevageData | null
  loading: boolean
  year: number
}) {
  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (!data || data.entries.length === 0) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <FileText className="h-12 w-12 mx-auto text-slate-300 mb-4" />
          <p className="text-muted-foreground text-lg">
            Aucun mouvement d&apos;élevage enregistré pour {year}
          </p>
          <p className="text-sm text-muted-foreground mt-2">
            Les entrées, sorties, naissances, décès et soins apparaîtront ici automatiquement.
          </p>
        </CardContent>
      </Card>
    )
  }

  const totalMouvements = data.stats.totalEntrees + data.stats.totalSorties +
    data.stats.totalNaissances + data.stats.totalDeces + data.stats.totalSoins

  return (
    <div className="space-y-4">
      {/* En-tete ferme (visible surtout a l'impression) */}
      <Card className="bg-gradient-to-r from-amber-50 to-orange-50 border-amber-200">
        <CardContent className="py-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-amber-900">{data.ferme.nom}</h2>
              {data.ferme.siret && (
                <p className="text-sm text-amber-700">SIRET : {data.ferme.siret}</p>
              )}
              {data.ferme.adresse && (
                <p className="text-sm text-amber-700">{data.ferme.adresse}</p>
              )}
            </div>
            <div className="text-right">
              <p className="text-sm font-medium text-amber-800">
                Registre d&apos;élevage - Année {year}
              </p>
              <p className="text-xs text-amber-600">
                Art. L214-9 et R214-25 du Code rural
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Stats */}
      <div className="grid gap-4 grid-cols-2 md:grid-cols-5">
        <Card className="bg-gradient-to-br from-green-500 to-green-600 text-white">
          <CardHeader className="pb-1 pt-3">
            <CardTitle className="text-xs font-medium text-green-100">Entrées</CardTitle>
          </CardHeader>
          <CardContent className="pb-3">
            <p className="text-2xl font-bold">{data.stats.totalEntrees}</p>
          </CardContent>
        </Card>
        <Card className="bg-gradient-to-br from-orange-500 to-orange-600 text-white">
          <CardHeader className="pb-1 pt-3">
            <CardTitle className="text-xs font-medium text-orange-100">Sorties</CardTitle>
          </CardHeader>
          <CardContent className="pb-3">
            <p className="text-2xl font-bold">{data.stats.totalSorties}</p>
          </CardContent>
        </Card>
        <Card className="bg-gradient-to-br from-pink-500 to-pink-600 text-white">
          <CardHeader className="pb-1 pt-3">
            <CardTitle className="text-xs font-medium text-pink-100">Naissances</CardTitle>
          </CardHeader>
          <CardContent className="pb-3">
            <p className="text-2xl font-bold">{data.stats.totalNaissances}</p>
          </CardContent>
        </Card>
        <Card className={`bg-gradient-to-br ${data.stats.totalDeces > 0 ? 'from-red-500 to-red-600' : 'from-slate-400 to-slate-500'} text-white`}>
          <CardHeader className="pb-1 pt-3">
            <CardTitle className="text-xs font-medium text-red-100">Décès</CardTitle>
          </CardHeader>
          <CardContent className="pb-3">
            <p className="text-2xl font-bold">{data.stats.totalDeces}</p>
          </CardContent>
        </Card>
        <Card className="bg-gradient-to-br from-blue-500 to-blue-600 text-white">
          <CardHeader className="pb-1 pt-3">
            <CardTitle className="text-xs font-medium text-blue-100">Soins</CardTitle>
          </CardHeader>
          <CardContent className="pb-3">
            <p className="text-2xl font-bold">{data.stats.totalSoins}</p>
          </CardContent>
        </Card>
      </div>

      {/* Tableau chronologique */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-indigo-600" />
            Registre chronologique - {year}
          </CardTitle>
          <CardDescription>
            {totalMouvements} mouvement{totalMouvements > 1 ? "s" : ""} enregistré{totalMouvements > 1 ? "s" : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-amber-50">
                <th className="text-left p-2 font-semibold">Date</th>
                <th className="text-left p-2 font-semibold">Type</th>
                <th className="text-left p-2 font-semibold">Animal / Lot</th>
                <th className="text-left p-2 font-semibold">Espèce</th>
                <th className="text-left p-2 font-semibold">Identifiant</th>
                <th className="text-left p-2 font-semibold">Détail</th>
                <th className="text-left p-2 font-semibold">Lot</th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map((entry, idx) => {
                const style = ELEVAGE_TYPE_STYLES[entry.type] || { bg: "bg-slate-100", text: "text-slate-700", label: entry.type }
                return (
                  <tr key={idx} className="border-b hover:bg-slate-50">
                    <td className="p-2 whitespace-nowrap">{formatDate(entry.date)}</td>
                    <td className="p-2">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${style.bg} ${style.text}`}>
                        {style.label}
                      </span>
                    </td>
                    <td className="p-2 font-medium">{entry.animal}</td>
                    <td className="p-2">{entry.espece}</td>
                    <td className="p-2">
                      {entry.identifiant !== '-' ? (
                        <code className="text-xs bg-slate-100 px-1 rounded">{entry.identifiant}</code>
                      ) : '-'}
                    </td>
                    <td className="p-2 max-w-[250px] truncate" title={entry.detail}>
                      {entry.detail}
                    </td>
                    <td className="p-2 text-xs">{entry.lot}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  )
}
