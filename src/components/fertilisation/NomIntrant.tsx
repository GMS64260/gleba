"use client"

/**
 * Nom de l'intrant d'une intervention.
 *
 * Pour une fertilisation, le produit se choisit parmi les fiches de la ferme et
 * celles du catalogue Gleba : ses teneurs disent alors, pendant la saisie, les
 * kilos d'azote, de phosphore et de potasse apportés. Un produit sans fiche se
 * note toujours à la main ; il n'est simplement pas compté, et sa fiche se crée
 * d'ici sans quitter la saisie. Les autres interventions gardent leur champ libre.
 *
 * Le nom noté ne se perd pas en route : celui qu'on a tapé revient si l'on
 * renonce à la fiche essayée, celui d'une ancienne saisie reste lisible sous
 * la fiche qui la relie, et un produit tapé sous le nom exact d'une fiche se
 * voit proposer cette fiche.
 *
 * Le composant rend ses cellules dans la grille du formulaire : le nom, puis
 * `children` (quantité, coût), puis la phrase d'aperçu sur toute la largeur.
 * Il lit lui-même le catalogue, et seulement quand une fertilisation l'affiche.
 */

import * as React from "react"

import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { FicheFertilisantDialog } from "@/components/fertilisation/FicheFertilisantDialog"
import { ErreurChampIntervention, type ErreurSaisieIntervention } from "@/components/phyto/UtilisationPhytoFields"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { SelectNatif } from "@/components/ui/select-natif"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { lignesDe } from "@/hooks/use-listes-de-choix"
import { apercuApport, texteTeneurs } from "@/lib/fertilisation/affichage"
import type { FertilisantCatalogue } from "@/lib/fertilisation/apports"
import { normalizeReferentielKey } from "@/lib/normalize"
import { lireNombreSaisi } from "@/lib/saisie/nombre"

export interface ValeurNomIntrant {
  /** Fiche de fertilisant (de la ferme ou du catalogue Gleba) ; vide pour un produit noté à la main. */
  fertilisantId: string
  intrantNom: string
}

