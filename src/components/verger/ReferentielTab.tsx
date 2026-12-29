"use client"

/**
 * Onglet Referentiel Verger - Especes arbres filtrées
 * Clic sur une ligne → Sheet latéral avec fiche espece
 */

import * as React from "react"
import { ListeRepliable } from "@/components/ui/liste-repliable"
import { useExploitation } from "@/hooks/use-exploitation"
import Link from "next/link"
import { useSession } from "next-auth/react"
import { ColumnDef } from "@tanstack/react-table"
import { Leaf, TreeDeciduous, Cherry, Grape, Loader2, ExternalLink, GitBranch, Bug, TreePine, Trees, Download, Plus } from "lucide-react"

import { DataTable } from "@/components/tables/DataTable"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  useReferentielActions,
  makeOrigineColumn,
  FiltreOrigine,
  filtrerParOrigine,
  type FiltreOrigineValue,
} from "@/components/referentiel/catalogue-communaute"
import { AjoutReferentielDialog } from "@/components/referentiel/AjoutReferentielDialog"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { MentionVariete } from "@/components/referentiel/MentionVariete"
import { PorteGreffeDialog } from "@/components/verger/PorteGreffeDialog"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet"
import { useToast } from "@/hooks/use-toast"
import { AvisDialog } from "@/components/avis/AvisDialog"
import { AvisCell } from "@/components/avis/AvisCell"
import type { AvisStatsListe } from "@/lib/avis/types"
import { libelleForesterie } from "@/lib/verger/libelles-foresterie"
// Bug #cmp8e4qut puis ticket cmsx5wjsb : les libellés de catégorie vivent
// désormais dans la SSOT du référentiel espèces, jamais recopiés par écran.
import { estTypeVerger, formatRendement, libelleCategorieEspece, libelleTypeEspece, libelleUniteRendement } from "@/lib/validations/espece"
import { formatNombre } from "@/lib/format-utils"
import { lienFicheEspece, lienVarieteFicheEspece } from "@/lib/especes/fiche-url"
import { filtrerEspecesParRecherche, type VarieteRecherchable } from "@/lib/especes/recherche-varietes"

const ESPECE_TYPES = [
  { value: "all", label: "Tous", icon: Leaf },
  { value: "arbre_fruitier", label: "Arbres fruitiers", icon: TreeDeciduous },
  { value: "petit_fruit", label: "Petits fruits", icon: Cherry },
  { value: "liane", label: "Lianes", icon: Grape },
] as const

// QA Hélène 2026-05-15 — Bug #15 + #16 : les sensibilités porte-greffes
// et méthodes PBI bioagresseurs sortaient en snake_case du seed
// (`secheresse`, `feu_bacterien`, `BT_tenebrionis`). On humanise ici.
const SLUG_LABELS: Record<string, string> = {
  // Sensibilités porte-greffes
  secheresse: "Sécheresse",
  feu_bacterien: "Feu bactérien",
  phytophthora: "Phytophthora",
  asphyxie: "Asphyxie racinaire",
  pucerons: "Pucerons",
  carence_fer: "Carence en fer",
  calcaire: "Calcaire actif",
  gel: "Gel printanier",
  excess_eau: "Excès d'eau",
  // Méthodes PBI bioagresseurs
  variete_resistante: "Variété résistante",
  confusion_sexuelle: "Confusion sexuelle",
  piegeage_chromo: "Piégeage chromatique",
  piegeage_pheromone: "Piégeage à phéromone",
  pheromone: "Phéromone",
  filet_anti_insecte: "Filet anti-insecte",
  badigeon: "Badigeon",
  BT_tenebrionis: "Bt tenebrionis",
  BT_kurstaki: "Bt kurstaki",
  spinosad: "Spinosad",
  pyrethre_naturel: "Pyrèthre naturel",
  savon_noir: "Savon noir",
  prophylaxie: "Prophylaxie",
  taille_sanitaire: "Taille sanitaire",
  rotation_culturale: "Rotation culturale",
  enherbement: "Enherbement",
  bandes_fleuries: "Bandes fleuries",
  auxiliaires: "Lâchers d'auxiliaires",
  decoction_prele: "Décoction de prêle",
  purin_ortie: "Purin d'ortie",
  cuivre: "Cuivre",
  soufre: "Soufre",
}

/** Sensibilités proposées dans la fiche d'un porte-greffe (mots-clés du seed). */
const SENSIBILITES_PORTE_GREFFE = [
  "asphyxie", "secheresse", "calcaire", "carence_fer", "phytophthora",
  "feu_bacterien", "pucerons", "gel", "excess_eau",
]

function humaniseSlug(s: string): string {
  if (SLUG_LABELS[s]) return SLUG_LABELS[s]
  // Fallback : snake_case → "Snake case"
  return s
    .replace(/_/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase())
}

