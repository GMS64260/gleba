"use client"

/**
 * Nom de l'intrant d'une intervention.
 *
 * Pour une fertilisation, le produit se choisit au catalogue des fertilisants :
 * ses teneurs disent alors, pendant la saisie, les kilos d'azote, de phosphore
 * et de potasse apportés. Un produit absent du catalogue se note toujours à la
 * main ; il n'est simplement pas compté. Les autres interventions gardent leur
 * champ libre.
 *
 * Le composant rend ses cellules dans la grille du formulaire : le nom, puis
 * `children` (quantité, coût), puis la phrase d'aperçu sur toute la largeur.
 * Il lit lui-même le catalogue, et seulement quand une fertilisation l'affiche.
 */

import * as React from "react"

import { ErreurChampIntervention, type ErreurSaisieIntervention } from "@/components/phyto/UtilisationPhytoFields"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { SelectNatif } from "@/components/ui/select-natif"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { lignesDe } from "@/hooks/use-listes-de-choix"
import { apercuApport, texteTeneurs } from "@/lib/fertilisation/affichage"
import type { FertilisantCatalogue } from "@/lib/fertilisation/apports"
import { lireNombreSaisi } from "@/lib/saisie/nombre"

export interface ValeurNomIntrant {
  /** Fertilisant du catalogue ; vide pour un produit noté à la main. */
  fertilisantId: string
  intrantNom: string
}

const URL_CATALOGUE = "/api/stocks/fertilisants"

const lireCatalogue = async (signal: AbortSignal) =>
  lignesDe<FertilisantCatalogue>(await lireJson<unknown>(URL_CATALOGUE, signal))

export function NomIntrant({ fertilisation, valeur, quantite, unite, erreur, onChange, children }: {
  /** Vrai pour une intervention de type « fertilisation ». */
  fertilisation: boolean
  valeur: ValeurNomIntrant
  /** Quantité telle qu'elle est tapée, et son unité : elles servent à l'aperçu. */
  quantite: string
  unite: string
  erreur: ErreurSaisieIntervention
  onChange: (valeur: ValeurNomIntrant) => void
  /** Cellules suivantes de la grille : quantité, coût. */
  children?: React.ReactNode
}) {
  const { donnees, erreur: panne, enChargement, recharger } = useChargement(fertilisation ? URL_CATALOGUE : null, lireCatalogue)

  const signaler = (champ: string) => ({
    "aria-invalid": erreur?.champ === champ || undefined,
    "aria-describedby": erreur?.champ === champ ? `erreur-intervention-${champ}` : undefined,
  })
  const nomLibre = (libelle: string, placeholder: string) => (
    <div>
      <Label>{libelle}</Label>
      <Input
        name="intrantNom"
        {...signaler("intrantNom")}
        value={valeur.intrantNom}
        onChange={(e) => onChange({ fertilisantId: "", intrantNom: e.target.value })}
        placeholder={placeholder}
      />
      <ErreurChampIntervention champ="intrantNom" erreur={erreur} />
    </div>
  )

  if (!fertilisation) {
    return (
      <>
        {nomLibre("Nom", "Ex: Compost, paillage BRF...")}
        {children}
      </>
    )
  }

  const catalogue = donnees ?? []
  const choisi = catalogue.find((f) => f.id === valeur.fertilisantId) ?? null
  // Fiche enregistrée mais absente de la liste lue (catalogue en cours de
  // lecture, ou illisible) : le choix reste affiché, sans rien calculer.
  const horsListe = valeur.fertilisantId !== "" && !choisi
  const apercu = horsListe
    ? null
    : apercuApport({ fertilisant: choisi, nomLibre: valeur.intrantNom, quantite: lireNombreSaisi(quantite), unite })

  return (
    <>
      <div className="space-y-3">
        <div>
          <Label>Fertilisant du catalogue</Label>
          <SelectNatif
            name="fertilisantId"
            {...signaler("fertilisantId")}
            value={valeur.fertilisantId}
            onChange={(e) => {
              const fiche = catalogue.find((f) => f.id === e.target.value)
              onChange({ fertilisantId: fiche?.id ?? "", intrantNom: fiche?.nom ?? "" })
            }}
          >
            <option value="">{enChargement ? "Lecture du catalogue…" : "Choisir au catalogue…"}</option>
            {horsListe && <option value={valeur.fertilisantId}>{valeur.intrantNom || valeur.fertilisantId}</option>}
            {catalogue.map((f) => (
              <option key={f.id} value={f.id}>{f.nom} · {texteTeneurs(f)}</option>
            ))}
          </SelectNatif>
          <ErreurChampIntervention champ="fertilisantId" erreur={erreur} />
        </div>
        {valeur.fertilisantId === "" && nomLibre("Ou autre produit", "Nom du produit, s’il n’est pas au catalogue")}
      </div>
      {children}
      <div className="space-y-2 sm:col-span-3">
        <ListesNonLues
          listes={{ nonLues: panne ? ["fertilisants du catalogue"] : [], enCours: enChargement, reessayer: () => void recharger() }}
          suite="Le produit peut toujours être noté à la main."
        />
        {apercu && (
          <p
            aria-live="polite"
            className={apercu.etat === "calcule" ? "text-sm font-medium text-slate-900 tabular-nums" : "text-sm text-slate-600"}
          >
            {apercu.texte}
          </p>
        )}
      </div>
    </>
  )
}