const URL_CATALOGUE = "/api/stocks/fertilisants"
/** Un bouton-lien dans une phrase se reconnaît sans survol : souligné au repos (WCAG 1.4.1). */
const LIEN_DANS_PHRASE = "h-auto p-0 underline underline-offset-2"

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
  // Nom propre à la saisie, mis de côté quand une fiche prend sa place.
  const nomMisDeCote = React.useRef("")
  const id = React.useId()
  const peutEcrire = usePeutEcrire()
  const [creation, setCreation] = React.useState(false)

  const signaler = (champ: string) => ({
    "aria-invalid": erreur?.champ === champ || undefined,
    "aria-describedby": erreur?.champ === champ ? `erreur-intervention-${champ}` : undefined,
  })
  const nomLibre = (libelle: string, placeholder: string) => (
    <div>
      <Label htmlFor={`${id}-nom`}>{libelle}</Label>
      <Input
        id={`${id}-nom`}
        name="intrantNom"
        {...signaler("intrantNom")}
        value={valeur.intrantNom}
        onChange={(e) => onChange({ fertilisantId: "", intrantNom: e.target.value })}
        placeholder={placeholder}
        autoComplete="off"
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
  const nomNote = valeur.intrantNom.trim()
  const cle = normalizeReferentielKey
  // Le nom noté n'est pas le simple libellé de la fiche choisie : il a été tapé, ou vient d'une ancienne saisie.
  const nomPropre = nomNote !== "" && (!choisi || cle(nomNote) !== cle(choisi.nom))
  // Produit tapé à la main sous le nom exact d'une fiche : elle est proposée, jamais choisie d'office.
  // La fiche de la ferme passe avant celle du catalogue qui porte le même nom.
  const homonymes = valeur.fertilisantId === "" && nomNote !== "" ? catalogue.filter((f) => cle(f.nom) === cle(nomNote)) : []
  const miennes = homonymes.filter((f) => f.personnel)
  const proposee = miennes.length === 1 ? miennes[0] : homonymes.length === 1 ? homonymes[0] : null
  const fichesDeLaFerme = catalogue.filter((f) => f.personnel)
  const fichesDuCatalogue = catalogue.filter((f) => !f.personnel)
  const options = (fiches: FertilisantCatalogue[]) => fiches.map((f) => (
    <option key={f.id} value={f.id}>{f.nom} · {texteTeneurs(f)}</option>
  ))
  const choisir = (fertilisantId: string) => {
    const fiche = catalogue.find((f) => f.id === fertilisantId)
    if (nomPropre) nomMisDeCote.current = valeur.intrantNom
    onChange({ fertilisantId: fiche?.id ?? "", intrantNom: fiche ? fiche.nom : nomMisDeCote.current })
  }

  return (
    <>
      <div className="space-y-3">
        <div>
          <Label htmlFor={`${id}-fertilisant`}>Fertilisant</Label>
          <SelectNatif
            id={`${id}-fertilisant`}
            name="fertilisantId"
            {...signaler("fertilisantId")}
            value={valeur.fertilisantId}
            onChange={(e) => choisir(e.target.value)}
          >
            <option value="">{enChargement ? "Lecture des fertilisants…" : "Choisir un fertilisant…"}</option>
            {horsListe && <option value={valeur.fertilisantId}>{valeur.intrantNom || "Fertilisant enregistré"}</option>}
            {fichesDeLaFerme.length > 0 && <optgroup label="Mes fertilisants">{options(fichesDeLaFerme)}</optgroup>}
            {fichesDuCatalogue.length > 0 && <optgroup label="Catalogue Gleba">{options(fichesDuCatalogue)}</optgroup>}
          </SelectNatif>
          {choisi && nomPropre && (
            <p className="mt-1 text-xs text-slate-600">Noté « {nomNote} » sur cette intervention.</p>
          )}
          <ErreurChampIntervention champ="fertilisantId" erreur={erreur} />
        </div>
        {valeur.fertilisantId === "" && nomLibre("Ou autre produit", "Nom du produit, s’il n’est pas dans la liste")}
        {valeur.fertilisantId === "" && peutEcrire && !proposee && (
          <p className="text-xs text-slate-600">
            Produit absent de la liste ?{" "}
            <Button type="button" variant="link" className={`${LIEN_DANS_PHRASE} text-xs`} onClick={() => setCreation(true)}>
              Créer sa fiche
            </Button>{" "}
            pour compter ce qu’il apporte.
          </p>
        )}
        {/* Sous le nom, là où elle sert : au téléphone, la suite du formulaire l'éloignerait de quatre champs. */}
        {proposee && (
          <p aria-live="polite" className="text-sm text-slate-600">
            « {proposee.nom} » est {proposee.personnel ? "dans vos fertilisants" : "au catalogue"}.{" "}
            <Button
              type="button"
              variant="link"
              className={`${LIEN_DANS_PHRASE} text-sm`}
              onClick={() => {
                choisir(proposee.id)
                // Ce bouton disparaît avec le choix : le curseur passe au sélecteur, pas au début du formulaire.
                document.getElementById(`${id}-fertilisant`)?.focus()
              }}
            >
              Choisir cette fiche
            </Button>{" "}
            pour compter l’azote, le phosphore et la potasse de l’apport.
          </p>
        )}
      </div>
      {children}
      <div className="space-y-2 sm:col-span-3">
        <ListesNonLues
          listes={{ nonLues: panne ? ["fertilisants"] : [], enCours: enChargement, reessayer: () => void recharger() }}
          suite="Le produit peut toujours être noté à la main."
        />
        {!proposee && apercu && (
          <p
            aria-live="polite"
            className={apercu.etat === "calcule" ? "text-sm font-medium text-slate-900 tabular-nums" : "text-sm text-slate-600"}
          >
            {apercu.texte}
          </p>
        )}
      </div>
      <FicheFertilisantDialog
        ouvert={creation}
        fiche={{ nom: nomNote }}
        retour={() => document.getElementById(`${id}-fertilisant`)}
        onFerme={() => setCreation(false)}
        onEnregistree={(fiche) => {
          setCreation(false)
          // La fiche créée devient le produit de la saisie ; la liste se relit pour la montrer.
          onChange({ fertilisantId: fiche.id, intrantNom: fiche.nom })
          void recharger()
        }}
      />
    </>
  )
}
