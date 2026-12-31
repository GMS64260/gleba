"use client"

/**
 * Choix de la cible d'un travail ou d'une récolte : un arbre suivi un par un,
 * ou un lot d'arbres suivi en une ligne. Mêmes listes, mêmes mots et même champ
 * d'effectif dans les deux formulaires.
 */

import * as React from "react"
import Link from "next/link"
import { Label } from "@/components/ui/label"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { SelectNatif } from "@/components/ui/select-natif"
import { formatJourPiece } from "@/lib/facture-regles"
import { detailArbre, libelleArbreChoix, type ArbreChoix } from "@/lib/verger/choix-arbre"
import { cibleDe, nombreArbres, valeurCible, type LigneCiblee, type LotCible } from "@/lib/verger/cible"
import { effectifAu, type MouvementLotDate } from "@/lib/verger/mouvements-lot"
import { jourCivilStocke } from "@/lib/jour-civil"
import type { PeriodeRecolteVariete } from "@/lib/verger/saison-recolte-arbre"

export interface LotArbresChoix extends LotCible {
  parcelleGeo: { id: string; nom: string }
  datePlantation?: string | null
  /** Dernier jour en place d'un lot clos (`lot-clos.ts`). */
  closLe?: string | null
  /** Période de récolte de la variété (référentiel), servie par GET /api/arbres/lots. */
  periodeRecolteVariete?: PeriodeRecolteVariete | null
  /** Journal du lot, daté : l'effectif d'un jour passé s'en déduit. */
  mouvements?: MouvementLotDate[]
}

/** Arbres du lot au jour « AAAA-MM-JJ » d'une récolte ; sans jour, l'effectif d'aujourd'hui. */
export const effectifLotAu = (lot: LotArbresChoix, jour?: string | null) => effectifAu(lot.effectif, lot.mouvements ?? [], jour || null)

export const varieteDe = (l: { espece?: string | null; variete?: string | null }) => [l.espece, l.variete].filter(Boolean).join(" ")
export const valeurLot = (lot: { id: number }) => valeurCible({ arbreId: null, lotArbresId: lot.id })
export const lotChoisi = (lots: readonly LotArbresChoix[], valeur: string) => lots.find((l) => valeurLot(l) === valeur)

/** GET /api/arbres/lots : `null` si la lecture a échoué. */
export async function lireLotsArbres(res: Response): Promise<LotArbresChoix[] | null> {
  if (!res.ok) return null
  const lots = await res.json()
  return Array.isArray(lots) ? lots : []
}

/**
 * Lots proposés à la saisie : ceux en place, et celui que la fiche porte déjà.
 * Avec le jour d'une récolte, un lot clos ensuite reste proposé : la récolte
 * d'avant l'arrachage se saisit encore.
 */
export const lotsProposes = (lots: readonly LotArbresChoix[], valeur: string, avecClos = false, jour?: string | null) =>
  lots.filter((l) => avecClos || !l.closLe || valeurLot(l) === valeur || (!!jour && (jourCivilStocke(l.closLe) ?? "") >= jour))

/** Options d'un <select> natif : les lots d'abord, chacun avec son effectif et sa parcelle. */
export function OptionsCibles({ arbres, lots: tous, valeur, avecClos, jour }: {
  arbres: readonly ArbreChoix[]
  lots: readonly LotArbresChoix[]
  /** Valeur de la liste : un lot clos déjà choisi reste affiché. */
  valeur: string
  /** Le bois se débite souvent après l'arrachage : les lots clos y restent proposés. */
  avecClos?: boolean
  /** Jour de la récolte saisie : effectif de ce jour-là, lots encore en place ce jour-là. */
  jour?: string | null
}) {
  const lots = lotsProposes(tous, valeur, avecClos, jour)
  const options = arbres.map((a) => (
    <option key={a.id} value={String(a.id)}>
      {libelleArbreChoix(a)}
    </option>
  ))
  if (lots.length === 0) return <>{options}</>
  return (
    <>
      <optgroup label="Lots d’arbres">
        {lots.map((l) => (
          <option key={l.id} value={valeurLot(l)}>
            {`${l.nom} : ${nombreArbres(effectifLotAu(l, jour))}, ${varieteDe(l)}, ${l.parcelleGeo.nom}${l.closLe ? `, clos le ${formatJourPiece(l.closLe)}` : ""}`}
          </option>
        ))}
      </optgroup>
      {options.length > 0 && <optgroup label="Arbres suivis un par un">{options}</optgroup>}
    </>
  )
}

/** Sous la liste : le nom entier, que le champ fermé coupe au téléphone, et ce qui distingue l'arbre d'un homonyme. */
export function ArbreChoisi({ arbres, valeur }: { arbres: readonly ArbreChoix[]; valeur: string }) {
  const arbre = arbres.find((a) => String(a.id) === valeur)
  if (!arbre) return null
  return (
    <p className="mt-1.5 break-words text-sm" data-testid="arbre-choisi">
      <span className="font-medium">{arbre.nom}</span>
      <span className="block text-xs text-muted-foreground">{detailArbre(arbre)}</span>
    </p>
  )
}

