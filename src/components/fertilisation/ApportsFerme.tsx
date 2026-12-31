"use client"

/**
 * Ce que chaque planche a reçu en azote, en phosphore et en potasse sur une
 * saison. Affiché dans l'onglet Terrain du maraîchage et sur sa propre page.
 */

import * as React from "react"
import Link from "next/link"
import { ColumnDef } from "@tanstack/react-table"
import { Plus } from "lucide-react"

import { telechargerCsv } from "@/app/maraichage/planification/export-csv"
import { ErreurChargementPlanification, SelecteurAnneePlanification } from "@/components/maraichage/SelecteurAnneePlanification"
import { DataTable } from "@/components/tables/DataTable"
import { Button } from "@/components/ui/button"
import { useAnneePlanification, useChargementPlanification } from "@/hooks/use-annee-planification"
import { formatGParM2, formatKg, texteElements } from "@/lib/fertilisation/affichage"
import { ELEMENTS, gParM2, LIBELLES_ELEMENTS, LIBELLES_ELEMENTS_ASCII, type Element } from "@/lib/fertilisation/quantites"
import type { ApportsPlanche, SyntheseApports } from "@/lib/fertilisation/synthese"
import { formatNombre } from "@/lib/format-utils"
import { lienPlanche } from "@/lib/planches/lien"

const SANS_PLANCHE = "Sans planche"
const LIEN_NOTER = `/interventions?prefill=${encodeURIComponent("type=fertilisation")}`
const AUCUNE_LIGNE: ApportsPlanche[] = []

function CelluleElement({ ligne, element }: { ligne: ApportsPlanche; element: Element }) {
  const kg = ligne.total[element]
  const partiel = ligne.total.partiels.includes(element)
  if (partiel && kg === 0) return <span className="text-slate-600">non compté</span>
  const dose = gParM2(kg, ligne.surfaceM2)
  return (
    <span className="tabular-nums">
      {partiel ? "au moins " : ""}{formatKg(kg)}
      {dose !== null && <span className="block text-xs text-slate-600">{formatGParM2(dose)}</span>}
    </span>
  )
}

const colonnes: ColumnDef<ApportsPlanche>[] = [
  {
    id: "planche",
    accessorFn: (l) => l.plancheNom ?? SANS_PLANCHE,
    header: "Planche",
    cell: ({ row }) => {
      const l = row.original
      return l.plancheId === null || l.plancheNom === null
        ? <span className="text-slate-600">{SANS_PLANCHE}</span>
        : <Link href={lienPlanche({ plancheRef: l.plancheId, plancheId: l.plancheNom })} className="font-medium text-green-700 underline-offset-4 hover:underline">{l.plancheNom}</Link>
    },
  },
  {
    id: "surface",
    accessorFn: (l) => l.surfaceM2 ?? -1,
    header: "Surface",
    cell: ({ row }) => (row.original.surfaceM2 === null ? "—" : <span className="tabular-nums">{formatNombre(row.original.surfaceM2, 1)} m²</span>),
  },
  {
    id: "apports",
    accessorFn: (l) => l.total.apports,
    header: "Apports",
    cell: ({ row }) => {
      const l = row.original
      return (
        <span className="tabular-nums">
          {formatNombre(l.total.apports)}
          {l.nonComptes > 0 && <span className="block text-xs text-slate-600">dont {formatNombre(l.nonComptes)} non compté{l.nonComptes > 1 ? "s" : ""}</span>}
        </span>
      )
    },
  },
  ...ELEMENTS.map((element): ColumnDef<ApportsPlanche> => ({
    id: element,
    accessorFn: (l) => l.total[element],
    header: LIBELLES_ELEMENTS[element],
    cell: ({ row }) => <CelluleElement ligne={row.original} element={element} />,
  })),
]

const arrondi = (n: number, decimales: number): number => Number(n.toFixed(decimales))

