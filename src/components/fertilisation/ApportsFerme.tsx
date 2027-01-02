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
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { BilanFerme, PrudenceBilan } from "@/components/fertilisation/BilanFumure"
import { Inconnu } from "@/components/fertilisation/Inconnu"
import { ErreurChargementPlanification, SelecteurAnneePlanification } from "@/components/maraichage/SelecteurAnneePlanification"
import { DataTable } from "@/components/tables/DataTable"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useAnneePlanification, useChargementPlanification } from "@/hooks/use-annee-planification"
import { formatGParM2, texteApportsIncomplets, texteTotal, texteTotalElement } from "@/lib/fertilisation/affichage"
import { ELEMENTS, gParM2, LIBELLES_ELEMENTS, LIBELLES_ELEMENTS_ASCII, type Element } from "@/lib/fertilisation/quantites"
import type { BilanFerme as BilanDeLaFerme } from "@/lib/fertilisation/charger-bilan"
import type { ApportsPlanche, SyntheseApports } from "@/lib/fertilisation/synthese"
import { formatNombre } from "@/lib/format-utils"
import { lienPlanche } from "@/lib/planches/lien"

const SANS_PLANCHE = "Sans planche"
const LIEN_NOTER = `/interventions?prefill=${encodeURIComponent("type=fertilisation")}`
/** Les fiches de la ferme et le catalogue Gleba : c'est là qu'une teneur se corrige. */
const LIEN_FICHES = "/maraichage/fertilisation/fertilisants"
const AUCUNE_LIGNE: ApportsPlanche[] = []