/** Liste « Arbre ou lot » d'un formulaire de Santé & Phyto, champ obligatoire en <select> natif (QA cmv2r1kjv). */
export function ChampCible({ id, arbres, lots, valeur, onChange, enregistree }: {
  id: string
  arbres: readonly ArbreChoix[]
  lots: readonly LotArbresChoix[]
  valeur: string
  onChange: (valeur: string) => void
  /** En modification : la cible enregistrée reste affichée avant le chargement des listes. */
  enregistree?: { valeur: string; ligne: LigneCiblee } | null
}) {
  const connue = (v: string) => lotChoisi(lotsProposes(lots, valeur), v) !== undefined || arbres.some((a) => String(a.id) === v)
  return (
    <div>
      <Label htmlFor={id}>{lots.length > 0 ? "Arbre ou lot *" : "Arbre *"}</Label>
      <SelectNatif id={id} name="arbreId" value={valeur} onChange={(e) => onChange(e.target.value)}>
        <option value="" disabled>{lots.length > 0 ? "— Sélectionner un arbre ou un lot —" : "— Sélectionner un arbre —"}</option>
        <OptionsCibles arbres={arbres} lots={lots} valeur={valeur} />
        {enregistree && !connue(enregistree.valeur) && <option value={enregistree.valeur}>{cibleDe(enregistree.ligne).nom}</option>}
      </SelectNatif>
      <ArbreChoisi arbres={arbres} valeur={valeur} />
    </div>
  )
}

/** Lot choisi : ce qu'il est, et combien de ses arbres sont concernés ce jour-là. */
export function PrecisionLot({ lot, valeur, dejaNote, onChange, aide, effectif = lot.effectif }: {
  lot: LotArbresChoix
  /** Effectif du lot au jour saisi, s'il diffère de celui d'aujourd'hui (`effectifLotAu`). */
  effectif?: number
  /** `null` : rien de saisi, tout le lot. */
  valeur: string | null
  /** En modification : noté avant que le lot perde des arbres, il reste accepté tel quel. */
  dejaNote?: number | null
  onChange: (valeur: string) => void
  /** Dit ce qui se note une seule fois pour l'ensemble. */
  aide: string
}) {
  const id = React.useId()
  return (
    <div>
      <Label htmlFor={id}>Arbres concernés</Label>
      <div className="mt-1.5 flex items-center gap-3">
        <ChampNombre entier id={id} name="effectifConcerne" required min="1" max={String(dejaNote != null && valeur === String(dejaNote) ? Math.max(dejaNote, effectif) : effectif)} step="1" className="w-24" value={valeur ?? String(effectif)} onChange={(e) => onChange(e.target.value)} aria-describedby={`${id}-aide`} />
        <span className="min-w-0 text-sm">
          sur {nombreArbres(effectif)}{effectif !== lot.effectif ? " ce jour-là" : ""}, {varieteDe(lot)}, {lot.parcelleGeo.nom}
        </span>
      </div>
      <p id={`${id}-aide`} className="mt-1.5 text-xs text-muted-foreground">{aide}</p>
    </div>
  )
}

/** Un arbre mène à sa fiche ; un lot n'en a pas, il mène à sa carte dans l'onglet Arbres. */
export function LienCible({ ligne, className }: { ligne: LigneCiblee; className?: string }) {
  const cible = cibleDe(ligne)
  return (
    <Link
      href={cible.href}
      className={className}
      onClick={(e) => {
        if (cible.genre !== "lot" || window.location.pathname !== "/verger" || e.metaKey || e.ctrlKey || e.shiftKey) return
        // Même page, seule la requête change : une navigation du routeur serait
        // dédupliquée (cf. dashboard-navigation.ts).
        e.preventDefault()
        window.history.pushState(null, "", cible.href)
      }}
    >
      {cible.libelle}
    </Link>
  )
}

/** Ce qui situe une cible sous son nom : variété et parcelle d'un lot, repère et parcelle d'un arbre. */
export const precisionCible = (cible: ReturnType<typeof cibleDe>) =>
  [cible.genre === "lot" ? varieteDe(cible) : cible.repere, cible.parcelle].filter(Boolean).join(", ")

/** Nom d'une cible dans un tableau, précisé dessous. */
export function NomCible({ ligne }: { ligne: LigneCiblee }) {
  const cible = cibleDe(ligne)
  const precision = precisionCible(cible)
  return (
    <>
      {cible.libelle}
      {precision && <span className="block text-xs font-normal text-muted-foreground">{precision}</span>}
    </>
  )
}
