"use client"

/**
 * Page Espèces - Référentiel des plantes cultivables
 * Filtrable par type : Légumes, Arbres fruitiers, Petits fruits, Aromatiques, Fleurs, Engrais verts
 */

import { useDernierChargeur } from "@/hooks/use-chargement"
import { telechargerCsv } from "@/app/maraichage/planification/export-csv"
import * as React from "react"
import { useExploitation } from "@/hooks/use-exploitation"
import { Suspense } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useSession } from "next-auth/react"
import { ColumnDef } from "@tanstack/react-table"
import { ArrowLeft, Leaf, Droplets, TreeDeciduous, Cherry, Grape, Salad, Sprout, Flower, Flower2 } from "lucide-react"
import { IconeChampignon } from "@/components/icone-champignon"

import { DataTable } from "@/components/tables/DataTable"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Skeleton } from "@/components/ui/skeleton"
import { useToast } from "@/hooks/use-toast"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import { getCategorieEmoji } from "@/lib/categories-emojis"
import { AvisCell } from "@/components/avis/AvisCell"
import { AvisDialog } from "@/components/avis/AvisDialog"
import type { AvisStatsListe } from "@/lib/avis/types"
import {
  makeOrigineColumn,
  useReferentielActions,
  FiltreOrigine,
  type FiltreOrigineValue,
} from "@/components/referentiel/catalogue-communaute"
import { adequationEspece, badgeAdequation } from "@/lib/adequation-zone"
import { ZONES_CLIMAT, ZONE_CLIMAT_LABEL, type ZoneClimat } from "@/lib/terroir"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  AVIS_FILTRES,
  AVIS_FILTRE_LABELS,
  type AvisFiltre,
} from "@/lib/especes/filtres"
import { MentionVariete } from "@/components/referentiel/MentionVariete"
import { lienVarieteFicheEspece } from "@/lib/especes/fiche-url"
import { varieteCorrespondante, type VarieteRecherchable } from "@/lib/especes/recherche-varietes"
import {
  formatRendement,
  libelleTypeEspece,
  uniteRendementParType,
} from "@/lib/validations/espece"

// Types d'especes
const ESPECE_TYPES = [
  { value: 'all', label: 'Tous', icon: Leaf, arbresOnly: false },
  { value: 'legume', label: 'Légumes', icon: Salad, arbresOnly: false },
  { value: 'arbre_fruitier', label: 'Arbres fruitiers', icon: TreeDeciduous, arbresOnly: true },
  { value: 'petit_fruit', label: 'Petits fruits', icon: Cherry, arbresOnly: true },
  { value: 'liane', label: 'Lianes', icon: Grape, arbresOnly: true },
  { value: 'aromatique', label: 'Aromatiques', icon: Flower2, arbresOnly: false },
  // Ticket FB-PMWX8O — fermes florales : les fleurs sont une production à part
  // entière, pas un sous-cas des légumes.
  { value: 'fleur', label: 'Fleurs', icon: Flower, arbresOnly: false },
  { value: 'engrais_vert', label: 'Engrais verts', icon: Sprout, arbresOnly: false },
  { value: 'champignon', label: 'Champignons', icon: IconeChampignon, arbresOnly: false },
] as const

// Types pour le mode arbres (filtrés)
const ESPECE_TYPES_ARBRES = [
  { value: 'all_arbres', label: 'Tous', icon: TreeDeciduous },
  { value: 'arbre_fruitier', label: 'Arbres fruitiers', icon: TreeDeciduous },
  { value: 'petit_fruit', label: 'Petits fruits', icon: Cherry },
  { value: 'liane', label: 'Lianes', icon: Grape },
] as const

// Ticket FB-E33FAA (2026-08-18) : la carte de libellés locale de cet écran était
// une copie sans `ornement`, si bien que la colonne Type et l'export CSV
// affichaient le slug brut pour les sept ligneux d'agrément du catalogue. Trois
// écrans portaient la même copie, une seule avait été corrigée en mai. Les
// libellés viennent maintenant du référentiel : `libelleTypeEspece`.