function CelluleElement({ ligne, element }: { ligne: ApportsPlanche; element: Element }) {
  const { texte, compte } = texteTotalElement(ligne.total, element)
  if (!compte) return <span className="text-slate-600">{texte}</span>
  const dose = gParM2(ligne.total[element], ligne.surfaceM2)
  return (
    <span className="tabular-nums">
      {texte}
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
    cell: ({ row }) => (row.original.surfaceM2 === null ? <Inconnu libelle="surface inconnue" /> : <span className="tabular-nums">{formatNombre(row.original.surfaceM2, 1)} m²</span>),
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

/**
 * Au nombre de décimales voulu, et toujours trois chiffres significatifs : une trace n'est pas une absence. 0,3 g de
 * P₂O₅ s'exportait « 0 » en kilos comme en g/m², quand l'écran disait « < 1 g » (fiche du 2027-01-02).
 */
const arrondi = (n: number, decimales: number): number =>
  n === 0 ? 0 : Number(n.toFixed(Math.min(20, Math.max(decimales, 2 - Math.floor(Math.log10(Math.abs(n)))))))

/**
 * Lignes du fichier CSV : une planche par ligne, kilos puis doses au mètre carré.
 * Un élément qu'aucun apport n'a permis de compter laisse ses cellules vides :
 * un zéro entrerait dans les sommes et les moyennes du tableur.
 */
export function lignesCsvApports(lignes: readonly ApportsPlanche[]): (string | number | null)[][] {
  return [
    [
      "Planche", "Surface (m2)", "Apports", "Apports non comptés",
      ...ELEMENTS.map((e) => `${LIBELLES_ELEMENTS_ASCII[e]} (kg)`),
      ...ELEMENTS.map((e) => `${LIBELLES_ELEMENTS_ASCII[e]} (g/m2)`),
      "Total partiel",
    ],
    ...lignes.map((l) => {
      const compte = (e: Element) => texteTotalElement(l.total, e).compte
      return [
        l.plancheNom ?? SANS_PLANCHE,
        l.surfaceM2 === null ? null : arrondi(l.surfaceM2, 2),
        l.total.apports,
        l.nonComptes,
        ...ELEMENTS.map((e) => (compte(e) ? arrondi(l.total[e], 3) : null)),
        ...ELEMENTS.map((e) => {
          const dose = compte(e) ? gParM2(l.total[e], l.surfaceM2) : null
          return dose === null ? null : arrondi(dose, 1)
        }),
        l.total.partiels.map((e) => LIBELLES_ELEMENTS_ASCII[e]).join(" "),
      ]
    }),
  ]
}

export function ApportsFerme({ selecteurAnnee = true }: {
  /** Faux quand l'écran qui l'accueille propose déjà l'année (onglet Terrain du maraîchage). */
  selecteurAnnee?: boolean
}) {
  const peutEcrire = usePeutEcrire()
  const id = React.useId()
  const { annee, definirAnnee, annees, pret } = useAnneePlanification()
  const { resultat, chargement, erreur, recharger } = useChargementPlanification<SyntheseApports & { bilan?: BilanDeLaFerme }>(
    pret ? `/api/maraichage/fertilisation?annee=${annee}` : null,
    null,
  )
  const lignes = resultat?.planches ?? AUCUNE_LIGNE
  const sansPlanche = lignes.find((l) => l.plancheId === null) ?? null
  const planches = lignes.filter((l) => l.plancheId !== null).length
  const synthese = resultat && resultat.total.apports > 0 ? resultat : null
  const incomplets = synthese ? texteApportsIncomplets(synthese.nonComptes, synthese.teneursInconnues) : null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-prose text-sm text-slate-700">
          Ce que les cultures de chaque planche demandent en azote (N), phosphore (P₂O₅) et potasse (K₂O), et ce
          qu’elle a reçu, d’après les fertilisations notées dans Interventions et les teneurs de vos fertilisants.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {selecteurAnnee && <SelecteurAnneePlanification annee={annee} annees={annees} onChange={definirAnnee} />}
          <Button asChild size="sm" variant="outline">
            <Link href={LIEN_FICHES}>Mes fertilisants</Link>
          </Button>
          {peutEcrire && (
            <Button asChild size="sm">
              <Link href={LIEN_NOTER}>
                <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                Noter une fertilisation
              </Link>
            </Button>
          )}
        </div>
      </div>

      {erreur && (
        <ErreurChargementPlanification
          message={`Les apports de ${annee} n’ont pas pu être calculés.`}
          onReessayer={recharger}
          className="mb-0"
        />
      )}

      <section aria-labelledby={`${id}-bilan`} className="space-y-3">
        <h2 id={`${id}-bilan`} className="text-base font-semibold text-slate-900">Besoins et apports de la campagne {annee}</h2>
        {resultat?.bilan
          ? <BilanFerme planches={resultat.bilan.planches} annee={resultat.bilan.annee} />
          : chargement && !erreur && <Skeleton className="h-28 w-full" />}
        {sansPlanche && sansPlanche.total.apports > 0 && (
          <p className="max-w-prose text-sm text-slate-700">
            {formatNombre(sansPlanche.total.apports)} apport{sansPlanche.total.apports > 1 ? "s notés sans planche ne sont comptés" : " noté sans planche n’est compté"} dans
            le bilan d’aucune planche : {sansPlanche.total.apports > 1 ? "ils figurent" : "il figure"} seulement dans le tableau ci-dessous.
          </p>
        )}
        <PrudenceBilan />
      </section>

      <h2 className="pt-2 text-base font-semibold text-slate-900">Apports notés en {annee}</h2>
      <p className="max-w-prose text-xs text-slate-600">
        Par année civile, azote total compris : les kilos peuvent différer de ceux du bilan, qui range un apport dans la
        campagne de la culture qu’il sert et ne compte de l’azote que la part disponible.
      </p>

      {/* Toujours dans la page : un lecteur d'écran n'annonce que ce qui change dans une zone qu'il connaît déjà. */}
      <p className="text-sm text-slate-900 empty:hidden" aria-live="polite">
        {synthese ? (
          <>
            <span className="font-medium">
              {formatNombre(synthese.total.apports)} apport{synthese.total.apports > 1 ? "s" : ""} en {synthese.annee}
              {planches > 0 ? ` sur ${formatNombre(planches)} planche${planches > 1 ? "s" : ""}` : ""} :
            </span>{" "}
            <span className="tabular-nums">{texteTotal(synthese.total)}</span>.
            {incomplets && <span className="text-slate-600"> {incomplets}</span>}
          </>
        ) : chargement && !erreur ? (
          <span className="text-slate-600">Calcul des apports…</span>
        ) : null}
      </p>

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