interface EspeceWithRelations {
  id: string
  nom: string | null
  type: string
  familleId: string | null
  nomLatin: string | null
  rendement: number | null
  uniteRendement: string | null
  vivace: boolean
  besoinEau: number | null
  aPlanifier: boolean
  couleur: string | null
  categorie: string | null
  famille: { id: string; couleur: string | null; nomFr: string | null } | null
  _count: { varietes: number; cultures: number }
  avisStats?: AvisStatsListe
  userId: string | null
  partageCommunaute: boolean
  varietesVisibles?: VarieteRecherchable[]
  /** Variété qui a répondu à la recherche. */
  varieteTrouvee?: VarieteRecherchable | null
}

interface EspeceDetail {
  id: string
  nom: string | null
  type: string
  familleId: string | null
  nomLatin: string | null
  rendement: number | null
  vivace: boolean
  besoinEau: number | null
  couleur: string | null
  categorie: string | null
  famille: { id: string; couleur: string | null; nomFr: string | null } | null
  varietes: {
    id: string
    nom: string | null
    especeId: string
    precocite: string | null
    fournisseurId: string | null
    fournisseur: { id: string; nom: string } | null
  }[]
  itps: { id: string; nom: string | null }[]
  _count: { cultures: number; recoltes: number }
}

/**
 * Besoin hydrique sur 5 niveaux.
 *
 * Ticket cmsx6iwru (campagne QA du 2026-08-17) : la valeur n'existait QUE sous
 * forme de barres colorées. Un lecteur d'écran, un export, une recherche de
 * texte dans la page — et le testeur qui lit le DOM — n'y voyaient rien du
 * tout, d'où « le champ Besoin eau reste vide » alors que Pommier vaut 3 et
 * Figuier 2 en base. Les barres restent, la valeur est désormais écrite.
 */
function BesoinsEau({ val }: { val: number | null }) {
  if (!val) return <span className="text-muted-foreground">-</span>
  const bars = Math.min(val, 5)
  const libelle = `${bars}/5`
  return (
    <div className="flex items-center gap-1.5" title={`Besoin en eau : ${libelle}`}>
      <div className="flex gap-0.5" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <div
            key={i}
            className={`w-1.5 h-4 rounded-sm ${i < bars ? "bg-blue-500" : "bg-slate-200"}`}
          />
        ))}
      </div>
      <span className="text-xs text-muted-foreground">{libelle}</span>
    </div>
  )
}

const columns: ColumnDef<EspeceWithRelations>[] = [
  {
    // La recherche et le tri portent sur le nom affiché, pas sur la clé : une
    // espèce personnelle restait introuvable par son nom (D146).
    id: "espece",
    accessorFn: (espece) => espece.nom ?? espece.id,
    header: "Espèce",
    cell: ({ row }) => {
      const espece = row.original
      const couleur = espece.couleur || espece.famille?.couleur || "#888888"
      return (
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-full" style={{ backgroundColor: couleur }} />
          <span className="font-medium">{espece.nom ?? espece.id}</span>
          <MentionVariete variete={espece.varieteTrouvee} />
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
        <Badge variant="outline" className="text-xs">
          {libelleTypeEspece(type)}
        </Badge>
      )
    },
  },
  {
    accessorKey: "familleId",
    header: "Famille",
    cell: ({ row }) => {
      const famille = row.original.famille
      if (!famille) return "-"
      return (
        <div className="flex items-center gap-1.5">
          {famille.couleur && (
            <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: famille.couleur }} />
          )}
          {/* BUG #19+#23 — latin partout (id) + tooltip français */}
          <span className="text-sm" title={famille.nomFr || undefined}>{famille.id}</span>
        </div>
      )
    },
  },
  {
    accessorKey: "nomLatin",
    header: "Nom latin",
    cell: ({ getValue }) => {
      const val = getValue() as string | null
      return val ? <span className="italic text-sm text-muted-foreground">{val}</span> : "-"
    },
  },
  {
    accessorKey: "rendement",
    // Feedback Marc 2026-05-16 — V2 Bug 5 : l'en-tête affichait
    // « kg/m² » pour toutes les espèces alors que les arbres sont
    // rangés en kg/arbre (uniteRendement = kg_arbre). On lit l'unité
    // de chaque ligne pour afficher la bonne suffixe.
    header: "Rendement",
    cell: ({ row }) => {
      const val = row.original.rendement
      const unite = (row.original as { uniteRendement?: string }).uniteRendement ?? "kg_m2"
      return formatRendement(val, unite)
    },
  },
  {
    accessorKey: "besoinEau",
    header: "Eau",
    cell: ({ getValue }) => <BesoinsEau val={getValue() as number | null} />,
  },
  {
    accessorKey: "_count.varietes",
    header: "Variétés",
    cell: ({ getValue }) => getValue() || 0,
  },
]