/** Lignes du fichier CSV : une planche par ligne, kilos puis doses au mètre carré. */
export function lignesCsvApports(lignes: readonly ApportsPlanche[]): (string | number | null)[][] {
  return [
    [
      "Planche", "Surface (m2)", "Apports", "Apports non comptés",
      ...ELEMENTS.map((e) => `${LIBELLES_ELEMENTS_ASCII[e]} (kg)`),
      ...ELEMENTS.map((e) => `${LIBELLES_ELEMENTS_ASCII[e]} (g/m2)`),
      "Total partiel",
    ],
    ...lignes.map((l) => [
      l.plancheNom ?? SANS_PLANCHE,
      l.surfaceM2 === null ? null : arrondi(l.surfaceM2, 2),
      l.total.apports,
      l.nonComptes,
      ...ELEMENTS.map((e) => arrondi(l.total[e], 3)),
      ...ELEMENTS.map((e) => {
        const dose = gParM2(l.total[e], l.surfaceM2)
        return dose === null ? null : arrondi(dose, 1)
      }),
      l.total.partiels.map((e) => LIBELLES_ELEMENTS_ASCII[e]).join(" "),
    ]),
  ]
}

export function ApportsFerme() {
  const { annee, definirAnnee, annees, pret } = useAnneePlanification()
  const { resultat, chargement, erreur, recharger } = useChargementPlanification<SyntheseApports>(
    pret ? `/api/maraichage/fertilisation?annee=${annee}` : null,
    null,
  )
  const lignes = resultat?.planches ?? AUCUNE_LIGNE
  const planches = lignes.filter((l) => l.plancheId !== null).length

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-prose text-sm text-slate-700">
          Azote (N), phosphore (P₂O₅) et potasse (K₂O) reçus par chaque planche, calculés d’après les fertilisations
          notées dans Interventions et les teneurs du catalogue.
        </p>
        <div className="flex items-center gap-2">
          <SelecteurAnneePlanification annee={annee} annees={annees} onChange={definirAnnee} />
          <Button asChild size="sm">
            <Link href={LIEN_NOTER}>
              <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
              Noter une fertilisation
            </Link>
          </Button>
        </div>
      </div>

      {erreur && (
        <ErreurChargementPlanification
          message={`Les apports de ${annee} n’ont pas pu être calculés.`}
          onReessayer={recharger}
          className="mb-0"
        />
      )}

      {resultat && resultat.total.apports > 0 && (
        <p className="text-sm text-slate-900" aria-live="polite">
          <span className="font-medium">
            {formatNombre(resultat.total.apports)} apport{resultat.total.apports > 1 ? "s" : ""} en {resultat.annee}
            {planches > 0 ? ` sur ${formatNombre(planches)} planche${planches > 1 ? "s" : ""}` : ""} :
          </span>{" "}
          <span className="tabular-nums">{texteElements(resultat.total)}</span>.
          {resultat.nonComptes > 0 && (
            <span className="text-slate-600">
              {" "}{formatNombre(resultat.nonComptes)} apport{resultat.nonComptes > 1 ? "s n’ont" : " n’a"} pas pu être compté{resultat.nonComptes > 1 ? "s" : ""} (produit
              hors catalogue, quantité ou densité manquante) : ces totaux sont des minimums.
            </span>
          )}
        </p>
      )}

      <DataTable
        columns={colonnes}
        data={lignes}
        isLoading={chargement && !erreur}
        pageCount={1}
        pageIndex={0}
        pageSize={lignes.length || 50}
        onPaginationChange={() => {}}
        onRefresh={recharger}
        onExport={(affichees) => telechargerCsv(`fertilisation-${annee}.csv`, lignesCsvApports(affichees))}
        searchPlaceholder="Rechercher une planche…"
        emptyMessage={erreur ? "Calcul impossible." : `Aucune fertilisation notée en ${annee}.`}
      />

      <p className="max-w-prose text-xs text-slate-600">
        Teneurs en % du produit brut, comme sur une étiquette ; 10 g/m² équivalent à 100 kg/ha. Le détail de chaque
        apport se lit dans l’historique de la planche.
      </p>
    </div>
  )
}
