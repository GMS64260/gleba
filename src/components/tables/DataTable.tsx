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
  onExport?: () => void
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
  // Lignes réellement affichables après la recherche et les filtres du tableau
  // (toutes pages confondues). Sert aux actions calculées hors du tableau, qui
  // sinon ignorent la recherche (FB-AJYAIU). Passer un rappel stable (setState).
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
  onFilteredRowsChange,
}: DataTableProps<TData, TValue>) {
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

  const lignesFiltrees = table.getFilteredRowModel().rows
  React.useEffect(() => {
    onFilteredRowsChange?.(lignesFiltrees.map((row) => row.original))
  }, [lignesFiltrees, onFilteredRowsChange])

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
            <Button variant="outline" size="sm" onClick={onExport} disabled={isLoading}>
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
        table.getSelectedRowModel().rows.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-md border bg-muted/50 px-3 py-2">
            <span className="text-sm font-medium">
              {table.getSelectedRowModel().rows.length}{" "}
              {table.getSelectedRowModel().rows.length > 1 ? "sélectionnés" : "sélectionné"}
            </span>
            {bulkActions(
              table.getSelectedRowModel().rows.map((row) => row.original),
              () => table.resetRowSelection(),
            )}
          </div>
        )}

      {/* Table */}
      <div className="rounded-md border">
        <Table className={tableClassName}>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead key={header.id} className={header.column.columnDef.meta?.className}>
                    {header.isPlaceholder ? null : (
                      <div
                        className={
                          header.column.getCanSort()
                            ? "flex items-center gap-1 cursor-pointer select-none"
                            : ""
                        }
                        onClick={header.column.getToggleSortingHandler()}
                      >
                        {flexRender(
                          header.column.columnDef.header,
                          header.getContext()
                        )}
                        {header.column.getCanSort() && (
                          <ArrowUpDown className="h-4 w-4 text-muted-foreground" />
                        )}
                      </div>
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
                  className={onRowClick ? "cursor-pointer hover:bg-muted/50" : ""}
                  onClick={() => onRowClick?.(row.original)}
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
                  {emptyMessage}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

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