// Bug #4 — Sous-référentiels supplémentaires : porte-greffes, bioagresseurs,
// essences bocagères. Wrapper exporté qui switche entre 4 vues.
const SOUS_REFS = [
  { key: "especes", label: "Espèces", icon: Leaf },
  { key: "porte-greffes", label: "Porte-greffes", icon: GitBranch },
  { key: "bioagresseurs", label: "Bioagresseurs", icon: Bug },
  { key: "essences", label: "Essences bocagères", icon: TreePine },
  { key: "essences-forestieres", label: "Essences forestières", icon: Trees },
] as const
type SousRef = typeof SOUS_REFS[number]["key"]

// L'export CSV du référentiel (route dédiée hors périmètre) ne couvre pas les
// essences forestières : on masque le bouton pour cet onglet.
const SOUS_REFS_EXPORTABLES: ReadonlyArray<SousRef> = [
  "especes",
  "porte-greffes",
  "bioagresseurs",
  "essences",
]

export function ReferentielTab() {
  const [sousRef, setSousRef] = React.useState<SousRef>("especes")
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        {/* Défile dans sa largeur au lieu d'élargir la page : à 360 px, la page
            débordait et les dialogues, centrés sur elle, perdaient leur bouton
            « Ajouter » hors de l'écran (équipe debug, D295). */}
        <div className="flex max-w-full overflow-x-auto rounded-md border bg-white">
          {SOUS_REFS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => setSousRef(key)}
              className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-3 py-1.5 text-sm border-l first:border-l-0 ${
                sousRef === key ? "bg-lime-600 text-white" : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
        {SOUS_REFS_EXPORTABLES.includes(sousRef) && (
          <a
            href={`/api/verger/referentiel/export?onglet=${sousRef}`}
            className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </a>
        )}
      </div>
      {sousRef === "especes" && <EspecesReferentiel />}
      {sousRef === "porte-greffes" && <PorteGreffesReferentiel />}
      {sousRef === "bioagresseurs" && <BioagresseursReferentiel />}
      {sousRef === "essences" && <EssencesReferentiel />}
      {sousRef === "essences-forestieres" && <EssencesForestieresReferentiel />}
    </div>
  )
}

