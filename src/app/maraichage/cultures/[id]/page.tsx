"use client"

/**
 * Page d'édition d'une culture
 */

import { CODE_FICHE_MODIFIEE as CODE_MODIFIE_AILLEURS, useVersionFiche } from "@/hooks/use-version-fiche"
import * as React from "react"
import Link from "next/link"
import { useRouter, useParams } from "next/navigation"
import { ArrowLeft, Sprout, Save, SprayCan, Trash2 } from "lucide-react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { useToast } from "@/hooks/use-toast"
import { useExploitation } from "@/hooks/use-exploitation"
import { confirmDialog } from "@/lib/global-dialog"
import { avecEtatVu, CODE_FICHE_CHANGEE, vueCultureAffichee } from "@/lib/api/etat-vu"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import { cultureUpdateFormSchemaPour, type UpdateCultureInput } from "@/lib/validations"
import { estimerNombrePlantsStrict } from "@/lib/assistant-helpers"
import { aideQuantitePlants, libelleQuantitePlants, useQuantiteManuelle } from "@/hooks/use-quantite-manuelle"
import { nomAffichableItpAvecFenetre } from "@/lib/itp-label"
import { AvisItpPlanche } from "@/components/cultures/AvisItpPlanche"
import { origineBadge } from "@/lib/especes/affichage"
import { lireJson } from "@/hooks/use-chargement"
import { lignesDe, lireListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import type { OrigineBadgeReferentiel } from "@/lib/referentiel-communaute"
import { datesDepuisItp, recolteRecalee } from "@/lib/cultures/dates-itp"
import { finRecolteApresModification } from "@/lib/cultures/fenetre-recolte"
import { jourCivilStocke, jourLocalISO } from "@/lib/jour-civil"
import { datesApresChangementItp, datesCalculeesEnJoursSeuls, valeurChampDate } from "@/lib/cultures/champ-date"
import { compterLignees } from "@/lib/recolte/lignee"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { formatNombre } from "@/lib/format-utils"

/** Valeur du menu « Terminée » pour une culture en cours (Radix refuse la chaîne vide). */
const NON_TERMINEE = "en-cours"

interface ITPData {
  id: string
  nom: string | null
  // null = catalogue Gleba officiel ; renseigné = libellé saisi par un membre,
  // que `nomAffichableItp` rend alors tel quel (QA cmswxyuoi).
  userId: string | null
  origine: OrigineBadgeReferentiel
  especeId: string | null
  semaineSemis: number | null
  semainePlantation: number | null
  semaineRecolte: number | null
  // QA cmsfxvbab — 173 ITP du référentiel n'ont ni semaine de semis ni
  // semaine de plantation : leur fenêtre d'implantation est le seul jalon
  // de début de cycle exploitable.
  semaineImplantationDebut: number | null
  semaineImplantationFin: number | null
  dureeCulture: number | null
  /** Arbres fruitiers : années entre plantation et première récolte. */
  delaiPremiereRecolteAnnees: number | null
  dureeRecolte: number | null
  nbRangs: number | null
  espacement: number | null
  espacementRangs: number | null
  /** Conduite imposée (« Sous abri », « Plein champ ») ou null (ticket cmv4z6yhg). */
  typePlanche: string | null
}

export default function EditCulturePage() {
  const router = useRouter()
  const params = useParams()
  const cultureId = params.id as string
  const { toast } = useToast()
  // D418 — un membre en Consultation voyait un formulaire actif, puis un refus
  // 403 à l'enregistrement : la lecture seule s'annonce avant la saisie.
  const lectureSeule = !useExploitation().peutEcrire
  const [especes, setEspeces] = React.useState<{ id: string; nom?: string | null; type?: string | null }[]>([])
  const [varietes, setVarietes] = React.useState<{ id: string; nom: string | null; especeId: string }[]>([])
  const [itps, setItps] = React.useState<ITPData[]>([])
  const [planches, setPlanches] = React.useState<{ id: string; nom?: string; longueur: number | null; type?: string | null }[]>([])
  // FB-S9UM9T : une étape faite ne se décoche pas tant que la culture porte des
  // récoltes (le serveur le refuse) ; la case est verrouillée et dit pourquoi.
  const [etapesVerrouillees, setEtapesVerrouillees] = React.useState<{
    recoltes: number
    etapes: { semisFait: boolean; plantationFaite: boolean; recolteFaite: boolean }
  }>({ recoltes: 0, etapes: { semisFait: false, plantationFaite: false, recolteFaite: false } })
  const [isLoading, setIsLoading] = React.useState(true)
  const [listesNonLues, setListesNonLues] = React.useState<string[]>([])
  // Variétés et itinéraires de l'espèce choisie : « Aucune variété » ne se dit que d'une liste lue.
  const [choixNonLus, setChoixNonLus] = React.useState(false)
  const [essaiChoix, setEssaiChoix] = React.useState(0)
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  // Empêcher l'auto-remplissage au chargement initial
  const initialLoadDone = React.useRef(false)
  // Version de la fiche à son chargement, renvoyée à l'enregistrement : la
  // route refuse si la culture a changé entre-temps (autre onglet, D74).
  const versionFiche = useVersionFiche()
  /** Récoltes de la culture telles que lues à l'ouverture : la suppression dit ce qu'elle a vu. */
  const recoltesLues = React.useRef<unknown[] | null>(null)
  // Quantité saisie à la main : plus de recalcul (ticket cmvnpkkhp, revue).
  const {
    manuelle: quantiteManuelle,
    estManuelle: quantiteEstManuelle,
    saisir: saisirQuantite,
    definir: definirQuantiteManuelle,
  } = useQuantiteManuelle()
  const initialItpId = React.useRef<string | null>(null)
  const initialPlancheId = React.useRef<string | null>(null)
  // Dernier début de cycle appliqué (chargement, changement d'ITP ou saisie).
  // Le recalage de la récolte ne suit que les CHANGEMENTS de début : éditer la
  // seule récolte ne déclenche rien.
  const debutCycleRef = React.useRef<string | null>(null)
  // Fenêtre de récolte telle que stockée, et fin touchée par l'utilisateur :
  // la fiche montre la fin que l'enregistrement écrira (2026-10-25).
  const fenetreStockeeRef = React.useRef<{ dateRecolte: Date | null; finRecolte: Date | null; itpId: string | null } | null>(null)
  const finSaisieRef = React.useRef(false)
  // Mémoriser les valeurs de l'ITP précédent pour la logique d'écrasement intelligent
  const prevItpNbRangs = React.useRef<number | null>(null)
  const prevItpEspacement = React.useRef<number | null>(null)

  const form = useForm<UpdateCultureInput>({
    // QA cmsfxvbab — schéma formulaire : bloque récolte < semis AVANT le PUT,
    // avec message inline sous le champ.
    resolver: (values, context, options) => zodResolver(
      cultureUpdateFormSchemaPour(fenetreStockeeRef.current),
    )(values, context, options),
    defaultValues: {
      especeId: "",
      varieteId: null,
      itpId: null,
      plancheId: null,
      annee: new Date().getFullYear(),
      dateSemis: null,
      datePlantation: null,
      dateRecolte: null,
      finRecolte: null,
      semisFait: false,
      plantationFaite: false,
      recolteFaite: false,
      terminee: null,
      termineeLe: null,
      quantite: null,
      nbRangs: null,
      longueur: null,
      espacement: null,
      notes: null,
    },
  })

  const selectedEspece = form.watch("especeId")
  const typeEspece = especes.find((e) => e.id === selectedEspece)?.type
  const selectedPlanche = form.watch("plancheId")
  const selectedItp = form.watch("itpId")
  const watchedNbRangs = form.watch("nbRangs")
  const watchedLongueur = form.watch("longueur")
  const watchedEspacement = form.watch("espacement")

  // ITP actuellement sélectionné (pour indicateurs "depuis l'ITP")
  const currentItp = React.useMemo(() => itps.find((i) => i.id === selectedItp), [itps, selectedItp])
  const nbRangsDepuisITP = !!currentItp?.nbRangs && watchedNbRangs === currentItp.nbRangs
  const espacementDepuisITP = !!currentItp?.espacement && watchedEspacement === Math.round(currentItp.espacement)

  // Listes de choix : non lues, elles se disent et se relancent, sans fermer la fiche.
  const lireListes = React.useCallback(() => lireListesDeChoix({
    "espèces": { url: "/api/especes?pageSize=500", recevoir: (json) => setEspeces(lignesDe<{ id: string; nom?: string | null; type?: string | null }>(json)) },
    "planches": { url: "/api/planches?pageSize=500", recevoir: (json) => setPlanches(lignesDe<{ id: string; nom?: string; longueur: number | null; type?: string | null }>(json)) },
  }).then(setListesNonLues), [])

  // Charger les données
  React.useEffect(() => {
    Promise.all([
      fetch(`/api/cultures/${cultureId}`).then((res) => {
        if (!res.ok) throw new Error("Culture non trouvée")
        return res.json()
      }),
      lireListes(),
    ])
      .then(([cultureData]) => {
        versionFiche.retenir(cultureData)
        recoltesLues.current = Array.isArray(cultureData.recoltes) ? cultureData.recoltes : null
        // Récoltes saisies : un lot scindé par une sortie partielle reste une récolte.
        const nombreRecoltes = Array.isArray(cultureData.recoltes) ? compterLignees(cultureData.recoltes) : 0
        setEtapesVerrouillees({
          recoltes: nombreRecoltes,
          etapes: {
            semisFait: nombreRecoltes > 0 && Boolean(cultureData.semisFait),
            plantationFaite: nombreRecoltes > 0 && Boolean(cultureData.plantationFaite),
            recolteFaite: nombreRecoltes > 0 && Boolean(cultureData.recolteFaite),
          },
        })

        // Signalement 2026-09-25 — une culture dont on avait changé l'espèce
        // gardait la variété et l'ITP de l'ancienne (un « Navet » en variété
        // « Roquette »). On ne recharge pas ces références incohérentes : le
        // formulaire les vide et demande d'en choisir pour la bonne espèce.
        const varieteIncoherente = Boolean(
          cultureData.varieteId && cultureData.variete?.especeId
          && cultureData.variete.especeId !== cultureData.especeId
        )
        const itpIncoherent = Boolean(
          cultureData.itpId && cultureData.itp?.especeId
          && cultureData.itp.especeId !== cultureData.especeId
        )
        if (varieteIncoherente || itpIncoherent) {
          toast({
            title: "Variété ou itinéraire à revoir",
            description: `${varieteIncoherente ? "La variété" : "L'itinéraire technique"}${varieteIncoherente && itpIncoherent ? " et l'itinéraire technique" : ""} enregistré${varieteIncoherente && itpIncoherent ? "s" : ""} appartenai${varieteIncoherente && itpIncoherent ? "ent" : "t"} à une autre espèce que ${cultureData.especeId}. Choisissez-en pour cette espèce, puis enregistrez.`,
          })
        }

        // Mémoriser l'ITP initial pour ne pas écraser les données existantes
        initialItpId.current = itpIncoherent ? null : cultureData.itpId || null
        initialPlancheId.current = cultureData.plancheId || null
        fenetreStockeeRef.current = {
          dateRecolte: cultureData.dateRecolte ? new Date(cultureData.dateRecolte) : null,
          finRecolte: cultureData.finRecolte ? new Date(cultureData.finRecolte) : null,
          itpId: cultureData.itpId || null,
        }
        finSaisieRef.current = false
        // Début de cycle tel que chargé : baseline du recalage de la récolte.
        const debutInitial = cultureData.datePlantation || cultureData.dateSemis
        debutCycleRef.current = debutInitial ? new Date(debutInitial).toISOString() : null
        // Mémoriser les valeurs initiales de nbRangs/espacement de l'ITP
        prevItpNbRangs.current = cultureData.nbRangs || null
        prevItpEspacement.current = cultureData.espacement || null

        // Une quantité stockée qui ne vaut pas le calcul a été saisie à la main :
        // même critère que le serveur (`quantiteCultureApresModification`).
        const quantiteCalculee = estimerNombrePlantsStrict(
          cultureData.longueur,
          cultureData.nbRangs,
          cultureData.espacement
        )
        definirQuantiteManuelle(cultureData.quantite > 0 && cultureData.quantite !== quantiteCalculee)

        // Remplir le formulaire
        form.reset({
          especeId: cultureData.especeId || "",
          varieteId: varieteIncoherente ? null : cultureData.varieteId || null,
          itpId: itpIncoherent ? null : cultureData.itpId || null,
          plancheId: cultureData.plancheId || null,
          annee: cultureData.annee || new Date().getFullYear(),
          dateSemis: cultureData.dateSemis || null,
          datePlantation: cultureData.datePlantation || null,
          dateRecolte: cultureData.dateRecolte || null,
          finRecolte: cultureData.finRecolte || null,
          semisFait: cultureData.semisFait || false,
          plantationFaite: cultureData.plantationFaite || false,
          recolteFaite: cultureData.recolteFaite || false,
          terminee: cultureData.terminee || null,
          termineeLe: cultureData.termineeLe || null,
          // Ticket cmvnpkkhp — une culture née sans quantité (assistant
          // « Semer » avant le 2026-10-25) montrait un champ « auto » vide
          // sous une formule qui disait 159 : on affiche la quantité que la
          // route déduira à l'enregistrement, par la même règle.
          quantite: cultureData.quantite || quantiteCalculee || null,
          nbRangs: cultureData.nbRangs || null,
          // `??` et non `||` : une longueur enregistrée à 0 m redevenait vide à
          // l'ouverture, puis NULL au premier enregistrement de la fiche.
          longueur: cultureData.longueur ?? null,
          espacement: cultureData.espacement || null,
          notes: cultureData.notes || null,
        })
        setIsLoading(false)
        // Marquer le chargement initial comme terminé après le prochain cycle de rendu
        setTimeout(() => { initialLoadDone.current = true }, 100)
      })
      .catch((error) => {
        toast({
          variant: "destructive",
          title: "Erreur",
          description: error.message,
        })
        router.push("/maraichage/cultures")
      })
  }, [cultureId, form, router, toast, definirQuantiteManuelle, versionFiche, lireListes])

  // Charger les varietes et ITPs quand l'espece change
  React.useEffect(() => {
    // La dernière espèce choisie gagne : la réponse lente d'une espèce
    // précédente ne remplace plus les variétés et itinéraires affichés.
    let actif = true
    if (selectedEspece) {
      Promise.all([
        lireJson<{ varietes?: typeof varietes }>(`/api/especes/${encodeURIComponent(selectedEspece)}`),
        lireJson<{ data?: ITPData[] }>(`/api/itps?especeId=${encodeURIComponent(selectedEspece)}&pageSize=1000&applicable=1&calibre=1&sortBy=confiance`),
      ])
        .then(([especeData, itpsData]) => {
          if (!actif) return
          setVarietes(especeData.varietes || [])
          setItps(itpsData.data || [])
          setChoixNonLus(false)
        })
        .catch(() => {
          if (!actif) return
          setVarietes([])
          setItps([])
          setChoixNonLus(true)
        })
    } else {
      setVarietes([])
      setItps([])
      setChoixNonLus(false)
    }
    return () => { actif = false }
    // `essaiChoix` : « Réessayer » relit les listes de la même espèce.
  }, [selectedEspece, essaiChoix])

  // Quand l'ITP change (seulement si c'est un changement utilisateur, pas le chargement initial)
  React.useEffect(() => {
    if (!initialLoadDone.current) return
    if (!selectedItp) return
    // Si c'est le même ITP qu'au chargement, ne rien écraser
    if (selectedItp === initialItpId.current) return

    const itp = itps.find((i) => i.id === selectedItp)
    if (!itp) return

    const year = form.getValues("annee") || new Date().getFullYear()

    // Chronologie garantie croissante par datesDepuisItp : ITP à cheval sur
    // deux années, et ITP « implantation seule » dont la récolte était posée en
    // absolu, donc parfois avant le semis de la culture (QA cmsfxvbab).
    const cycle = datesDepuisItp(year, itp)
    // Une étape faite garde sa date d'exécution ; un jalon que le nouvel
    // itinéraire n'a pas ne reste pas à la date de l'ancien.
    const dates = datesApresChangementItp(cycle, {
      semisFait: form.getValues("semisFait"),
      plantationFaite: form.getValues("plantationFaite"),
      recolteFaite: form.getValues("recolteFaite"),
    })
    for (const champ of ["dateSemis", "datePlantation", "dateRecolte"] as const) {
      if (champ in dates) form.setValue(champ, dates[champ] ?? null)
    }
    // Le nouvel ITP ne déplace que les étapes prévues. Mémoriser le début
    // réellement retenu (celui de la fiche, étape faite comprise) pour que le
    // recalage de la récolte ne réécrive pas celle de datesDepuisItp.
    const debutCycle = form.getValues("datePlantation") ?? form.getValues("dateSemis")
    debutCycleRef.current = debutCycle ? new Date(debutCycle).toISOString() : null

    // Auto-remplir nbRangs seulement si vide ou encore égal à la valeur de l'ITP précédent
    const currentNbRangs = form.getValues("nbRangs")
    if (itp.nbRangs && (!currentNbRangs || currentNbRangs === prevItpNbRangs.current)) {
      form.setValue("nbRangs", itp.nbRangs)
    }

    // Auto-remplir espacement seulement si vide ou encore égal à la valeur de l'ITP précédent
    const currentEspacement = form.getValues("espacement")
    const itpEspacement = itp.espacement ? Math.round(itp.espacement) : null
    if (itpEspacement && (!currentEspacement || currentEspacement === prevItpEspacement.current)) {
      form.setValue("espacement", itpEspacement)
    }

    // Mémoriser les valeurs de cet ITP pour la prochaine comparaison
    prevItpNbRangs.current = itp.nbRangs ?? null
    prevItpEspacement.current = itpEspacement

    // Mettre à jour la reference pour les changements suivants
    initialItpId.current = selectedItp
  }, [selectedItp, itps, form])

  // Friction 2026-08-14 — la date de récolte SUIT le début de cycle saisi.
  // Les dates n'étaient recalculées qu'au changement d'ITP : sur la fiche d'un
  // ail planté le 05/03, la récolte restait au 11/07 de l'année SUIVANTE
  // (ancrage ITP d'automne). À chaque changement de semis/plantation par
  // l'utilisateur, la récolte est recalée en préservant la durée du cycle ITP
  // (`recolteApresDebut`, source unique) ; éditer la seule récolte ne
  // déclenche rien, et une récolte volontairement vide n'est pas re-remplie.
  const watchedDateSemis = form.watch("dateSemis")
  const watchedDatePlantation = form.watch("datePlantation")
  React.useEffect(() => {
    if (!initialLoadDone.current) return
    const dateValide = (brute: unknown): Date | null => {
      if (!brute) return null
      const date = new Date(brute as Date | string)
      return Number.isNaN(date.getTime()) ? null : date
    }
    // L'effet ITP peut venir de poser les dates dans ce même rendu : watch
    // contient encore les anciennes valeurs, getValues lit le cycle retenu.
    const semis = dateValide(form.getValues("dateSemis"))
    const plantation = dateValide(form.getValues("datePlantation"))
    const debut = plantation ?? semis
    if (!debut) return
    const debutKey = debut.toISOString()
    const debutChange = debutCycleRef.current !== null && debutCycleRef.current !== debutKey
    debutCycleRef.current = debutKey
    if (form.getValues("recolteFaite")) return

    const recolte = dateValide(form.getValues("dateRecolte"))
    if (!recolte) return
    const itp = itps.find((i) => i.id === selectedItp)
    if (!itp) return
    const nouvelleRecolte = recolteRecalee({
      dateSemis: semis,
      datePlantation: plantation,
      dateRecolte: recolte,
      itp,
      debutChange,
    })
    if (!nouvelleRecolte) return
    form.setValue("dateRecolte", nouvelleRecolte)
  }, [watchedDateSemis, watchedDatePlantation, selectedItp, itps, form])

  // 2026-10-25 — la fin de récolte suit son début et l'itinéraire, par la règle
  // du PUT (`finRecolteApresModification`) : changer d'ITP réécrivait
  // plantation et récolte et laissait à l'écran (puis en base) la fin de
  // l'ancien ITP, un an trop tard. Une fin saisie à la main n'est plus touchée.
  const watchedDateRecolte = form.watch("dateRecolte")
  React.useEffect(() => {
    if (!initialLoadDone.current || finSaisieRef.current) return
    const stockee = fenetreStockeeRef.current
    if (!stockee) return
    const itp = selectedItp ? itps.find((i) => i.id === selectedItp) : null
    if (selectedItp && !itp) return // itinéraires pas encore chargés
    const dateRecolte = watchedDateRecolte ? new Date(watchedDateRecolte) : null
    if (dateRecolte && Number.isNaN(dateRecolte.getTime())) return
    const fin = finRecolteApresModification({
      avant: stockee,
      dateRecolte,
      itpChange: (selectedItp || null) !== stockee.itpId,
      itp: itp ?? null,
    })
    const affichee = fin === undefined ? stockee.finRecolte : fin
    form.setValue("finRecolte", affichee ? jourCivilStocke(affichee) : null)
  }, [watchedDateRecolte, selectedItp, itps, form])

  // Mettre à jour la longueur quand la planche change.
  // Bug Ail #509 — Le délai d'initialisation ne suffit pas : les références
  // peuvent être rendues plus tard. Seul un changement de planche remplace la
  // longueur saisie, puis déclenche le calcul de quantité.
  React.useEffect(() => {
    if (!initialLoadDone.current) return
    if (selectedPlanche === initialPlancheId.current) return
    if (selectedPlanche) {
      const planche = planches.find((p) => p.id === selectedPlanche)
      if (!planche) return
      if (planche?.longueur) {
        form.setValue("longueur", planche.longueur)
      }
    }
    initialPlancheId.current = selectedPlanche || null
  }, [selectedPlanche, planches, form])

  // Auto-calculer la quantité de plants (BUG-10 : null si inputs incomplets,
  // pour ne pas garder une ancienne valeur fantôme — la liste reflète alors
  // l'absence de calcul plutôt qu'une valeur stale).
  // Une quantité saisie à la main n'est plus recalculée.
  React.useEffect(() => {
    if (!initialLoadDone.current || quantiteEstManuelle()) return
    const quantite = estimerNombrePlantsStrict(
      watchedLongueur ?? null,
      watchedNbRangs ?? null,
      watchedEspacement ?? null
    )
    form.setValue("quantite", quantite)
  }, [watchedNbRangs, watchedLongueur, watchedEspacement, form, quantiteEstManuelle])

  const onSubmit = async (data: UpdateCultureInput) => {
    setIsSubmitting(true)
    try {
      const response = await fetch(`/api/cultures/${cultureId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        // Dates calculées à l'écran envoyées en jour seul : en instant (minuit
        // local), elles étaient enregistrées la veille à l'est de Paris.
        body: JSON.stringify(versionFiche.joindre(datesCalculeesEnJoursSeuls(data))),
      })

      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        if (response.status === 409 && error.code === CODE_MODIFIE_AILLEURS) {
          // Rien n'est enregistré et la saisie reste à l'écran. Deux issues :
          // enregistrer quand même (en connaissance de cause), ou recharger la
          // fiche pour voir ce qui a changé avant de reporter sa saisie.
          const insister = await confirmDialog(
            `${error.error} Enregistrer quand même vos valeurs à la place de celles enregistrées entre-temps ? Sinon, annulez puis rechargez la page pour voir la fiche à jour.`,
          )
          if (insister) {
            versionFiche.adopter(typeof error.versionActuelle === "number" ? error.versionActuelle : null)
            setIsSubmitting(false)
            return onSubmit(data)
          }
          toast({
            variant: "destructive",
            title: "Culture modifiée ailleurs",
            description: "Rien n'a été enregistré. Rechargez la page pour voir la fiche à jour ; votre saisie reste affichée d'ici là.",
          })
          return
        }
        throw new Error(error.error || "Erreur lors de la mise à jour")
      }

      // Avertissements non bloquants (dates incohérentes, longueur > planche…).
      const result = await response.json().catch(() => null)
      const warnings: string[] = Array.isArray(result?.warnings) ? result.warnings : []
      if (warnings.length > 0) {
        toast({
          variant: "destructive",
          title: "Culture modifiée — à vérifier",
          description: warnings.join(" · "),
        })
      } else {
        toast({
          title: "Culture modifiée",
          description: `La culture #${cultureId} a été mise à jour`,
        })
      }
      router.push("/maraichage/cultures")
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue",
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDelete = async () => {
    // Ce que la fiche montrait à son ouverture : la réponse ne vaut que pour cette culture et ces récoltes-là.
    const vu = vueCultureAffichee({ version: versionFiche.lue(), recoltes: recoltesLues.current })
    if (!(await confirmDialog(`Supprimer la culture #${cultureId} ?`))) return

    try {
      const response = await fetch(vu ? avecEtatVu(`/api/cultures/${cultureId}`, vu) : `/api/cultures/${cultureId}`, {
        method: "DELETE",
      })

      if (!response.ok) {
        const error = await response.json()
        throw new Error(error.code === CODE_FICHE_CHANGEE
          ? `${error.error} Rechargez la page pour voir la fiche à jour.`
          : error.error || "Erreur lors de la suppression")
      }

      toast({
        title: "Culture supprimée",
      })
      router.push("/maraichage/cultures")
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue",
      })
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader current="maraichage" showLune />
        <PageToolbar>
          <Skeleton className="h-8 w-64" />
        </PageToolbar>
        <main className="container mx-auto px-4 py-6 max-w-2xl space-y-6">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-48 w-full" />
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      {/* Header */}
      <AppHeader current="maraichage" showLune />
      <PageToolbar>
        <div className="flex items-center gap-4">
          <Link href="/maraichage/cultures">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Retour
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <Sprout className="h-6 w-6 text-green-600" />
            <h1 className="text-xl font-bold">{lectureSeule ? "Culture" : "Modifier culture"} #{cultureId}</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {/* QA cmsbu1q0s — la saisie phyto (AMM, dose, DAR, ZNT) vit dans
              Interventions ; sans ce lien elle était introuvable depuis la
              fiche culture. Même pattern de prefill que le verger (SanteTab). */}
          {!lectureSeule && (
            <>
              <Link
                href={`/interventions?prefill=${encodeURIComponent(
                  new URLSearchParams({ type: "traitement_phyto", cultureId: String(cultureId) }).toString()
                )}`}
              >
                <Button variant="outline" size="sm">
                  <SprayCan className="h-4 w-4 mr-2" />
                  Traitement phyto
                </Button>
              </Link>
              <Button variant="destructive" size="sm" onClick={handleDelete}>
                <Trash2 className="h-4 w-4 mr-2" />
                Supprimer
              </Button>
            </>
          )}
        </div>
      </PageToolbar>

      {/* Form */}
      <main className="container mx-auto px-4 py-6 max-w-2xl">
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit, (errors) => {
              // Feedback Marc 2026-05-16 — V2 Bug 1 : sans `onInvalid`,
              // `react-hook-form` rejetait silencieusement les soumissions
              // dont la validation échouait (espèce manquante, quantité
              // hors plage…) → aucun toast, l'utilisateur croyait avoir
              // sauvegardé. On affiche maintenant explicitement le 1er
              // message d'erreur du formulaire.
              const first = Object.entries(errors)[0]
              const description = first
                ? `${first[0]} : ${(first[1] as { message?: string })?.message ?? "valeur invalide"}`
                : "Le formulaire contient des champs invalides"
              toast({ variant: "destructive", title: "Validation", description })
            })}
            className="space-y-6"
          >
            {lectureSeule && (
              <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                Vous consultez cette exploitation en lecture seule : la fiche ne peut pas être modifiée.
              </p>
            )}
            {/* `disabled` sur le fieldset neutralise tous les champs et boutons qu'il contient. */}
            <fieldset disabled={lectureSeule} className="space-y-6 min-w-0 border-0 p-0 m-0">
            <Card>
              <CardHeader>
                <CardTitle>Plante et emplacement</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <ListesNonLues listes={{ nonLues: listesNonLues, enCours: false, reessayer: () => void lireListes() }} />
                <ListesNonLues listes={{ nonLues: choixNonLus ? ["variétés", "itinéraires techniques"] : [], enCours: false, reessayer: () => setEssaiChoix((n) => n + 1) }} />
                <FormField
                  control={form.control}
                  name="especeId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Espèce *</FormLabel>
                      <Select
                        disabled={lectureSeule || undefined}
                        onValueChange={(value) => {
                          // La variété et l'ITP appartiennent à une espèce :
                          // en changer les rend caducs (signalement 2026-09-25).
                          if (value !== field.value) {
                            form.setValue("varieteId", null)
                            form.setValue("itpId", null)
                          }
                          field.onChange(value)
                        }}
                        value={field.value}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Sélectionner une espèce" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {especes.map((e) => (
                            <SelectItem key={e.id} value={e.id}>
                              {/* Espèce personnelle : son identifiant est opaque, le nom vit dans `nom`. */}
                              {e.nom ?? e.id}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="varieteId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Variété</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value || undefined}
                        disabled={lectureSeule || !selectedEspece || varietes.length === 0}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={choixNonLus ? "Non chargées" : varietes.length === 0 ? "Aucune variété" : "Sélectionner"} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {varietes.map((v) => (
                            <SelectItem key={v.id} value={v.id}>
                              {v.nom ?? v.id}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="itpId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Itinéraire technique (ITP)</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value || undefined}
                        disabled={lectureSeule || !selectedEspece || itps.length === 0}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={choixNonLus ? "Non chargés" : itps.length === 0 ? "Aucun ITP" : "Sélectionner un ITP"} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {itps.map((itp) => (
                            <SelectItem key={itp.id} value={itp.id}>
                              <span className="flex items-center gap-2">
                                {nomAffichableItpAvecFenetre(itp)}
                                {/* Origine dite dans la liste elle-même : sans
                                    elle, la contribution d'un membre ne se
                                    distinguait pas d'une référence du catalogue. */}
                                {(() => {
                                  const badge = origineBadge(itp)
                                  return badge ? (
                                    <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${badge.cls}`}>
                                      {badge.label}
                                    </span>
                                  ) : null
                                })()}
                              </span>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Ticket QA cmv4z6yhg — conduite de l'ITP contre le type de la planche. */}
                <AvisItpPlanche itp={currentItp ?? null} planche={planches.find((p) => p.id === selectedPlanche) ?? null} />

                <FormField
                  control={form.control}
                  name="plancheId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Planche</FormLabel>
                      <Select
                        disabled={lectureSeule || undefined}
                        onValueChange={field.onChange}
                        value={field.value || undefined}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Sélectionner une planche" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {planches.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              {p.nom || p.id}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="annee"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Année</FormLabel>
                      <FormControl>
                        <ChampNombre entier
                          min="2000"
                          max="2100"
                          {...field}
                          value={field.value ?? ""}
                          onChange={(e) =>
                            field.onChange(
                              e.target.value ? parseInt(e.target.value) : null
                            )
                          }
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Dates et état</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-4 min-[360px]:grid-cols-2 sm:grid-cols-3">
                  <FormField
                    control={form.control}
                    name="dateSemis"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Date semis</FormLabel>
                        <FormControl>
                          <Input
                            type="date"
                            value={valeurChampDate(field.value)}
                            onChange={(e) =>
                              field.onChange(e.target.value ? e.target.value : null)
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="datePlantation"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Date plantation</FormLabel>
                        <FormControl>
                          <Input
                            type="date"
                            value={valeurChampDate(field.value)}
                            onChange={(e) =>
                              field.onChange(e.target.value ? e.target.value : null)
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="dateRecolte"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Début de récolte</FormLabel>
                        <FormControl>
                          <Input
                            type="date"
                            value={valeurChampDate(field.value)}
                            onChange={(e) =>
                              field.onChange(e.target.value ? e.target.value : null)
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* Fin de la fenêtre : tant qu'elle court, la culture est en
                      récolte, pas en retard (cf. lib/cultures/fenetre-recolte). */}
                  <FormField
                    control={form.control}
                    name="finRecolte"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Fin de récolte</FormLabel>
                        <FormControl>
                          <Input
                            type="date"
                            value={valeurChampDate(field.value)}
                            onChange={(e) => {
                              finSaisieRef.current = true
                              field.onChange(e.target.value ? e.target.value : null)
                            }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="flex flex-wrap gap-6 pt-2">
                  <FormField
                    control={form.control}
                    name="semisFait"
                    render={({ field }) => (
                      <FormItem className="flex items-center gap-2">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={field.onChange}
                            disabled={etapesVerrouillees.etapes.semisFait}
                          />
                        </FormControl>
                        <FormLabel className="!mt-0">Semis fait</FormLabel>
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="plantationFaite"
                    render={({ field }) => (
                      <FormItem className="flex items-center gap-2">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={field.onChange}
                            disabled={etapesVerrouillees.etapes.plantationFaite}
                          />
                        </FormControl>
                        <FormLabel className="!mt-0">Plantation faite</FormLabel>
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="recolteFaite"
                    render={({ field }) => (
                      <FormItem className="flex items-center gap-2">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={field.onChange}
                            disabled={etapesVerrouillees.etapes.recolteFaite}
                          />
                        </FormControl>
                        <FormLabel className="!mt-0">Récolte faite</FormLabel>
                      </FormItem>
                    )}
                  />
                </div>
                {etapesVerrouillees.recoltes > 0 && Object.values(etapesVerrouillees.etapes).some(Boolean) && (
                  <p className="text-sm text-muted-foreground">
                    {etapesVerrouillees.recoltes > 1
                      ? `${etapesVerrouillees.recoltes} récoltes sont enregistrées`
                      : "1 récolte est enregistrée"}
                    {" "}sur cette culture : une étape faite ne peut plus être décochée. Pour revenir en
                    arrière, supprimez d&apos;abord les récoltes dans Maraîchage &gt; Récoltes.
                  </p>
                )}

                <FormField
                  control={form.control}
                  name="terminee"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Terminée</FormLabel>
                      {/* « Non terminée » est un choix comme les autres : sans lui,
                          une culture close par erreur ne pouvait plus être rouverte. */}
                      <Select
                        disabled={lectureSeule || undefined}
                        onValueChange={(value) => {
                          field.onChange(value === NON_TERMINEE ? null : value)
                          // Le jour affiché était celui de l'ancienne marque : vidé, la clôture sera datée de l'enregistrement.
                          form.setValue("termineeLe", null)
                        }}
                        value={field.value || NON_TERMINEE}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Non terminée" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value={NON_TERMINEE}>Non terminée</SelectItem>
                          <SelectItem value="x">Terminée</SelectItem>
                          <SelectItem value="v">Vivace (continue)</SelectItem>
                          <SelectItem value="NS">Non significative</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {form.watch("terminee") === "x" && (
                  <FormField
                    control={form.control}
                    name="termineeLe"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Terminée le</FormLabel>
                        <FormControl>
                          <Input
                            type="date"
                            className="sm:max-w-xs"
                            disabled={lectureSeule || undefined}
                            max={jourLocalISO(new Date())}
                            value={valeurChampDate(field.value)}
                            onChange={(e) => field.onChange(e.target.value ? e.target.value : null)}
                          />
                        </FormControl>
                        <FormDescription>
                          Jour où la culture a quitté la planche. Laissé vide, c’est le jour où vous la marquez
                          terminée. Le bilan de fumure y lit la dernière année d’une vivace arrachée.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Quantités</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="longueur"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Longueur (m)</FormLabel>
                        <FormControl>
                          <ChampNombre
                            step="0.1"
                            {...field}
                            value={field.value ?? ""}
                            onChange={(e) =>
                              field.onChange(
                                e.target.value ? parseFloat(e.target.value) : null
                              )
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="nbRangs"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Nb rangs</FormLabel>
                        <FormControl>
                          <ChampNombre entier
                            min="1"
                            {...field}
                            value={field.value ?? ""}
                            onChange={(e) =>
                              field.onChange(
                                e.target.value ? parseInt(e.target.value) : null
                              )
                            }
                          />
                        </FormControl>
                        {nbRangsDepuisITP && (
                          <p className="text-xs text-blue-600">depuis l&apos;ITP</p>
                        )}
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="espacement"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Espacement (cm)</FormLabel>
                        <FormControl>
                          <ChampNombre entier
                            min="1"
                            {...field}
                            value={field.value ?? ""}
                            onChange={(e) =>
                              field.onChange(
                                e.target.value ? parseInt(e.target.value) : null
                              )
                            }
                          />
                        </FormControl>
                        {espacementDepuisITP && (
                          <p className="text-xs text-blue-600">depuis l&apos;ITP</p>
                        )}
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="quantite"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel title={aideQuantitePlants(typeEspece)} className="cursor-help">
                          {libelleQuantitePlants(quantiteManuelle, typeEspece)} ⓘ
                        </FormLabel>
                        <FormControl>
                          <ChampNombre
                            step="0.1"
                            {...field}
                            value={field.value ?? ""}
                            onChange={(e) => {
                              const valeur = e.target.value ? parseFloat(e.target.value) : null
                              saisirQuantite(valeur)
                              field.onChange(valeur)
                            }}
                          />
                        </FormControl>
                        {/* Bug #2 — montrer la formule active pour éviter
                            l'impression d'une valeur figée. */}
                        {watchedLongueur && watchedNbRangs && watchedEspacement && watchedEspacement > 0 && (
                          <p className="text-xs text-slate-500">
                            = {watchedNbRangs} rang(s) × ⌊{formatNombre(watchedLongueur, 2)} m ÷ {formatNombre(watchedEspacement, 2)} cm⌋
                            = {estimerNombrePlantsStrict(watchedLongueur, watchedNbRangs, watchedEspacement)}
                          </p>
                        )}
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Notes</CardTitle>
              </CardHeader>
              <CardContent>
                <FormField
                  control={form.control}
                  name="notes"
                  render={({ field }) => (
                    <FormItem>
                      <FormControl>
                        <Textarea
                          placeholder="Notes sur cette culture..."
                          rows={3}
                          {...field}
                          value={field.value || ""}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>
            </fieldset>

            <div className="flex justify-end gap-4">
              <Link href="/maraichage/cultures">
                <Button variant="outline">{lectureSeule ? "Retour" : "Annuler"}</Button>
              </Link>
              {!lectureSeule && (
                <Button type="submit" disabled={isSubmitting}>
                  <Save className="h-4 w-4 mr-2" />
                  {isSubmitting ? "Enregistrement..." : "Enregistrer"}
                </Button>
              )}
            </div>
          </form>
        </Form>
      </main>
    </div>
  )
}
