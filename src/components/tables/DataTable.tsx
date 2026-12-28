"use client"

/**
 * DataTable générique
 * Basé sur TanStack Table avec toutes les features du PotaWidget Qt
 */

import * as React from "react"
import {
  ColumnDef,
  ColumnFiltersState,
  SortingState,
  VisibilityState,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table"
import { comparerTexte, contientTexte } from "@/lib/recherche/texte"
import type { RowData } from "@tanstack/react-table"

declare module "@tanstack/react-table" {
  // Classe appliquée à l'en-tête ET aux cellules d'une colonne : permet de
  // masquer les colonnes secondaires sur mobile ("hidden md:table-cell")
  // plutôt que d'imposer un long défilement horizontal à 375 px (cmsp5yry4).
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    className?: string
  }
}
import {
  ArrowUpDown,
  ChevronDown,
  Plus,
  Search,
  Download,
  RefreshCw,
  Pencil,
  Trash2,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Skeleton } from "@/components/ui/skeleton"
import { Checkbox } from "@/components/ui/checkbox"
import { FOCUS_INTERIEUR, surActivation } from "@/lib/clavier"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { useTelephone } from "@/hooks/use-telephone"

/** Sens de tri annoncé par l'en-tête de colonne. */
const SENS_TRI = { asc: "ascending", desc: "descending", aucun: undefined } as const

/** Ce que la recherche et le tri lisent d'une ligne, quel que soit le tableau. */
interface LigneLue { getValue: (colonne: string) => unknown }

/** Recherche de la barre d'outils : ni accents ni casse, sur les textes et les nombres. */
const rechercheSansAccent = (ligne: LigneLue, colonne: string, saisie: unknown): boolean => {
  const lue = ligne.getValue(colonne)
  // Une colonne qui affiche une liste (« Pommier, Poirier ») se cherche aussi.
  const valeur = Array.isArray(lue) ? lue.filter((v) => typeof v === "string").join(", ") : lue
  return (typeof valeur === "string" || typeof valeur === "number") && contientTexte(valeur, String(saisie ?? ""))
}

/** Tri d'une colonne sans règle propre : les textes dans l'ordre alphabétique français. */
const triParDefaut = (a: LigneLue, b: LigneLue, colonne: string): number => {
  const x = a.getValue(colonne) as string | number | null | undefined
  const y = b.getValue(colonne) as string | number | null | undefined
  if (typeof x === "string" && typeof y === "string") return comparerTexte(x, y)
  // Une case vide se range avant toute valeur, comme un zéro.
  if (x == null || y == null) return x == null ? (y == null ? 0 : -1) : 1
  return x === y ? 0 : x > y ? 1 : -1
}
const COLONNE_PAR_DEFAUT = { sortingFn: triParDefaut }

interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[]
  data: TData[]
  isLoading?: boolean
  // Pagination
  pageCount?: number
  pageIndex?: number
  pageSize?: number
  onPaginationChange?: (pageIndex: number, pageSize: number) => void
  // Recherche côté serveur (si fourni, remplace le globalFilter client)
  onSearch?: (search: string) => void
  searchValue?: string
  // Actions
  onAdd?: () => void
  onRefresh?: () => void
  /**
   * Reçoit les lignes affichables après la recherche et les filtres du tableau,
   * dans l'ordre du tri, toutes pages confondues : l'export porte ce que l'écran
   * montre (FB-R7VW9Y). Un écran paginé par le serveur relit lui-même sa liste.
   */
  onExport?: (lignes: TData[]) => void
  onRowClick?: (row: TData) => void
  onRowEdit?: (row: TData) => void
  onRowDelete?: (row: TData) => void
  /**
   * Liste paginée par le serveur : le tri lui est demandé (l'écran relit la
   * page 1 dans l'ordre voulu) au lieu de trier les seules lignes chargées.
   * Les colonnes que le serveur ne sait pas trier portent `enableSorting: false`.
   */
  onTriServeur?: (tri: SortingState) => void
  rowEditLabel?: string
  // Personnalisation
  title?: string
  searchPlaceholder?: string
  emptyMessage?: string
  showColumnToggle?: boolean
  showSearch?: boolean
  showPagination?: boolean
  // Largeur minimale du tableau (ex. "min-w-[820px]") : sans elle, un tableau
  // large se compresse sur mobile au lieu de déborder dans le conteneur
  // overflow-auto déjà présent (cmsoayr7d).
  tableClassName?: string
  // Sélection multiple (opt-in) : ajoute une colonne de cases à cocher et une
  // barre d'actions groupées au-dessus du tableau quand au moins une ligne est
  // sélectionnée. `bulkActions` reçoit les lignes sélectionnées (sur l'ensemble
  // des pages du jeu filtré) et un rappel pour vider la sélection.
  enableRowSelection?: boolean
  /**
   * Identité d'une ligne. Sans elle, la sélection suit la POSITION : après un
   * filtre ou un rechargement, la case cochée désigne une autre ligne (D162).
   */
  getRowId?: (row: TData, index: number) => string
  bulkActions?: (selectedRows: TData[], clearSelection: () => void) => React.ReactNode
  /** Reçoit les lignes cochées, dans l'ordre visible : une action hors du tableau peut porter sur elles. */
  onSelectionChange?: (rows: TData[]) => void
  /**
   * Au téléphone (sous 640 px), une carte par ligne à la place du tableau : la
   * consigne et son bouton tiennent ensemble, sans défilement horizontal.
   */
  renderCarte?: (row: TData) => React.ReactNode
  // Lignes réellement affichables après la recherche et les filtres du tableau,
  // dans l'ordre du tri visible (toutes pages confondues). Sert aux actions
  // calculées hors du tableau, qui sinon ignorent la recherche (FB-AJYAIU) ou
  // l'ordre du rang. Passer un rappel stable (setState).
  onFilteredRowsChange?: (rows: TData[]) => void
}