function EspecesReferentiel() {
  const { toast } = useToast()
  const { data: session } = useSession()
  const currentUserId = session?.user?.id
  const { contexte } = useExploitation()
  const proprietaireId = contexte?.tenantId ?? null
  const [data, setData] = React.useState<EspeceWithRelations[]>([])
  const [filteredData, setFilteredData] = React.useState<EspeceWithRelations[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [selectedType, setSelectedType] = React.useState("all")
  const [filtreOrigine, setFiltreOrigine] = React.useState<FiltreOrigineValue>("tout")
  const [avisRef, setAvisRef] = React.useState<EspeceWithRelations | null>(null)

  // Sheet state
  const [sheetOpen, setSheetOpen] = React.useState(false)
  const [detail, setDetail] = React.useState<EspeceDetail | null>(null)
  const [recherche, setRecherche] = React.useState("")
  /** Variété cherchée dans la liste : en tête de la fiche ouverte. */
  const [varieteCherchee, setVarieteCherchee] = React.useState<string | null>(null)
  const [detailLoading, setDetailLoading] = React.useState(false)
  // Bug #cmp8dn92j (2026-05-16) : on garde l'id ciblé en ref pour
  // ignorer les réponses retardées de fetchs antérieurs (race condition
  // observée : clic Pommier → fiche Oranger quand deux fetchs s'inversent).
  const lastRequestedIdRef = React.useRef<string | null>(null)

  const fetchData = React.useCallback(async () => {
    setIsLoading(true)
    try {
      const response = await fetch("/api/especes?pageSize=500&avis=1&varietes=1")
      if (!response.ok) throw new Error("Erreur")
      const result = await response.json()
      const items = Array.isArray(result) ? result : result.data || []
      // Filtrer uniquement les types arbres
      const arbresItems = items.filter((e: EspeceWithRelations) =>
        estTypeVerger(e.type)
      )
      setData(arbresItems)
      setFilteredData(arbresItems)
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de charger les espèces" })
    } finally {
      setIsLoading(false)
    }
  }, [toast])

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  React.useEffect(() => {
    if (selectedType === "all") {
      setFilteredData(data)
    } else {
      setFilteredData(data.filter((e) => e.type === selectedType))
    }
  }, [selectedType, data])

  const openDetail = React.useCallback(async (row: EspeceWithRelations) => {
    const requestedId = row.id
    lastRequestedIdRef.current = requestedId
    setVarieteCherchee(row.varieteTrouvee?.id ?? null)
    setSheetOpen(true)
    setDetail(null)
    setDetailLoading(true)
    try {
      const res = await fetch(`/api/especes/${encodeURIComponent(requestedId)}`)
      if (!res.ok) {
        // Feedback Marc 2026-05-16 — Bug 04 : sur erreur, lire le
        // message renvoyé par l'API plutôt qu'un texte générique pour
        // que l'utilisateur sache si l'espèce est introuvable, si la
        // session a expiré (401), ou si le serveur a planté (500).
        let description = "Impossible de charger la fiche"
        try {
          const errJson = await res.json()
          if (errJson?.error) description = String(errJson.error)
        } catch {
          /* ignore JSON parse errors */
        }
        throw new Error(description)
      }
      const json = (await res.json()) as EspeceDetail
      // Bug #cmp8dn92j : si l'utilisateur a cliqué entre-temps sur une
      // autre espèce, on jette la réponse (sinon on écrase la bonne fiche
      // par une réponse antérieure).
      if (
        lastRequestedIdRef.current === requestedId &&
        (!json.id || json.id === requestedId)
      ) {
        setDetail(json)
      }
    } catch (err) {
      if (lastRequestedIdRef.current === requestedId) {
        toast({
          variant: "destructive",
          title: "Erreur",
          description: err instanceof Error ? err.message : "Impossible de charger la fiche",
        })
        setSheetOpen(false)
      }
    } finally {
      if (lastRequestedIdRef.current === requestedId) {
        setDetailLoading(false)
      }
    }
  }, [toast])

  const referentielActions = useReferentielActions("/api/especes", fetchData, toast)

  const columnsAvecAvis = React.useMemo<ColumnDef<EspeceWithRelations>[]>(
    () => [
      ...columns,
      makeOrigineColumn<EspeceWithRelations>((e) => e.nom ?? e.id, currentUserId, referentielActions, "ESPECE", proprietaireId),
      {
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
      },
    ],
    [currentUserId, proprietaireId, referentielActions]
  )

  // « golden » trouve le pommier : même recherche que le référentiel du maraîchage.
  const especesAffichees = React.useMemo(
    () => filtrerEspecesParRecherche(filtrerParOrigine(filteredData, filtreOrigine, proprietaireId), recherche),
    [filteredData, filtreOrigine, proprietaireId, recherche],
  )
  const varietesDeLaFiche = detail
    ? [...detail.varietes].sort((a, b) => Number(b.id === varieteCherchee) - Number(a.id === varieteCherchee))
    : []

  return (
    <div className="space-y-4">
      <Tabs value={selectedType} onValueChange={setSelectedType}>
        <TabsList className="flex-wrap h-auto gap-1">
          {ESPECE_TYPES.map(({ value, label, icon: Icon }) => (
            <TabsTrigger
              key={value}
              value={value}
              aria-label={label}
              title={label}
              className="flex items-center gap-1"
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="flex items-center justify-between gap-3 flex-wrap">
        <FiltreOrigine value={filtreOrigine} onChange={setFiltreOrigine} labelPerso="Mes entrées" />
        <AjoutReferentielDialog
          titre="Ajouter une espèce fruitière"
          apiBase="/api/especes"
          champs={[{ key: "id", label: "Nom", required: true, placeholder: "ex. Maracuja" }]}
          extraBody={{ type: "arbre_fruitier", uniteRendement: "kg_arbre", vivace: true, aPlanifier: false }}
          onCreated={fetchData}
          triggerLabel="Ajouter une espèce"
        />
      </div>

      <DataTable
        columns={columnsAvecAvis}
        data={especesAffichees}
        isLoading={isLoading}
        showPagination={true}
        pageSize={50}
        onRefresh={fetchData}
        onRowClick={openDetail}
        onSearch={setRecherche}
        searchValue={recherche}
        searchPlaceholder="Espèce ou variété..."
        emptyMessage="Aucune espèce trouvée."
      />

      <AvisDialog
        refType="ESPECE"
        refId={avisRef?.id ?? null}
        nom={avisRef?.nom ?? avisRef?.id}
        open={avisRef !== null}
        onOpenChange={(o) => !o && setAvisRef(null)}
        onSaved={fetchData}
      />

      {/* Sheet fiche espece */}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="right" className="sm:max-w-md overflow-y-auto">
          {detailLoading ? (
            <div className="flex items-center justify-center h-40">
              <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
            </div>
          ) : detail ? (
            <>
              <SheetHeader>
                <div className="flex items-center gap-2">
                  {(detail.couleur || detail.famille?.couleur) && (
                    <div
                      className="w-4 h-4 rounded-full flex-shrink-0"
                      style={{ backgroundColor: detail.couleur || detail.famille?.couleur || "#888" }}
                    />
                  )}
                  <SheetTitle className="text-left">{detail.nom ?? detail.id}</SheetTitle>
                </div>
                <SheetDescription className="text-left">
                  {detail.nomLatin && <span className="italic">{detail.nomLatin}</span>}
                  {detail.nomLatin && " — "}
                  {libelleTypeEspece(detail.type)}
                </SheetDescription>
              </SheetHeader>

              <div className="mt-4 space-y-4">
                {/* Infos générales */}
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-muted-foreground text-xs">Famille</p>
                    {/* QA Hélène 2026-05-15 — Bug #17 : afficher le nom
                        FR de la famille (Rosacées) plutôt que le binom
                        latin (Rosaceae) — cohérent avec la table. */}
                    <p className="font-medium">{detail.famille?.nomFr || detail.familleId || "-"}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground text-xs">Catégorie</p>
                    <p className="font-medium">{libelleCategorieEspece(detail.categorie) || "-"}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground text-xs">Rendement</p>
                    {/* Même logique d'unité que la colonne du tableau (V2 Bug 5) :
                        les arbres sont en kg/arbre, pas en kg/m². */}
                    <p className="font-medium">
                      {/* D358 — un rendement de 0 est une valeur, pas une absence. */}
                      {detail.rendement == null
                        ? "-"
                        : `${detail.rendement.toLocaleString("fr-FR")} ${libelleUniteRendement((detail as { uniteRendement?: string }).uniteRendement)}`}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground text-xs">Besoin eau</p>
                    <BesoinsEau val={detail.besoinEau} />
                  </div>
                  <div>
                    <p className="text-muted-foreground text-xs">Vivace</p>
                    <p className="font-medium">{detail.vivace ? "Oui" : "Non"}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground text-xs">Cultures</p>
                    <p className="font-medium">{detail._count.cultures}</p>
                  </div>
                </div>

                {/* Variétés */}
                <div>
                  <h3 className="text-sm font-semibold mb-2">
                    Variétés ({detail.varietes.length})
                  </h3>
                  {detail.varietes.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Aucune variété</p>
                  ) : (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {varietesDeLaFiche.map((v) => (
                        <div
                          key={v.id}
                          className={`flex items-center justify-between text-sm p-2 rounded-md border ${
                            v.id === varieteCherchee ? "bg-amber-100" : "bg-slate-50"
                          }`}
                        >
                          <span className="font-medium">{v.nom ?? v.id}</span>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            {v.precocite && <Badge variant="outline" className="text-[10px] px-1.5 py-0">{v.precocite}</Badge>}
                            {v.fournisseur && <span>{v.fournisseur.nom}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* ITPs */}
                {detail.itps.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold mb-2">
                      Itinéraires techniques ({detail.itps.length})
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {detail.itps.map((itp) => (
                        <Badge key={itp.id} variant="secondary" className="text-xs">
                          {itp.nom || itp.id}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                {/* QA 2026-07-30 — Le bouton « Ouvrir la fiche complète »
                    laissait croire à une fiche verger : il ouvre en réalité le
                    formulaire d'édition du référentiel botanique, partagé avec
                    le maraîchage. On annonce désormais la destination au lieu
                    de faire sortir l'utilisateur du module par surprise. */}
                <div className="pt-2 border-t space-y-2">
                  <p className="text-xs text-muted-foreground">
                    Le référentiel botanique est commun à tous les modules : l&apos;édition de
                    cette espèce se fait depuis Maraîchage.
                  </p>
                  <Link href={varieteCherchee ? lienVarieteFicheEspece(detail.id, varieteCherchee) : lienFicheEspece(detail.id)}>
                    <Button variant="outline" size="sm" className="w-full gap-2">
                      <ExternalLink className="h-3.5 w-3.5" />
                      Modifier l&apos;espèce (module Maraîchage)
                    </Button>
                  </Link>
                </div>
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  )
}

// ============================================================================
// Bug #4 — Sous-référentiels Porte-greffes / Bioagresseurs / Essences
// ============================================================================

type PorteGreffeRow = {
  id: string
  nom: string
  vigueur: number
  precocite: number
  sensibilites: string[]
  drageonnement: boolean
  especesCompatibles: string[]
  /** Noms affichés, alignés sur `especesCompatibles` (clés du référentiel). */
  especesCompatiblesLibelles?: string[]
  notes: string | null
  userId: string | null
  partageCommunaute: boolean
  avisStats?: AvisStatsListe
}

function PorteGreffesReferentiel() {
  const { toast } = useToast()
  const { data: session } = useSession()
  const currentUserId = session?.user?.id
  const { contexte } = useExploitation()
  const proprietaireId = contexte?.tenantId ?? null
  const [data, setData] = React.useState<PorteGreffeRow[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [nonLu, setNonLu] = React.useState(false)
  const [filtreOrigine, setFiltreOrigine] = React.useState<FiltreOrigineValue>("tout")
  const [avisRef, setAvisRef] = React.useState<PorteGreffeRow | null>(null)
  // Fiche ouverte : l'entrée à modifier, "nouveau" pour une création.
  const [fiche, setFiche] = React.useState<PorteGreffeRow | "nouveau" | null>(null)

  const fetchData = React.useCallback(() => {
    setIsLoading(true)
    fetch("/api/verger/porte-greffes?avis=1")
      .then((r) => { if (!r.ok) throw new Error("Lecture refusée"); return r.json() })
      .then((res) => { setData(res?.data ?? []); setNonLu(false) })
      .catch(() => setNonLu(true))
      .finally(() => setIsLoading(false))
  }, [])

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  const actionsListe = useReferentielActions("/api/verger/porte-greffes", fetchData, toast)
  const actions = {
    ...actionsListe,
    edit: (id: string) => setFiche(data.find((pg) => pg.id === id) ?? null),
  }

  const columns: ColumnDef<PorteGreffeRow>[] = [
    { accessorKey: "nom", header: "Nom", cell: ({ getValue }) => <span className="font-medium">{getValue() as string}</span> },
    { accessorKey: "vigueur", header: "Vigueur", cell: ({ getValue }) => `${getValue()}/5` },
    { accessorKey: "precocite", header: "Précocité", cell: ({ getValue }) => `${getValue()}/5` },
    {
      // La recherche lit ce que la colonne montre : les noms, pas les clés du référentiel.
      id: "especesCompatibles",
      accessorFn: (pg) => pg.especesCompatiblesLibelles ?? pg.especesCompatibles ?? [],
      header: "Espèces compatibles",
      cell: ({ getValue }) => {
        const arr = getValue() as string[]
        if (arr.length === 0) return <span className="text-muted-foreground">—</span>
        return <span className="text-xs"><ListeRepliable elements={arr} limite={3} nom="éléments" separateur=", ">{(nom) => nom}</ListeRepliable></span>
      },
    },
    {
      id: "sensibilites",
      accessorFn: (pg) => (pg.sensibilites ?? []).map(humaniseSlug),
      header: "Sensibilités",
      cell: ({ getValue }) => {
        const arr = getValue() as string[]
        if (arr.length === 0) return <span className="text-muted-foreground">—</span>
        return <span className="text-xs">{arr.join(", ")}</span>
      },
    },
    { accessorKey: "drageonnement", header: "Drageonne", cell: ({ getValue }) => (getValue() ? "Oui" : "Non") },
    {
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
    },
    makeOrigineColumn<PorteGreffeRow>((r) => r.nom, currentUserId, actions, "PORTE_GREFFE", proprietaireId),
  ]

  return (
    <>
      <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
        <FiltreOrigine value={filtreOrigine} onChange={setFiltreOrigine} labelPerso="Mes entrées" />
        <Button size="sm" variant="outline" onClick={() => setFiche("nouveau")}>
          <Plus className="h-4 w-4 mr-1" />
          Ajouter un porte-greffe
        </Button>
      </div>
      {nonLu ? <EchecChargement message="Les porte-greffes n’ont pas pu être lus." onReessayer={fetchData} /> : <DataTable
        columns={columns}
        data={filtrerParOrigine(data, filtreOrigine, proprietaireId)}
        isLoading={isLoading}
        showPagination={false}
        searchPlaceholder="Rechercher un porte-greffe..."
        emptyMessage="Aucun porte-greffe en référentiel."
      />}
      <PorteGreffeDialog
        open={fiche !== null}
        onOpenChange={(o) => !o && setFiche(null)}
        porteGreffe={fiche === "nouveau" ? null : fiche}
        sensibilitesProposees={SENSIBILITES_PORTE_GREFFE}
        libelleSensibilite={humaniseSlug}
        onSaved={fetchData}
      />
      <AvisDialog
        refType="PORTE_GREFFE"
        refId={avisRef?.id ?? null}
        nom={avisRef?.nom}
        open={avisRef !== null}
        onOpenChange={(o) => !o && setAvisRef(null)}
        onSaved={fetchData}
      />
    </>
  )
}

type BioagresseurRow = {
  id: string
  nomCommun: string
  nomLatin: string
  type: string
  organeCible: string
  periodePression: string[]
  methodesPbi: string[]
  seuilNuisibilite: string | null
  especesCibles: string[]
}

function BioagresseursReferentiel() {
  const [data, setData] = React.useState<BioagresseurRow[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [nonLu, setNonLu] = React.useState(false)

  const fetchData = React.useCallback(() => {
    setIsLoading(true)
    fetch("/api/verger/bioagresseurs")
      .then((r) => { if (!r.ok) throw new Error("Lecture refusée"); return r.json() })
      .then((res) => { setData(res?.data ?? []); setNonLu(false) })
      .catch(() => setNonLu(true))
      .finally(() => setIsLoading(false))
  }, [])

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  const columns: ColumnDef<BioagresseurRow>[] = [
    {
      accessorKey: "nomCommun",
      header: "Bioagresseur",
      cell: ({ row }) => (
        <div>
          <div className="font-medium">{row.original.nomCommun}</div>
          <div className="text-xs text-muted-foreground italic">{row.original.nomLatin}</div>
        </div>
      ),
    },
    {
      accessorKey: "type",
      header: "Type",
      cell: ({ getValue }) => {
        const t = getValue() as string
        const color = t === "Maladie" ? "bg-red-100 text-red-700" : t === "Ravageur" ? "bg-orange-100 text-orange-700" : "bg-slate-100 text-slate-700"
        return <Badge variant="outline" className={color}>{t}</Badge>
      },
    },
    { accessorKey: "organeCible", header: "Organe cible" },
    {
      accessorKey: "periodePression",
      header: "Période",
      cell: ({ getValue }) => (((getValue() as string[]) ?? []).join(", ") || "—"),
    },
    {
      id: "methodesPbi",
      accessorFn: (b) => (b.methodesPbi ?? []).map(humaniseSlug),
      header: "Méthodes biocontrôle",
      cell: ({ getValue }) => {
        const arr = getValue() as string[]
        return arr.length > 0 ? <ListeRepliable elements={arr} limite={3} nom="éléments" separateur=", ">{(nom) => nom}</ListeRepliable> : "—"
      },
    },
    {
      accessorKey: "especesCibles",
      header: "Cibles",
      cell: ({ getValue }) => {
        const arr = (getValue() as string[]) ?? []
        return <span className="text-xs"><ListeRepliable elements={arr} limite={3} nom="éléments" separateur=", ">{(nom) => nom}</ListeRepliable></span>
      },
    },
  ]

  if (nonLu) return <EchecChargement message="Les bioagresseurs n’ont pas pu être lus." onReessayer={fetchData} />

  return (
    <DataTable
      columns={columns}
      data={data}
      isLoading={isLoading}
      showPagination={false}
      searchPlaceholder="Rechercher un bioagresseur..."
      emptyMessage="Aucun bioagresseur en référentiel."
    />
  )
}

type EssenceBocageRow = {
  id: string
  nomCommun: string
  nomLatin: string
  hauteurM: number
  croissance: string
  roles: string[]
  persistant: boolean
  epineux: boolean
  userId: string | null
  partageCommunaute: boolean
}

function EssencesReferentiel() {
  const { toast } = useToast()
  const { data: session } = useSession()
  const currentUserId = session?.user?.id
  const { contexte } = useExploitation()
  const proprietaireId = contexte?.tenantId ?? null
  const [data, setData] = React.useState<EssenceBocageRow[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [nonLu, setNonLu] = React.useState(false)
  const [filtreOrigine, setFiltreOrigine] = React.useState<FiltreOrigineValue>("tout")

  const fetchData = React.useCallback(() => {
    setIsLoading(true)
    fetch("/api/verger/essences-bocageres")
      .then((r) => { if (!r.ok) throw new Error("Lecture refusée"); return r.json() })
      .then((res) => { setData(res?.data ?? []); setNonLu(false) })
      .catch(() => setNonLu(true))
      .finally(() => setIsLoading(false))
  }, [])

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  const actions = useReferentielActions("/api/verger/essences-bocageres", fetchData, toast)

  const columns: ColumnDef<EssenceBocageRow>[] = [
    {
      accessorKey: "nomCommun",
      header: "Essence",
      cell: ({ row }) => (
        <div>
          <div className="font-medium">{row.original.nomCommun}</div>
          <div className="text-xs text-muted-foreground italic">{row.original.nomLatin}</div>
        </div>
      ),
    },
    { accessorKey: "hauteurM", header: "Hauteur (m)", cell: ({ getValue }) => `${formatNombre(Number(getValue()), 2)} m` },
    { accessorKey: "croissance", header: "Croissance" },
    {
      id: "roles",
      accessorFn: (e) => (e.roles ?? []).map((r) => libelleForesterie(r)),
      header: "Rôles écologiques",
      cell: ({ getValue }) => {
        const arr = getValue() as string[]
        return (
          <div className="flex flex-wrap gap-1">
            <ListeRepliable elements={arr} limite={3} nom="éléments">
              {(r) => <Badge key={r} variant="outline" className="text-[10px] py-0">{r}</Badge>}
            </ListeRepliable>
          </div>
        )
      },
    },
    { accessorKey: "persistant", header: "Persistant", cell: ({ getValue }) => (getValue() ? "Oui" : "—") },
    { accessorKey: "epineux", header: "Épineux", cell: ({ getValue }) => (getValue() ? "Oui" : "—") },
    makeOrigineColumn<EssenceBocageRow>((r) => r.nomCommun, currentUserId, actions, undefined, proprietaireId),
  ]

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <FiltreOrigine value={filtreOrigine} onChange={setFiltreOrigine} labelPerso="Mes entrées" />
        <AjoutReferentielDialog
          titre="Ajouter une essence bocagère"
          apiBase="/api/verger/essences-bocageres"
          champs={[
            { key: "nomCommun", label: "Nom commun", required: true },
            { key: "nomLatin", label: "Nom latin", required: true },
          ]}
          onCreated={fetchData}
          triggerLabel="Ajouter une essence"
        />
      </div>
      {nonLu ? <EchecChargement message="Les essences n’ont pas pu être lues." onReessayer={fetchData} /> : <DataTable
        columns={columns}
        data={filtrerParOrigine(data, filtreOrigine, proprietaireId)}
        isLoading={isLoading}
        showPagination={false}
        onRefresh={fetchData}
        searchPlaceholder="Rechercher une essence..."
        emptyMessage="Aucune essence en référentiel."
      />}
    </div>
  )
}

// ============================================================================
// Sous-référentiel Essences forestières (table essences_forestieres) —
// harmonisé au modèle communauté/perso.
// ============================================================================

type EssenceForestiereRow = {
  id: string
  nom: string
  nomLatin: string
  categorie: string
  usages: string[]
  croissance: string
  cycleAnsRecolte: number | null
  conseils: string | null
  userId: string | null
  partageCommunaute: boolean
}

function EssencesForestieresReferentiel() {
  const { toast } = useToast()
  const { data: session } = useSession()
  const currentUserId = session?.user?.id
  const { contexte } = useExploitation()
  const proprietaireId = contexte?.tenantId ?? null
  const [data, setData] = React.useState<EssenceForestiereRow[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  const [nonLu, setNonLu] = React.useState(false)
  const [filtreOrigine, setFiltreOrigine] = React.useState<FiltreOrigineValue>("tout")

  const fetchData = React.useCallback(() => {
    setIsLoading(true)
    fetch("/api/verger/essences-forestieres")
      .then((r) => { if (!r.ok) throw new Error("Lecture refusée"); return r.json() })
      .then((res) => { setData(res?.data ?? []); setNonLu(false) })
      .catch(() => setNonLu(true))
      .finally(() => setIsLoading(false))
  }, [])

  React.useEffect(() => {
    fetchData()
  }, [fetchData])

  const actions = useReferentielActions("/api/verger/essences-forestieres", fetchData, toast)

  const columns: ColumnDef<EssenceForestiereRow>[] = [
    {
      accessorKey: "nom",
      header: "Essence",
      cell: ({ row }) => (
        <div>
          <div className="font-medium">{row.original.nom}</div>
          <div className="text-xs text-muted-foreground italic">{row.original.nomLatin}</div>
        </div>
      ),
    },
    {
      accessorKey: "categorie",
      header: "Catégorie",
      cell: ({ getValue }) => libelleForesterie(getValue() as string),
    },
    {
      accessorKey: "croissance",
      header: "Croissance",
      cell: ({ getValue }) => libelleForesterie(getValue() as string),
    },
    {
      id: "usages",
      accessorFn: (e) => (e.usages ?? []).map((u) => libelleForesterie(u)),
      header: "Usages",
      cell: ({ getValue }) => {
        const arr = getValue() as string[]
        if (arr.length === 0) return <span className="text-muted-foreground">—</span>
        return (
          <div className="flex flex-wrap gap-1">
            <ListeRepliable elements={arr} limite={3} nom="éléments">
              {(u) => <Badge key={u} variant="outline" className="text-[10px] py-0">{u}</Badge>}
            </ListeRepliable>
          </div>
        )
      },
    },
    {
      accessorKey: "cycleAnsRecolte",
      header: "Cycle (ans)",
      cell: ({ getValue }) => {
        const v = getValue() as number | null
        return v != null ? `${v}` : "—"
      },
    },
    makeOrigineColumn<EssenceForestiereRow>((r) => r.nom, currentUserId, actions, undefined, proprietaireId),
  ]

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <FiltreOrigine value={filtreOrigine} onChange={setFiltreOrigine} labelPerso="Mes entrées" />
        <AjoutReferentielDialog
          titre="Ajouter une essence forestière"
          apiBase="/api/verger/essences-forestieres"
          champs={[
            { key: "nom", label: "Nom commun", required: true },
            { key: "nomLatin", label: "Nom latin", required: true },
            {
              key: "categorie",
              label: "Catégorie",
              type: "select",
              defaut: "feuillu",
              options: [
                { value: "feuillu", label: "Feuillu" },
                { value: "resineux", label: "Résineux" },
                { value: "fruitier", label: "Fruitier" },
                { value: "petit_fruit", label: "Petit fruit" },
              ],
            },
          ]}
          onCreated={fetchData}
          triggerLabel="Ajouter une essence"
        />
      </div>
      {nonLu ? <EchecChargement message="Les essences forestières n’ont pas pu être lues." onReessayer={fetchData} /> : <DataTable
        columns={columns}
        data={filtrerParOrigine(data, filtreOrigine, proprietaireId)}
        isLoading={isLoading}
        showPagination={false}
        onRefresh={fetchData}
        searchPlaceholder="Rechercher une essence forestière..."
        emptyMessage="Aucune essence forestière en référentiel."
      />}
    </div>
  )
}