// Type pour les especes avec relations
interface EspeceWithRelations {
  id: string
  nom: string | null
  avisStats?: AvisStatsListe
  type: string
  // Catalogue communautaire : userId null = Gleba officiel ; renseigné = perso
  // d'un membre. partageCommunaute = proposé/partagé à la communauté.
  userId: string | null
  partageCommunaute: boolean
  familleId: string | null
  nomLatin: string | null
  rendement: number | null
  // Unité du rendement ci-dessus (kg_m2 | kg_arbre | biomasse_t_ha) : sans elle,
  // la colonne devait DEVINER l'unité depuis le type et se trompait sur les
  // engrais verts (cf. FB-E33FAA).
  uniteRendement: string | null
  vivace: boolean
  besoinN: number | null
  besoinP: number | null
  besoinK: number | null
  besoinEau: number | null
  aPlanifier: boolean
  couleur: string | null
  description: string | null
  categorie: string | null
  // Référentiel géographique : adéquation à la zone climatique.
  zonesAdaptees: string | null
  besoinFroid: string | null
  famille: { id: string; couleur: string | null; nomFr: string | null } | null
  _count: { varietes: number; cultures: number; arbres?: number }
  // Variétés visibles (id, nom) : l'API les joint pour que la recherche trouve
  // une espèce par le nom d'une variété.
  varietesVisibles?: VarieteRecherchable[]
  // Variété qui a fait remonter la ligne (recherche), pour la mention et le lien.
  varieteTrouvee?: VarieteRecherchable | null
}

// Composant pour afficher les besoins NPK
function BesoinsNPK({ n, p, k }: { n: number | null; p: number | null; k: number | null }) {
  const getColor = (val: number | null) => {
    if (!val) return 'bg-slate-200'
    if (val <= 2) return 'bg-green-400'
    if (val <= 3) return 'bg-yellow-400'
    return 'bg-red-400'
  }

  return (
    <div className="flex gap-0.5">
      <div className={`w-4 h-4 rounded text-[10px] flex items-center justify-center text-white ${getColor(n)}`}>
        N
      </div>
      <div className={`w-4 h-4 rounded text-[10px] flex items-center justify-center text-white ${getColor(p)}`}>
        P
      </div>
      <div className={`w-4 h-4 rounded text-[10px] flex items-center justify-center text-white ${getColor(k)}`}>
        K
      </div>
    </div>
  )
}