export function DataTable<TData, TValue>({
  columns,
  data,
  isLoading = false,
  pageCount,
  pageIndex = 0,
  pageSize = 50,
  onPaginationChange,
  onSearch,
  searchValue,
  onAdd,
  onRefresh,
  onExport,
  onRowClick,
  onRowEdit,
  onRowDelete,
  onTriServeur,
  rowEditLabel = "Modifier",
  title,
  searchPlaceholder = "Rechercher...",
  emptyMessage = "Aucun résultat.",
  showColumnToggle = true,
  showSearch = true,
  showPagination = true,
  tableClassName,
  enableRowSelection = false,
  getRowId,
  bulkActions,
  onSelectionChange,
  renderCarte,
  onFilteredRowsChange,
}: DataTableProps<TData, TValue>) {
  const enCartes = useTelephone() && renderCarte !== undefined
  // En consultation (FB-MEN7W7) : ni ajout, ni suppression, ni action groupée ; la fiche s'ouvre pour être lue.
  const peutEcrire = usePeutEcrire()
  if (!peutEcrire) {
    onAdd = undefined
    onRowDelete = undefined
    enableRowSelection = false
    rowEditLabel = "Voir"
  }
  const [sorting, setSorting] = React.useState<SortingState>([])
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>([])
  const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>({})
  const [rowSelection, setRowSelection] = React.useState({})
  const [globalFilter, setGlobalFilter] = React.useState("")

  // Pagination state interne pour mode client (quand pas de onPaginationChange)
  const [paginationState, setPaginationState] = React.useState({
    pageIndex: pageIndex,
    pageSize: pageSize,
  })

  // « Aucune planche. Ajoutez la première. » s'affichait pour une faute de frappe
  // dans la recherche (même cause que FB-ADYXIS et FB-1SJ7DV). Une recherche faite
  // par le serveur garde le message de sa page.
  const rechercheSansResultat = !onSearch && globalFilter.trim() !== "" && data.length > 0

  // Ajouter une colonne d'actions si des handlers sont fournis
  const columnsWithActions = React.useMemo(() => {
    const withSelection: ColumnDef<TData, TValue>[] = enableRowSelection
      ? [
          {
            id: "select",
            header: ({ table }) => (
              <div onClick={(e) => e.stopPropagation()}>
                <Checkbox
                  checked={
                    table.getIsAllRowsSelected() ||
                    (table.getIsSomeRowsSelected() && "indeterminate")
                  }
                  onCheckedChange={(value) => table.toggleAllRowsSelected(!!value)}
                  aria-label="Tout sélectionner (résultats filtrés)"
                />
              </div>
            ),
            cell: ({ row }) => (
              <div onClick={(e) => e.stopPropagation()}>
                <Checkbox
                  checked={row.getIsSelected()}
                  onCheckedChange={(value) => row.toggleSelected(!!value)}
                  aria-label="Sélectionner la ligne"
                />
              </div>
            ),
            enableSorting: false,
            enableHiding: false,
          },
          ...columns,
        ]
      : columns

    if (!onRowEdit && !onRowDelete) return withSelection

    const actionsColumn: ColumnDef<TData, TValue> = {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        return (
          // pr-16 : la bulle de l'assistant est fixe dans le coin bas droit de
          // l'écran (3 rem + 1 rem de retrait). Sans ce retrait, la corbeille
          // de la ligne qui passe à sa hauteur est dessous, à toute position
          // de défilement (la marge basse de la page ne dégage que la fin).
          <div className="flex items-center gap-1 pr-16" onClick={(e) => e.stopPropagation()}>
            {onRowEdit && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0 hover:bg-blue-100 hover:text-blue-600"
                onClick={() => onRowEdit(row.original)}
                title={rowEditLabel}
                aria-label={rowEditLabel}
              >
                <Pencil className="h-4 w-4" />
              </Button>
            )}
            {onRowDelete && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0 hover:bg-red-100 hover:text-red-600"
                onClick={() => onRowDelete(row.original)}
                title="Supprimer"
                aria-label="Supprimer"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
        )
      },
      enableSorting: false,
      enableHiding: false,
    }

    return [...withSelection, actionsColumn]
  }, [columns, onRowEdit, onRowDelete, rowEditLabel, enableRowSelection])

  const table = useReactTable({
    data,
    getRowId,
    columns: columnsWithActions,
    globalFilterFn: rechercheSansAccent,
    // Par défaut, seule la première ligne décidait des colonnes où chercher : un
    // premier animal sans nom suffisait à rendre tous les autres noms introuvables.
    getColumnCanGlobalFilter: (colonne) => !!colonne.accessorFn,
    defaultColumn: COLONNE_PAR_DEFAUT,
    pageCount,
    state: {
      sorting,
      columnFilters,
      columnVisibility,
      rowSelection,
      globalFilter,
      pagination: onPaginationChange ? { pageIndex, pageSize } : paginationState,
    },
    onSortingChange: onTriServeur ? (updater) => {
      const suivant = typeof updater === 'function' ? updater(sorting) : updater
      setSorting(suivant)
      onTriServeur(suivant)
    } : setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    onGlobalFilterChange: setGlobalFilter,
    onPaginationChange: onPaginationChange ? (updater) => {
      // Page suivante calculée depuis la page AFFICHÉE (celle du parent), pas
      // depuis l'état interne : quand un filtre remet le parent en page 1,
      // l'état interne gardait l'ancienne page et « Suivant » en sautait une.
      const newState = typeof updater === 'function'
        ? updater({ pageIndex, pageSize })
        : updater
      setPaginationState(newState)
      onPaginationChange?.(newState.pageIndex, newState.pageSize)
    } : setPaginationState,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    manualPagination: !!onPaginationChange,
    // Tri demandé au serveur : trier la seule page chargée laissait les plus
    // petits numéros sur la dernière page (équipe debug, D308).
    manualSorting: !!onTriServeur,
  })

  const lignesTriees = table.getSortedRowModel().rows
  React.useEffect(() => {
    onFilteredRowsChange?.(lignesTriees.map((row) => row.original))
  }, [lignesTriees, onFilteredRowsChange])

  // Cochées dans l'ordre visible, puis celles que la recherche masque : elles
  // restent cochées, et la barre d'actions dit combien ne se voient pas.
  const cochees = table.getSelectedRowModel().rows
  const { selection, masquees } = React.useMemo(() => {
    const choisies = new Set(cochees.map((row) => row.id))
    const visibles = lignesTriees.filter((row) => choisies.has(row.id))
    const vues = new Set(visibles.map((row) => row.id))
    const cachees = cochees.filter((row) => !vues.has(row.id))
    return { selection: [...visibles, ...cachees].map((row) => row.original), masquees: cachees.length }
  }, [cochees, lignesTriees])
  React.useEffect(() => {
    onSelectionChange?.(selection)
  }, [selection, onSelectionChange])

  const rienAAfficher = rechercheSansResultat ? (
    <span className="inline-flex flex-wrap items-center justify-center gap-2">
      Aucune ligne ne correspond à cette recherche.
      <Button variant="outline" size="sm" onClick={() => setGlobalFilter("")}>
        Effacer la recherche
      </Button>
    </span>
  ) : emptyMessage

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      {/* Responsive 360px — recherche + 4 boutons ≈ 640px : wrap (recherche pleine
          largeur, boutons en dessous) au lieu d'être clippés par overflow-x hidden */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex w-full items-center gap-2 sm:w-auto">
          {title && <h2 className="text-lg font-semibold">{title}</h2>}
          {showSearch && (
            <div className="relative w-full sm:w-auto">
              <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder={searchPlaceholder}
                value={onSearch ? (searchValue ?? "") : (globalFilter ?? "")}
                onChange={(e) => {
                  if (onSearch) {
                    onSearch(e.target.value)
                  } else {
                    setGlobalFilter(e.target.value)
                  }
                }}
                className="pl-8 w-full sm:w-[250px]"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onRefresh && (
            // Nommé à l'écran : les messages de panne renvoient à « Actualiser ».
            <Button variant="outline" size="sm" onClick={onRefresh}>
              <RefreshCw className="h-4 w-4 mr-2" />
              Actualiser
            </Button>
          )}
          {onExport && (
            // Pas d'export pendant le chargement : le fichier sortait vide (D141).
            <Button variant="outline" size="sm" onClick={() => onExport(table.getSortedRowModel().rows.map((row) => row.original))} disabled={isLoading}>
              <Download className="h-4 w-4 mr-2" />
              Export
            </Button>
          )}
          {showColumnToggle && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  Colonnes
                  <ChevronDown className="ml-2 h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-[200px]">
                {table
                  .getAllColumns()
                  .filter((column) => column.getCanHide())
                  .map((column) => {
                    // QA Hélène 2026-05-15 — Bug #14 : le menu affichait
                    // `column.id` (accessorKey, ex: "espece") sans
                    // accents au lieu du libellé du header ("Espèce").
                    const header = column.columnDef.header
                    const label =
                      typeof header === "string" && header.length > 0
                        ? header
                        : column.id
                    return (
                      <DropdownMenuCheckboxItem
                        key={column.id}
                        // Colonne réservée au grand écran : la cocher au téléphone ne l'afficherait pas.
                        className={/\bhidden md:table-cell\b/.test(column.columnDef.meta?.className ?? "") ? "max-md:hidden" : undefined}
                        checked={column.getIsVisible()}
                        onCheckedChange={(value) => column.toggleVisibility(!!value)}
                      >
                        {label}
                      </DropdownMenuCheckboxItem>
                    )
                  })}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {onAdd && (
            <Button size="sm" onClick={onAdd}>
              <Plus className="h-4 w-4 mr-2" />
              Ajouter
            </Button>
          )}
        </div>
      </div>

      {/* Barre d'actions groupées (sélection multiple) */}
      {enableRowSelection &&
        bulkActions &&
        selection.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-md border bg-muted/50 px-3 py-2">
            <span className="text-sm font-medium">
              {selection.length} {selection.length > 1 ? "sélectionnés" : "sélectionné"}
              {masquees > 0 && <span className="font-normal text-muted-foreground">, dont {masquees} hors de la liste affichée</span>}
            </span>
            {bulkActions(selection, () => table.resetRowSelection())}
          </div>
        )}

      {enCartes && renderCarte ? (
        <ul className="space-y-2" aria-busy={isLoading}>
          {isLoading ? (
            Array.from({ length: 4 }, (_, i) => <li key={i}><Skeleton className="h-28 w-full" /></li>)
          ) : table.getRowModel().rows.length ? (
            table.getRowModel().rows.map((row) => (
              <li key={row.id} className="flex items-start gap-3 rounded-md border bg-craie p-3">
                {enableRowSelection && (
                  <Checkbox className="mt-1" checked={row.getIsSelected()} onCheckedChange={(value) => row.toggleSelected(!!value)} aria-label="Sélectionner la ligne" />
                )}
                <div className="min-w-0 flex-1">{renderCarte(row.original)}</div>
              </li>
            ))
          ) : (
            <li className="rounded-md border p-6 text-center text-sm">{rienAAfficher}</li>
          )}
        </ul>
      ) : (
      <div className="rounded-md border">
        <Table className={tableClassName}>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    className={header.column.columnDef.meta?.className}
                    aria-sort={SENS_TRI[header.column.getIsSorted() || "aucun"]}
                  >
                    {header.isPlaceholder ? null : header.column.getCanSort() ? (
                      // Un vrai bouton : un `<div onClick>` ne se trie pas au clavier.
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className="flex w-full select-none items-center gap-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        <ArrowUpDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      </button>
                    ) : (
                      flexRender(header.column.columnDef.header, header.getContext())
                    )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {isLoading ? (
              // Skeleton loading
              Array.from({ length: 10 }).map((_, i) => (
                <TableRow key={i}>
                  {columns.map((_, j) => (
                    <TableCell key={j}>
                      <Skeleton className="h-6 w-full" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : table.getRowModel().rows?.length ? (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  data-state={row.getIsSelected() && "selected"}
                  className={onRowClick ? `cursor-pointer hover:bg-muted/50 ${FOCUS_INTERIEUR}` : ""}
                  onClick={() => onRowClick?.(row.original)}
                  // Tab atteint la ligne, Entrée ouvre sa fiche : ces listes n'ont pas d'autre lien vers elle.
                  {...(onRowClick
                    ? { tabIndex: 0, onKeyDown: surActivation(() => onRowClick(row.original)) }
                    : {})}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id} className={cell.column.columnDef.meta?.className}>
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext()
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell
                  colSpan={columnsWithActions.length}
                  className="h-24 text-center"
                >
                  {rienAAfficher}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      )}

      {/* Pagination — masquée pendant le chargement : sinon le compteur
          « 0 résultat(s) » et « Aucun résultat » s'affichaient en même temps
          que le skeleton (bug d'états contradictoires). */}
      {showPagination && !isLoading && (
        // Responsive 360px — compteur + boutons de page wrappent au lieu d'être clippés
        <div className="flex flex-wrap items-center justify-between gap-2 px-2">
          <div className="text-sm text-muted-foreground">
            {table.getFilteredSelectedRowModel().rows.length > 0 && (
              <span>
                {table.getFilteredSelectedRowModel().rows.length} sur{" "}
              </span>
            )}
            {table.getFilteredRowModel().rows.length} résultat{table.getFilteredRowModel().rows.length > 1 ? "s" : ""}
            {/* Liste paginée par le serveur : seules les lignes de la page sont comptées. */}
            {onPaginationChange && (pageCount ?? 1) > 1 ? " sur cette page" : ""}
          </div>
          {(() => {
            // Bug #7 (testeur) — En pagination serveur (`manualPagination`), la
            // recherche est appliquée côté client sur la page déjà chargée. Le
            // `pageCount` serveur reflète le total NON filtré → « Page 1 sur 3 »
            // avec des pages 2/3 vides après filtrage « Concombre ». Quand un
            // filtre global est actif en mode manuel, on pagine sur le jeu
            // filtré (présent en mémoire) au lieu du total serveur.
            const isManual = !!onPaginationChange
            const hasGlobalFilter = !onSearch && (globalFilter ?? "").trim().length > 0
            const filteredCount = table.getFilteredRowModel().rows.length
            const effectivePageCount = isManual && hasGlobalFilter
              ? Math.max(1, Math.ceil(filteredCount / (table.getState().pagination.pageSize || pageSize)))
              : table.getPageCount()
            const currentPageIndex = isManual && hasGlobalFilter
              ? Math.min(table.getState().pagination.pageIndex, effectivePageCount - 1)
              : table.getState().pagination.pageIndex
            const canPrev = isManual && hasGlobalFilter ? currentPageIndex > 0 : table.getCanPreviousPage()
            const canNext = isManual && hasGlobalFilter
              ? currentPageIndex < effectivePageCount - 1
              : table.getCanNextPage()
            return (
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => table.previousPage()}
                  disabled={!canPrev}
                >
                  Précédent
                </Button>
                <span className="text-sm">
                  {/* QA Hélène 2026-05-15 — Bug #19 : sur un tableau vide
                      Recharts pageCount=0 → "Page 1 sur 0". Désormais on
                      affiche "Aucun résultat" dans ce cas. */}
                  {effectivePageCount === 0 || filteredCount === 0 ? (
                    "Aucun résultat"
                  ) : (
                    <>Page {currentPageIndex + 1} sur {effectivePageCount}</>
                  )}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => table.nextPage()}
                  disabled={!canNext}
                >
                  Suivant
                </Button>
              </div>
            )
          })()}
        </div>
      )}
    </div>
  )
}
