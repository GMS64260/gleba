"use client"

import * as React from "react"
import Link from "next/link"

import { ListeRepliable } from "@/components/ui/liste-repliable"
import { libelleRetard } from "@/lib/accueil/classement"
import { direPlace, direTetes, occupation, type AttenteLot, type BatimentElevage, type LotLoge, type SoinLot } from "@/lib/elevage/batiments"
import { HORIZON_SOINS_A_PLANIFIER_J } from "@/lib/elevage/echeances-soins"
import { formatRemisesEnVente } from "@/lib/elevage/remise-vente-label"
import { formatNombre } from "@/lib/format-utils"
import { mesuresOuvrage } from "@/lib/jardin/ouvrages-plan"

/** Têtes, surface et place par bête d'un bâtiment, avec ce sur quoi le calcul repose. */
export function PlaceBatiment({ batiment }: { batiment: BatimentElevage }) {
  const { surface, tetes, especes, parTete } = occupation(batiment)
  return (
    <div className="space-y-1">
      <p className="font-medium">
        {direTetes(tetes)} sur {formatNombre(surface, 1)}&nbsp;m² au sol{parTete !== null && `, soit ${direPlace(parTete)}`}
      </p>
      <p className="text-sm text-muted-foreground">
        Surface de votre plan ({mesuresOuvrage(batiment)}), couloirs et mangeoires compris.
        {especes > 1 && " Plusieurs espèces s’y partagent la place : pas de moyenne par tête."}
      </p>
    </div>
  )
}

function Soin({ soin }: { soin: SoinLot }) {
  const enRetard = soin.joursRestants < 0
  return (
    <li className="flex items-baseline justify-between gap-3 py-1">
      <span className="min-w-0 break-words">{soin.libelle}{soin.cible && <span className="text-muted-foreground"> · {soin.cible}</span>}</span>
      <span className={`shrink-0 ${enRetard ? "font-medium text-amber-800" : "text-muted-foreground"}`}>{libelleRetard(-soin.joursRestants)}</span>
    </li>
  )
}

function Attente({ attente }: { attente: AttenteLot }) {
  return (
    <li className="py-1">
      <span className="block break-words">{attente.traitement}<span className="text-muted-foreground"> · {attente.cible ?? "tout le lot"}</span></span>
      <span className="block font-medium text-amber-800">{formatRemisesEnVente(attente)}</span>
    </li>
  )
}

/** Nom du lot, qui mène à sa fiche, espèce et effectif. */
export function EnteteLot({ lot, effectif = direTetes(lot.tetes) }: { lot: Pick<LotLoge, "id" | "nom" | "espece" | "tetes">; effectif?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h3 className="min-w-0 break-words font-medium">
        <Link href={`/elevage/lots/${lot.id}`} className="inline-flex min-h-6 items-center text-primary underline underline-offset-2 max-md:min-h-11">{lot.nom}</Link>
        <span className="font-normal text-muted-foreground"> · {lot.espece}</span>
      </h3>
      <span className="shrink-0 tabular-nums">{effectif}</span>
    </div>
  )
}

/** Soins à faire et délais d'attente d'un lot ou d'une bête. `rien` : ce qui se dit quand rien n'est noté. */
export function Suivi({ soins, attentes, rien }: Pick<LotLoge, "soins" | "attentes"> & { rien?: string }) {
  const enveloppe = (bouton: React.ReactNode) => <li className="pt-1">{bouton}</li>
  return (
    <>
      {soins.length > 0 && (
        <div className="text-sm">
          <h4 className="font-medium">Soins à faire</h4>
          <ul>
            <ListeRepliable elements={soins} limite={4} nom="soins" enveloppe={enveloppe}>{(s) => <Soin key={s.id} soin={s} />}</ListeRepliable>
          </ul>
        </div>
      )}
      {attentes && attentes.length > 0 && (
        <div className="text-sm">
          <h4 className="font-medium">Délais d’attente : remise en vente le</h4>
          <ul>
            <ListeRepliable elements={attentes} limite={4} nom="délais" enveloppe={enveloppe}>{(a) => <Attente key={a.id} attente={a} />}</ListeRepliable>
          </ul>
        </div>
      )}
      {rien && soins.length + (attentes?.length ?? 0) === 0 && (
        <p className="text-sm text-muted-foreground">
          {rien} : aucun soin à faire d’ici {HORIZON_SOINS_A_PLANIFIER_J} jours{attentes && ", aucun délai d’attente"}.
        </p>
      )}
    </>
  )
}

function Lot({ lot }: { lot: LotLoge }) {
  return (
    <li className="space-y-2 py-4 first:pt-0 last:pb-0">
      <EnteteLot lot={lot} />
      <Suivi soins={lot.soins} attentes={lot.attentes} rien="Rien de noté pour ce lot" />
    </li>
  )
}

/** Ce qu'il y a dans un bâtiment : le même contenu sur la page Bâtiments et dans la vue 3D. */
export function LotsDuBatiment({ batiment }: { batiment: BatimentElevage }) {
  return (
    <div className="space-y-4">
      <PlaceBatiment batiment={batiment} />
      <ul className="divide-y border-t pt-4">
        {batiment.lots.map((lot) => <Lot key={lot.id} lot={lot} />)}
      </ul>
    </div>
  )
}