// Colonnes du tableau
const columns: ColumnDef<EspeceWithRelations>[] = [
  {
    id: "espece",
    accessorFn: (espece) => espece.nom ?? espece.id,
    header: "Espèce",
    cell: ({ row }) => {
      const espece = row.original
      const couleur = espece.couleur || espece.famille?.couleur || '#888888'
      const emoji = getCategorieEmoji(espece.categorie)
      return (
        <div className="flex items-center gap-2">
          {emoji ? (
            <span className="text-lg">{emoji}</span>
          ) : (
            <div
              className="w-3 h-3 rounded-full"
              style={{ backgroundColor: couleur }}
            />
          )}
          <span className="font-medium">{espece.nom ?? espece.id}</span>
          <MentionVariete variete={espece.varieteTrouvee} />
          {espece.vivace && (
            <Badge variant="outline" className="text-xs">Vivace</Badge>
          )}
        </div>
      )
    },
  },
  {
    accessorKey: "type",
    header: "Type",
    cell: ({ getValue }) => {
      const type = getValue() as string
      return (
        <Badge variant="secondary" className="text-xs">
          {libelleTypeEspece(type)}
        </Badge>
      )
    },
  },
  {
    accessorKey: "famille.id",
    header: "Famille",
    // BUG #19+#23 (audit Marc 2026-05-15) — Avant : liste affichait
    // « Solanacées » (français), édition affichait « Solanaceae » (latin)
    // → incohérence reportée par Marc. Désormais : latin partout
    // (APG IV, convention agronomique standard), français en tooltip.
    cell: ({ row }) => {
      const f = row.original.famille
      if (!f) return "-"
      if (f.nomFr) {
        return <span title={f.nomFr}>{f.id}</span>
      }
      return f.id
    },
  },
  {
    accessorKey: "nomLatin",
    header: "Nom latin",
    cell: ({ getValue }) => (
      <span className="italic text-muted-foreground">
        {(getValue() as string) || "-"}
      </span>
    ),
  },
  {
    accessorKey: "rendement",
    header: "Rendement",
    // Ticket FB-E33FAA — ce bloc ne connaissait que l'arbre fruitier, donc
    // annonçait « kg/m² » sur les 11 engrais verts que le catalogue stocke en
    // t/ha. L'unité STOCKÉE fait foi ; le type ne sert que de repli pour une
    // ligne héritée sans unité. Même mensonge d'étiquette que QA cmsqlu3os,
    // corrigé par la même fonction.
    cell: ({ row }) => {
      const { rendement, uniteRendement, type } = row.original
      if (!rendement) return "-"
      return formatRendement(rendement, uniteRendement ?? uniteRendementParType(type))
    },
  },
  {
    id: "besoins",
    header: "Besoins NPK",
    cell: ({ row }) => (
      <BesoinsNPK
        n={row.original.besoinN}
        p={row.original.besoinP}
        k={row.original.besoinK}
      />
    ),
  },
  {
    accessorKey: "besoinEau",
    header: "Eau",
    cell: ({ getValue }) => {
      const val = getValue() as number | null
      if (!val) return "-"
      return (
        <div className="flex items-center gap-1">
          {Array.from({ length: val }).map((_, i) => (
            <Droplets key={i} className="w-3 h-3 text-blue-500" />
          ))}
        </div>
      )
    },
  },
  {
    accessorKey: "_count.varietes",
    header: "Var.",
    cell: ({ getValue }) => getValue() || 0,
  },
  {
    accessorKey: "_count.cultures",
    header: "Cult.",
    cell: ({ getValue }) => getValue() || 0,
  },
  {
    accessorKey: "aPlanifier",
    header: "Planif.",
    cell: ({ getValue }) => (
      getValue() ? "✓" : "-"
    ),
  },
]

const validTypes = ['legume', 'arbre_fruitier', 'petit_fruit', 'liane', 'aromatique', 'fleur', 'engrais_vert', 'champignon']

function EspecesPageContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { toast } = useToast()
  const { data: session } = useSession()
  const currentUserId = session?.user?.id
  const { contexte } = useExploitation()
  const proprietaireId = contexte?.tenantId ?? null
  const [data, setData] = React.useState<EspeceWithRelations[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [echec, setEchec] = React.useState(false)
  const [pageIndex, setPageIndex] = React.useState(0)
  const [pageCount, setPageCount] = React.useState(0)

  // Lire le type depuis l'URL (pour filtrage depuis dashboard arbres)
  // Supporte 'arbres' qui active le mode arbres (types du verger seulement)
  const typeFromUrl = searchParams.get('type')

  // Mode arbres: détecté depuis l'URL, persiste en état
  const [isArbresMode, setIsArbresMode] = React.useState(false)
  const [selectedType, setSelectedType] = React.useState('all')
  const [isInitialized, setIsInitialized] = React.useState(false)
  const [searchInput, setSearchInput] = React.useState('')
  const [debouncedSearch, setDebouncedSearch] = React.useState('')
  // Audit Marc Bug #6 — Toggle "Saison active" / "Historique total"
  const [cultureCount, setCultureCount] = React.useState<'saison' | 'historique'>('saison')
  // Filtre par origine (catalogue communautaire) : Tout / Gleba / Communauté / Mes espèces
  const [filtreOrigine, setFiltreOrigine] = React.useState<FiltreOrigineValue>('tout')
  // Avis communautaires (décision #4) : espèce dont on ouvre la modale de notation.
  const [avisRef, setAvisRef] = React.useState<EspeceWithRelations | null>(null)
  // Zone climatique effective de l'utilisateur (référentiel géographique) : sert
  // au badge d'adéquation « adaptée / peu adaptée à votre zone ».
  const [userZone, setUserZone] = React.useState<ZoneClimat | null>(null)
  // Filtres serveur zone climatique et avis communautaires. `zone` vaut soit
  // 'toutes', soit une valeur de ZONES_CLIMAT ; `avisFiltre` soit 'tous', soit
  // une valeur d'AVIS_FILTRES.
  const [filtreZone, setFiltreZone] = React.useState<'toutes' | ZoneClimat>('toutes')
  const [filtreAvis, setFiltreAvis] = React.useState<'tous' | AvisFiltre>('tous')
  const pageSize = 50
  // Adresse de la liste affichée, avec ses filtres : l'export la relit en entier.
  const adresseAffichee = React.useRef("")

  React.useEffect(() => {
    fetch("/api/calendrier-climat")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) setUserZone((d.zone ?? null) as ZoneClimat | null) })
      .catch(() => {})
  }, [])

  // Debounce de la recherche (300ms)
  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput)
      setPageIndex(0)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchInput])

  // Initialiser et mettre à jour quand l'URL change
  React.useEffect(() => {
    if (typeFromUrl === 'arbres') {
      setIsArbresMode(true)
      setSelectedType('all_arbres')
    } else if (typeFromUrl && validTypes.includes(typeFromUrl)) {
      setIsArbresMode(false)
      setSelectedType(typeFromUrl)
    } else {
      setIsArbresMode(false)
      setSelectedType('all')
    }
    setIsInitialized(true)
  }, [typeFromUrl])

  // Charger les données
  // La dernière demande gagne, et un rechargement après une action relit avec
  // les filtres affichés (jamais ceux de la fermeture qui l'a lancé).
  const chargerEspeces = React.useCallback(async (estActuelle: () => boolean) => {
    setIsLoading(true)
    try {
      let url = `/api/especes?page=${pageIndex + 1}&pageSize=${pageSize}&cultureCount=${cultureCount}&avis=1&varietes=1`
      if (selectedType && selectedType !== 'all') {
        url += `&type=${selectedType}`
      }
      if (debouncedSearch) {
        url += `&search=${encodeURIComponent(debouncedSearch)}`
      }
      // Filtre par origine côté SERVEUR (cohérent avec la pagination).
      if (filtreOrigine !== 'tout') {
        url += `&origine=${filtreOrigine}`
      }
      if (filtreZone !== 'toutes') {
        url += `&zone=${filtreZone}`
      }
      if (filtreAvis !== 'tous') {
        url += `&avisFiltre=${filtreAvis}`
      }
      const response = await fetch(url)
      if (!response.ok) throw new Error("Erreur lors du chargement")
      const result = await response.json()
      if (!estActuelle()) return
      setData(result.data)
      setPageCount(result.totalPages)
      adresseAffichee.current = url
      setEchec(false)
    } catch {
      if (!estActuelle()) return
      // Les lignes d'un autre filtre ne restent pas affichées ni exportables sous le nouveau.
      setData([])
      setPageCount(0)
      setEchec(true)
      toast({
        variant: "destructive",
        title: "Erreur",
        description: "Impossible de charger les espèces",
      })
    } finally {
      if (estActuelle()) setIsLoading(false)
    }
  }, [pageIndex, selectedType, debouncedSearch, cultureCount, filtreOrigine, filtreZone, filtreAvis, toast])
  const fetchData = useDernierChargeur(chargerEspeces)

  // Ne charger les données qu'après initialisation
  React.useEffect(() => {
    if (isInitialized) {
      void fetchData()
    }
  }, [isInitialized, fetchData, chargerEspeces])

  // Reset page when type changes
  const handleTypeChange = (type: string) => {
    setSelectedType(type)
    setPageIndex(0)
  }

  // Handlers
  const handleAdd = () => {
    const url = selectedType && selectedType !== 'all'
      ? `/maraichage/especes/new?type=${selectedType}`
      : "/maraichage/especes/new"
    router.push(url)
  }

  const handleRowClick = (row: EspeceWithRelations) => {
    router.push(
      row.varieteTrouvee
        ? lienVarieteFicheEspece(row.id, row.varieteTrouvee.id)
        : `/maraichage/especes/${encodeURIComponent(row.id)}`,
    )
  }

  const handleEdit = (row: EspeceWithRelations) => {
    router.push(`/maraichage/especes/${encodeURIComponent(row.id)}`)
  }

  // Catalogue communautaire : actions partagées (proposer/rendre privé, supprimer).
  const referentielActions = useReferentielActions('/api/especes', fetchData, toast)

  // Export CSV
  const handleExport = async () => {
    // Pendant le délai de la recherche ou son chargement, le tableau montre
    // encore la recherche précédente : l'export aurait porté ses lignes.
    if (searchInput !== debouncedSearch || isLoading) {
      toast({ title: "Recherche en cours", description: "Relancez l'export quand la liste est à jour." })
      return
    }
    // Le tableau n'a que la page affichée : le fichier en promettait toutes les espèces.
    let lignes = data
    if (pageCount > 1) {
      try {
        const reponse = await fetch(adresseAffichee.current.replace(/page=\d+&pageSize=\d+/, "page=1&pageSize=5000"))
        if (!reponse.ok) throw new Error(`HTTP ${reponse.status}`)
        lignes = (await reponse.json()).data
      } catch {
        toast({
          variant: "destructive",
          title: "Export incomplet",
          description: `La liste entière n'a pas pu être lue : le fichier ne contient que les ${data.length} espèces affichées.`,
        })
      }
    }
    const headers = ["Espèce", "Type", "Famille", "Nom latin", "Rendement", "Vivace", "Besoin N", "Besoin P", "Besoin K", "Besoin Eau"]
    const rows = lignes.map(e => [
      // Le nom, pas la clé : une espèce personnelle a un identifiant technique (D137).
      e.nom ?? e.id,
      libelleTypeEspece(e.type),
      e.famille?.id || "",
      e.nomLatin || "",
      e.rendement ?? "",
      e.vivace ? "Oui" : "Non",
      e.besoinN?.toString() || "",
      e.besoinP?.toString() || "",
      e.besoinK?.toString() || "",
      e.besoinEau?.toString() || "",
    ])

    telechargerCsv(`especes${selectedType && selectedType !== 'all' ? `-${selectedType}` : ''}.csv`, [headers, ...rows])
  }

  // Colonne « Origine » partagée : badge Gleba/Perso/Communauté + actions
  // (proposer/rendre privé/supprimer) sur ses propres espèces perso.
  const origineColumn = makeOrigineColumn<EspeceWithRelations>(
    (e) => e.nom ?? e.id,
    currentUserId,
    referentielActions,
    "ESPECE",
    proprietaireId
  )

  // Colonne « Avis » communautaires (décision #4) : note ★ + nb d'avis, clic → modale de notation.
  const avisColumn: ColumnDef<EspeceWithRelations> = {
    id: "avis",
    header: "Avis",
    enableSorting: false,
    cell: ({ row }) => (
      <AvisCell
        stats={row.original.avisStats}
        onClick={(e) => {
          e.stopPropagation()
          setAvisRef(row.original)
        }}
      />
    ),
  }

  // Colonne « Zone » (référentiel géographique) : adéquation de l'espèce à la
  // zone climatique de l'utilisateur. Affichée seulement si elle a du sens
  // (zone connue + au moins une espèce porteuse d'un signal, ou zone d'outre-mer)
  // pour ne pas encombrer les utilisateurs métropolitains d'une colonne vide.
  const adequationColumn: ColumnDef<EspeceWithRelations> = {
    id: "adequation",
    header: "Zone",
    enableSorting: false,
    cell: ({ row }) => {
      const { statut, raison } = adequationEspece({
        zonesAdaptees: row.original.zonesAdaptees,
        besoinFroid: row.original.besoinFroid,
        userZone,
      })
      const badge = badgeAdequation(statut)
      if (!badge) return <span className="text-muted-foreground">—</span>
      return (
        <Badge className={`text-xs ${badge.cls}`} title={raison ?? undefined}>
          {badge.label}
        </Badge>
      )
    },
  }

  const showAdequation =
    !!userZone && data.some((e) => e.zonesAdaptees || e.besoinFroid)

  // Filtre client par origine (combiné au filtre de type géré côté serveur).
  // Le filtre par origine est appliqué côté serveur (via l'URL) → data est déjà filtré.
  const displayedData = data.map((e) => ({ ...e, varieteTrouvee: varieteCorrespondante(e, debouncedSearch) }))

  // Determine which types to show based on mode
  const displayTypes = isArbresMode ? ESPECE_TYPES_ARBRES : ESPECE_TYPES

  // Afficher un état de chargement pendant l'initialisation
  if (!isInitialized) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader current={isArbresMode ? "verger" : "maraichage"} />
        <PageToolbar>
          <Skeleton className="h-8 w-64" />
        </PageToolbar>
        <main className="container mx-auto px-4 py-6">
          <Skeleton className="h-12 w-full mb-4" />
          <Skeleton className="h-96 w-full" />
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      {/* Header */}
      <AppHeader current={isArbresMode ? "verger" : "maraichage"} />
      <PageToolbar>
        <div className="flex items-center gap-4">
          <Link href={isArbresMode ? "/verger" : "/"}>
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              {isArbresMode ? "Verger" : "Accueil"}
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            {isArbresMode ? (
              <TreeDeciduous className="h-6 w-6 text-lime-600" />
            ) : (
              <Leaf className="h-6 w-6 text-emerald-600" />
            )}
            <h1 className="text-xl font-bold">
              {isArbresMode ? "Espèces d'arbres" : "Espèces"}
            </h1>
          </div>
        </div>
        {!isArbresMode && (
          <Button asChild variant="outline" size="sm">
            <Link href="/maraichage/especes/champignons-3d">
              <IconeChampignon className="h-4 w-4 mr-2" aria-hidden="true" />
              Champignons en 3D
            </Link>
          </Button>
        )}
      </PageToolbar>

      {/* Content */}
      <main className="container mx-auto px-4 py-6">
        {/* Filtres par type + toggle Saison/Historique */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <Tabs value={selectedType} onValueChange={handleTypeChange}>
            <TabsList className="flex-wrap h-auto gap-1">
              {displayTypes.map(({ value, label, icon: Icon }) => (
                <TabsTrigger key={value} value={value} aria-label={label} title={label} className="flex items-center gap-1">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{label}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {/* Audit Marc Bug #6 — Sens de la colonne Cult. */}
          {!isArbresMode && (
            <div className="inline-flex rounded-md border bg-white text-xs overflow-hidden" role="tablist" aria-label="Compteur cultures">
              <button
                type="button"
                role="tab"
                aria-selected={cultureCount === 'saison'}
                onClick={() => setCultureCount('saison')}
                className={`px-3 py-1.5 font-medium transition-colors ${cultureCount === 'saison' ? 'bg-emerald-600 text-white' : 'hover:bg-slate-50'}`}
                title="Cultures de la saison active (non terminées)"
              >
                Saison active
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={cultureCount === 'historique'}
                onClick={() => setCultureCount('historique')}
                className={`px-3 py-1.5 font-medium transition-colors ${cultureCount === 'historique' ? 'bg-emerald-600 text-white' : 'hover:bg-slate-50'}`}
                title="Cumul historique depuis le début"
              >
                Historique total
              </button>
            </div>
          )}
        </div>

        {/* Filtre par origine (catalogue communautaire) */}
        <FiltreOrigine
          value={filtreOrigine}
          onChange={(v) => { setFiltreOrigine(v); setPageIndex(0) }}
          labelPerso="Mes espèces"
          className="mb-3"
        />

        {/* Filtres zone climatique et avis communautaires */}
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Label className="text-xs text-muted-foreground">Zone</Label>
            <Select
              value={filtreZone}
              onValueChange={(v) => { setFiltreZone(v as typeof filtreZone); setPageIndex(0) }}
            >
              <SelectTrigger className="h-8 w-[210px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="toutes">Toutes zones</SelectItem>
                {userZone && (
                  <SelectItem value={userZone}>
                    Ma zone — {ZONE_CLIMAT_LABEL[userZone]}
                  </SelectItem>
                )}
                {ZONES_CLIMAT.filter((z) => z !== userZone).map((z) => (
                  <SelectItem key={z} value={z}>{ZONE_CLIMAT_LABEL[z]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-2">
            <Label className="text-xs text-muted-foreground">Avis</Label>
            <Select
              value={filtreAvis}
              onValueChange={(v) => { setFiltreAvis(v as typeof filtreAvis); setPageIndex(0) }}
            >
              <SelectTrigger className="h-8 w-[150px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="tous">Tous</SelectItem>
                {AVIS_FILTRES.map((f) => (
                  <SelectItem key={f} value={f}>{AVIS_FILTRE_LABELS[f]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {filtreZone !== 'toutes' && (
            <span className="text-xs text-muted-foreground">
              Les espèces prévues pour d&apos;autres zones sont masquées.
            </span>
          )}
        </div>

        <DataTable
          columns={
            showAdequation
              ? [...columns, adequationColumn, avisColumn, origineColumn]
              : [...columns, avisColumn, origineColumn]
          }
          data={displayedData}
          isLoading={isLoading}
          pageCount={pageCount}
          pageIndex={pageIndex}
          pageSize={pageSize}
          onPaginationChange={(page) => setPageIndex(page)}
          onSearch={setSearchInput}
          searchValue={searchInput}
          onAdd={handleAdd}
          onRefresh={fetchData}
          onExport={handleExport}
          onRowClick={handleRowClick}
          onRowEdit={handleEdit}
          searchPlaceholder="Espèce ou variété..."
          emptyMessage={echec
            ? "Les espèces n’ont pas pu être chargées. Utilisez Actualiser pour réessayer."
            : "Aucune espèce ne correspond à ces filtres."}
        />

        {/* Avis communautaires sur une espèce (décision #4) */}
        <AvisDialog
          refType="ESPECE"
          refId={avisRef?.id ?? null}
          nom={avisRef?.nom ?? avisRef?.id}
          open={avisRef !== null}
          onOpenChange={(open) => { if (!open) setAvisRef(null) }}
          onSaved={fetchData}
        />
      </main>
    </div>
  )
}

// Loading fallback for Suspense
function EspecesLoadingFallback() {
  return (
    <div className="min-h-screen bg-slate-50">
      {/* Avant résolution des searchParams, on ne connaît pas le mode arbres :
          on affiche le shell maraîchage (cas dominant), corrigé au montage. */}
      <AppHeader current="maraichage" showLune />
      <PageToolbar>
        <Skeleton className="h-8 w-64" />
      </PageToolbar>
      <main className="container mx-auto px-4 py-6">
        <Skeleton className="h-12 w-full mb-4" />
        <Skeleton className="h-96 w-full" />
      </main>
    </div>
  )
}

// Export wrapped component with Suspense
export default function EspecesPage() {
  return (
    <Suspense fallback={<EspecesLoadingFallback />}>
      <EspecesPageContent />
    </Suspense>
  )
}
