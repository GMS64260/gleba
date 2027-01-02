"use client"

/**
 * Page de création d'une nouvelle culture
 */

import { ChampDecimalNombre, ChampNombre } from "@/components/ui/champ-decimal"
import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, Sprout, Save } from "lucide-react"
import { formatSemaine } from "@/lib/assistant-helpers"
import { useForm, type FieldErrors } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { addDays, addYears, differenceInCalendarDays } from "date-fns"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { SelectNatif } from "@/components/ui/select-natif"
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useToast } from "@/hooks/use-toast"
import { envoiIncertain, STATUTS_SANS_VERDICT } from "@/lib/creation-cliente"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import { cultureFormSchema, type CreateCultureInput } from "@/lib/validations"
import type { AjustementOccupation } from "@/lib/planche-validation"
import { estimerNombrePlantsStrict } from "@/lib/assistant-helpers"
import { aideQuantitePlants, libelleQuantitePlants, useQuantiteManuelle } from "@/hooks/use-quantite-manuelle"
import { RotationAdviceCompact } from "@/components/planche"
import { ManqueSemisVariete } from "@/components/semences/AlerteManqueSemis"
import { EspeceCombobox, type EspeceOption } from "@/components/especes/EspeceCombobox"
import { datesCalculeesEnJoursSeuls, valeurChampDate } from "@/lib/cultures/champ-date"
import { ErreurChargementPlanification } from "@/components/maraichage/SelecteurAnneePlanification"
import { AdjacenceAdvisor } from "@/components/cultures/AdjacenceAdvisor"
import { saisonSuivie } from "@/lib/dashboard-year"
import { nomAffichableItp, nomAffichableItpAvecFenetre } from "@/lib/itp-label"
import { choisirItpParDefaut, type MotifProposition } from "@/lib/cultures/itp-planche"
import { AvisItpPlanche } from "@/components/cultures/AvisItpPlanche"
import type { OrigineBadgeReferentiel } from "@/lib/referentiel-communaute"
import { origineBadge } from "@/lib/especes/affichage"
import { datesDepuisItp, recolteRecalee, semaineSemisEffective } from "@/lib/cultures/dates-itp"
import { Checkbox } from "@/components/ui/checkbox"
import { cocherApresSaisieManuelle, etapeDejaRealisable } from "@/lib/cultures/deja-fait"
import { ecartJoursCivils } from "@/lib/dates/jours-civils"
import { alerteSaisonCulture } from "@/lib/cultures/saison-culture"
import { avertissementsReponse } from "@/lib/cultures/avertissements-reponse"
import { formatNombre } from "@/lib/format-utils"

// Bug #1 — payload de violation renvoyé par POST /api/cultures (status 409).
type RotationViolation = {
  rotationId: string
  etapeAttendue: number
  familleAttendue: string | null
  familleDemandee: string | null
  message: string
}

/** Corps JSON d'une lecture réussie ; un refus du serveur n'est pas une liste vide. */
async function lireJson(url: string) {
  const reponse = await fetch(url)
  if (!reponse.ok) throw new Error(`Lecture refusée (${reponse.status})`)
  return reponse.json()
}

interface ITPData {
  id: string
  nom: string | null
  // null = catalogue Gleba officiel ; renseigné = libellé saisi par un membre,
  // que `nomAffichableItp` rend alors tel quel (QA cmswxyuoi).
  userId: string | null
  origine: OrigineBadgeReferentiel
  especeId: string | null
  doseSemis?: number | null
  nbGrainesPlant?: number | null
  semaineSemis: number | null
  semainePlantation: number | null
  semaineRecolte: number | null
  // QA cmsfxvbab — 173 ITP du référentiel (mesclun INRAE, etc.)
  // n'ont ni semaine de semis ni semaine de plantation : leur fenêtre
  // d'implantation est le seul jalon de début de cycle exploitable.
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
  /** Opération d'implantation de la source (« Plantation », « Semis »), pour l'alerte de saison. */
  implantation?: string | null
}

const CHAMPS_DATE = ["dateSemis", "datePlantation", "dateRecolte"] as const
type ChampDate = (typeof CHAMPS_DATE)[number]
type ChampSaisi = ChampDate | "finRecolte" | "nbRangs" | "espacement"
const LIBELLE_CHAMP_DATE: Record<ChampDate, string> = {
  dateSemis: "semis",
  datePlantation: "plantation",
  dateRecolte: "récolte",
}

/** Libellés des champs, pour dire lequel bloque l'enregistrement (QA cmv2r1v63). */
const LIBELLE_CHAMP_FORMULAIRE: Record<string, string> = {
  especeId: "Espèce",
  varieteId: "Variété",
  itpId: "Itinéraire technique",
  plancheId: "Planche",
  annee: "Année",
  dateSemis: "Date semis",
  datePlantation: "Date plantation",
  dateRecolte: "Début de récolte",
  finRecolte: "Fin de récolte",
  longueur: "Longueur",
  nbRangs: "Nb rangs",
  espacement: "Espacement",
  quantite: "Quantité",
  notes: "Notes",
}

/**
 * Cycle proposé par un ITP pour une année, partagé par le pré-remplissage et
 * « Resynchroniser » (le bouton ne décalait pas une fenêtre dépassée et posait
 * des dates passées).
 *
 * Bug #33 + bug Ail #509 — Calculer les dates ITP brutes et, si la première
 * jalon (semis ou plantation) est passée pour l'année courante, décaler
 * l'ENSEMBLE du cycle uniformément. Sinon on cassait le cycle : ex. semis
 * remplacé par today, plantation par today, récolte laissée à la date ITP
 * qui tombait par hasard sur today → cycle d'1 jour.
 * Chronologie : une étape antérieure au semis tombe l'année suivante (ITP
 * chevauchant deux années, ex. semis août → récolte janvier).
 * QA cmsfxvbab — l'ancrage est délégué à datesDepuisItp, qui gère les ITP
 * « implantation seule » (sans semaine de semis ni de plantation, leur
 * récolte était posée en absolu, donc éventuellement avant le semis).
 */
function cycleItpPropose(itp: ITPData, year: number, today: Date) {
  const cycle = datesDepuisItp(year, itp)
  let dateSemis = cycle.dateSemis
  let datePlantation = cycle.datePlantation
  let dateRecolte = cycle.dateRecolte
  let info: string | null = null

  if (year === today.getFullYear()) {
    const firstAnchor = dateSemis ?? datePlantation
    if (firstAnchor && firstAnchor < today) {
      // Audit fuseaux #76 : décalage en JOURS calendaires (setDate), pas en
      // millisecondes. L'ajout d'un offset ms qui traverse le passage à
      // l'heure d'été (mars) décalait les dates d'1h → un jour de trop près
      // de minuit. setDate préserve l'heure locale et gère le DST.
      const decalageJours = ecartJoursCivils(firstAnchor, today)
      const addJours = (d: Date | null) => {
        if (!d) return d
        const r = new Date(d)
        r.setDate(r.getDate() + decalageJours)
        return r
      }
      dateSemis = addJours(dateSemis)
      datePlantation = addJours(datePlantation)
      dateRecolte = addJours(dateRecolte)
      const semaineAncrage = semaineSemisEffective(itp) ?? itp.semainePlantation
      const semaineLabel = semaineAncrage ? formatSemaine(semaineAncrage) : ""
      info = `Fenêtre ITP ${semaineLabel} dépassée — cycle décalé de ${decalageJours} j (semis/plantation/récolte alignés).`
    }
  }
  return { dateSemis, datePlantation, dateRecolte, info }
}

/** Alerte de saison sous un champ de date : informative, jamais bloquante. */
function EncartSaison({ message }: { message: string }) {
  return (
    <p role="status" className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 mt-1">
      {message} Vous pouvez enregistrer quand même.
    </p>
  )
}

export default function NewCulturePage() {
  const router = useRouter()
  const { toast } = useToast()
  // Bug #12 — charger aussi le type d'espèce pour le combobox filtrable.
  const [especes, setEspeces] = React.useState<EspeceOption[]>([])
  const [varietes, setVarietes] = React.useState<{ id: string; nom: string | null; especeId: string }[]>([])
  const [itps, setItps] = React.useState<ITPData[]>([])
  const [planches, setPlanches] = React.useState<{ id: string; nom?: string; longueur: number | null; largeur?: number | null; type?: string | null }[]>([])
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  // Quantité saisie à la main : plus de recalcul (ticket cmvnpkkhp, revue).
  const {
    manuelle: quantiteManuelle,
    estManuelle: quantiteEstManuelle,
    saisir: saisirQuantite,
  } = useQuantiteManuelle()
  // QA cmsp5927v — un refus d'occupation de planche n'existait que dans un toast
  // de 5 s : l'utilisateur revoyait un formulaire vide sans savoir pourquoi.
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  // QA cmv2r1v63 — « Réduire à 2 rangs » est proposé comme une action : la
  // suggestion s'applique au champ, au lieu d'être recopiée à la main.
  const [ajustementsRefus, setAjustementsRefus] = React.useState<AjustementOccupation[]>([])
  const [infoAjustement, setInfoAjustement] = React.useState<string | null>(null)
  // Bug #1 — modale violation rotation (renvoyée par le backend en 409).
  const [rotationWarning, setRotationWarning] = React.useState<{
    payload: CreateCultureInput
    violation: RotationViolation
  } | null>(null)
  // Bug #33 — message informatif quand la date ITP a été dépassée et rectifiée.
  const [dateSemisInfo, setDateSemisInfo] = React.useState<string | null>(null)

  const form = useForm<CreateCultureInput>({
    // QA cmsfxvbab — schéma formulaire : bloque récolte < semis AVANT le POST,
    // avec message inline sous le champ (le refus 400 de l'API n'apparaissait
    // que dans un toast éphémère, perçu comme un échec silencieux).
    resolver: zodResolver(cultureFormSchema),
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
      quantite: null,
      nbRangs: null,
      longueur: null,
      espacement: null,
      notes: null,
    },
  })

  React.useEffect(() => {
    form.setValue("annee", saisonSuivie())
  }, [form])

  const selectedEspece = form.watch("especeId")
  const selectedPlanche = form.watch("plancheId")
  // QA cmsjhc0cx — le SelectBubbleInput de Radix renvoie onValueChange("")
  // quand la valeur du deep-link arrive dans le même commit que la liste des
  // planches : le <select> natif caché reçoit la valeur avant que ses <option>
  // ne soient enregistrées, retombe sur "" et le change est répercuté au
  // formulaire. On ré-affirme donc le deep-link tant que l'utilisateur n'a pas
  // fait de choix lui-même ; au tour suivant les options existent et la
  // valeur tient.
  const deepLinkPlancheRef = React.useRef<string | null>(null)
  React.useEffect(() => {
    const wanted = deepLinkPlancheRef.current
    if (!wanted) return
    if (selectedPlanche && selectedPlanche !== wanted) {
      // Choix manuel divergent : on n'interfère plus jamais.
      deepLinkPlancheRef.current = null
      return
    }
    if (!selectedPlanche) {
      form.setValue("plancheId", wanted, { shouldDirty: false })
    }
  }, [selectedPlanche, form])
  const selectedAnnee = form.watch("annee")
  const selectedItp = form.watch("itpId")
  const watchedNbRangs = form.watch("nbRangs")
  const watchedLongueur = form.watch("longueur")
  const watchedEspacement = form.watch("espacement")
  // QA cmsw8z9jt — même défaut Radix que le deep-link planche ci-dessus, pour
  // l'ITP auto-sélectionné : la valeur posée dans le même commit que la liste
  // retombe à "" via le SelectBubbleInput. Le champ affichait « Sélectionner
  // un ITP » pendant que les dates de l'ITP fantôme restaient appliquées, et
  // la culture partait avec itpId null. On ré-affirme l'auto-sélection tant
  // que l'utilisateur n'a pas fait de choix lui-même.
  const autoItpRef = React.useRef<string | null>(null)
  // Vrai pendant la lecture des variétés et itinéraires de l'espèce choisie :
  // l'envoi attend la proposition d'itinéraire de CETTE espèce (D286).
  const lectureEspeceRef = React.useRef(false)
  // Pourquoi aucun ITP n'est proposé d'office (ticket cmv4z6yhg), pour l'avis.
  const [motifProposition, setMotifProposition] = React.useState<MotifProposition | null>(null)
  // Choix explicite d'un item, même égal à la proposition : Radix n'émet pas
  // `onValueChange` pour une valeur inchangée (contre-revue du 2026-10-12).
  const marquerChoixItp = React.useCallback(() => {
    autoItpRef.current = null
  }, [])
  React.useEffect(() => {
    const wanted = autoItpRef.current
    if (!wanted) return
    if (selectedItp && selectedItp !== wanted) {
      // Choix manuel divergent : on n'interfère plus jamais.
      autoItpRef.current = null
      return
    }
    if (!selectedItp) {
      form.setValue("itpId", wanted, { shouldDirty: false })
    }
  }, [selectedItp, form])

  // Lectures en échec : dites, et relançables sans perdre la saisie.
  const [echecListes, setEchecListes] = React.useState(false)
  const [echecEspece, setEchecEspece] = React.useState(false)
  const [essaiListes, setEssaiListes] = React.useState(0)
  const [essaiEspece, setEssaiEspece] = React.useState(0)

  // Charger les données de reference
  React.useEffect(() => {
    Promise.all([lireJson("/api/especes?pageSize=500"), lireJson("/api/planches?pageSize=500")])
      .then(([especesData, planchesData]) => {
        setEchecListes(false)
        const loadedPlanches = planchesData.data || []
        setEspeces(especesData.data || [])
        setPlanches(loadedPlanches)

        // Le raccourci « + Nouvelle culture » d'une fiche planche transmet
        // son identifiant dans l'URL. On ne l'appliquait jamais au formulaire.
        const requestedPlancheId = new URLSearchParams(window.location.search).get("plancheId")
        if (
          requestedPlancheId &&
          loadedPlanches.some((planche: { id: string }) => planche.id === requestedPlancheId)
        ) {
          deepLinkPlancheRef.current = requestedPlancheId
          form.setValue("plancheId", requestedPlancheId, { shouldDirty: false })
        }
      })
      .catch(() => {
        setEspeces([])
        setPlanches([])
        setEchecListes(true)
      })
  }, [form, essaiListes])

  // Dernier début de cycle APPLIQUÉ (par l'effet ITP ou par l'utilisateur).
  // Sert au recalage de la récolte : seul un CHANGEMENT de début le déclenche,
  // jamais une édition de la seule récolte ni le remplissage initial de l'ITP.
  const debutCycleRef = React.useRef<string | null>(null)

  // QA cmv2qzhkf — les ITP arrivent en différé après le choix de l'espèce (et
  // l'effet ci-dessous rejoue au changement d'année ou à la ré-affirmation de
  // l'ITP auto-sélectionné) : des dates saisies entre-temps étaient écrasées
  // par le calendrier de l'ITP, et la culture partait aux dates ITP. Une date
  // touchée par l'utilisateur n'est plus réécrite par le pré-remplissage ; seul
  // le bouton du bandeau rapplique l'ITP. Même règle pour rangs et espacement,
  // et la récolte saisie ne suit plus le début de cycle tant qu'elle lui reste
  // postérieure.
  const saisiesManuellesRef = React.useRef(new Set<ChampSaisi>())
  // Un ITP retiré n'emporte que ce qu'il avait posé : dates, rangs et
  // espacement que l'utilisateur n'a pas saisis ne lui survivent pas.
  const retirerValeursItp = React.useCallback(() => {
    for (const champ of [...CHAMPS_DATE, "nbRangs", "espacement"] as const) {
      if (!saisiesManuellesRef.current.has(champ)) form.setValue(champ, null)
    }
    debutCycleRef.current = null
  }, [form])

  // Charger les varietes et ITPs quand l'espece change
  React.useEffect(() => {
    // La dernière espèce choisie gagne : la réponse lente d'une espèce
    // précédente ne remplit plus les variétés, les itinéraires ni les champs
    // du formulaire de l'espèce affichée.
    let actif = true
    setEchecEspece(false)
    if (selectedEspece) {
      // Les listes de l'espèce précédente ne restent pas proposées pendant la lecture.
      setVarietes([])
      setItps([])
      // Leurs valeurs non plus : un envoi pendant la lecture partait avec la
      // variété et l'itinéraire de l'espèce précédente, refusés par le serveur
      // (équipe debug, D286).
      form.setValue("varieteId", null)
      form.setValue("itpId", null)
      autoItpRef.current = null
      lectureEspeceRef.current = true
      Promise.all([
        lireJson(`/api/especes/${encodeURIComponent(selectedEspece)}`),
        lireJson(`/api/itps?especeId=${encodeURIComponent(selectedEspece)}&pageSize=1000&applicable=1&calibre=1&sortBy=confiance`),
      ])
        .then(([especeData, itpsData]) => {
          if (!actif) return
          lectureEspeceRef.current = false
          setVarietes(especeData.varietes || [])
          // La variété de l'espèce PRÉCÉDENTE restait sélectionnée au changement
          // d'espèce : la culture partait « Carotte / Tomate Marmande ». Le
          // serveur refuse désormais cette combinaison — encore faut-il que le
          // formulaire ne la produise plus tout seul.
          form.setValue("varieteId", null)
          const loadedItps = itpsData.data || []
          setItps(loadedItps)
          // La proposition d'office est posée par l'effet « ITP proposé »
          // plus bas, qui tient compte de la planche (ticket cmv4z6yhg).
          if (loadedItps.length === 0) {
            autoItpRef.current = null
            setMotifProposition(null)
            form.setValue("itpId", null)
            // Espèce sans itinéraire : le calendrier de l'itinéraire de
            // l'espèce précédente ne s'applique pas à elle.
            retirerValeursItp()
          }
        })
        .catch(() => {
          if (!actif) return
          lectureEspeceRef.current = false
          setVarietes([])
          setItps([])
          setEchecEspece(true)
          autoItpRef.current = null
          setMotifProposition(null)
          form.setValue("itpId", null)
          retirerValeursItp()
        })
    } else {
      lectureEspeceRef.current = false
      setVarietes([])
      setItps([])
      setMotifProposition(null)
    }
    return () => { actif = false }
  }, [selectedEspece, essaiEspece, form, retirerValeursItp])

  const [datesSaisies, setDatesSaisies] = React.useState(false)
  const marquerSaisie = React.useCallback((champ: ChampSaisi) => {
    saisiesManuellesRef.current.add(champ)
    if (!(CHAMPS_DATE as readonly string[]).includes(champ)) return
    setDatesSaisies(true)
    // Semis, plantation ou récolte : le message (« cycle décalé de 63 j… »)
    // décrivait les dates d'avant cette saisie (QA cmy7nre7s, la plantation
    // d'un ail le laissait affiché).
    setDateSemisInfo(null)
  }, [])
  const appliquerCycleItp = React.useCallback(
    (itp: ITPData, year: number) => {
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      const cycle = cycleItpPropose(itp, year, today)
      setDateSemisInfo(cycle.info)
      // Les trois dates sont celles de l'ITP, absentes comprises : une
      // plantation laissée par un ITP précédent (ou tapée) sur un ITP en semis
      // direct n'appartient pas au calendrier appliqué.
      form.setValue("dateSemis", cycle.dateSemis ?? null)
      form.setValue("datePlantation", cycle.datePlantation ?? null)
      form.setValue("dateRecolte", cycle.dateRecolte ?? null)
      // Le cycle ITP vient d'être posé en bloc : mémoriser son début pour que
      // l'effet de recalage ne réécrive pas la récolte calculée par datesDepuisItp.
      const debutCycle = cycle.datePlantation ?? cycle.dateSemis
      if (debutCycle) debutCycleRef.current = debutCycle.toISOString()
    },
    [form]
  )
  // Revue du 2026-10-10 (cmv2qzhkf) — un semis seul tapé avant l'arrivée des
  // ITP laissait plantation et récolte vides, et la culture partait sans date
  // de récolte. Les dates encore vides (et que l'utilisateur n'a pas vidées)
  // sont complétées par le calendrier de l'ITP, recalé sur la première date
  // saisie que l'ITP connaît aussi. Les dates saisies ne bougent pas.
  const completerDatesManquantes = React.useCallback(
    (itp: ITPData, year: number) => {
      const saisies = saisiesManuellesRef.current
      const cycle = datesDepuisItp(year, itp)
      const valeur = (champ: ChampDate) => {
        const v = form.getValues(champ)
        return v ? new Date(v) : null
      }
      const ancre = CHAMPS_DATE.find((champ) => saisies.has(champ) && valeur(champ) && cycle[champ])
      if (!ancre) return
      const decalage = differenceInCalendarDays(valeur(ancre)!, cycle[ancre]!)
      let complete = false
      for (const champ of CHAMPS_DATE) {
        const reference = cycle[champ]
        if (saisies.has(champ) || valeur(champ) || !reference) continue
        form.setValue(champ, addDays(reference, decalage))
        complete = true
      }
      if (!complete) return
      const debut = valeur("datePlantation") ?? valeur("dateSemis")
      if (debut) debutCycleRef.current = debut.toISOString()
      setDateSemisInfo(
        `Dates manquantes complétées depuis l'ITP, recalées sur votre ${LIBELLE_CHAMP_DATE[ancre]}.`
      )
    },
    [form]
  )

  // Ticket QA cmv4z6yhg — ITP proposé d'office. Le premier ITP par confiance
  // était retenu quelle que soit la planche : sur « Marc-v7-1010 », sans type,
  // la culture partait avec « radis — sous abri forcé » et son calendrier. La
  // proposition tient compte du type de la planche (règle `choisirItpParDefaut`,
  // partagée avec l'avis sous le champ) : planche typée → premier ITP qui lui
  // convient ; planche sans type → seulement un ITP sans conduite imposée,
  // sinon rien, et l'avis dit quoi compléter. Un choix manuel n'est jamais
  // touché ; les dates calculées depuis un ITP retiré ne lui survivent pas,
  // les dates saisies restent.
  const plancheSelectionnee = React.useMemo(
    () => planches.find((p) => p.id === selectedPlanche) ?? null,
    [planches, selectedPlanche]
  )
  React.useEffect(() => {
    if (itps.length === 0) return
    const courant = form.getValues("itpId")
    const choixManuel = Boolean(courant) && courant !== autoItpRef.current && itps.some((i) => i.id === courant)
    if (choixManuel) {
      setMotifProposition(null)
      return
    }
    const { itp, motif } = choisirItpParDefaut(itps, plancheSelectionnee)
    setMotifProposition(motif)
    const propose = itp?.id ?? null
    autoItpRef.current = propose
    if (propose === (courant || null)) return
    if (propose) {
      form.setValue("itpId", propose)
      return
    }
    form.setValue("itpId", null)
    retirerValeursItp()
  }, [itps, plancheSelectionnee, form, retirerValeursItp])

  // PROMPT 20b — Auto-remplissage ITP → dates de culture
  // L'année est dans les deps : changer d'année recalcule les dates si ITP fixé ;
  // des dates saisies (QA cmv2qzhkf, plus haut) suivent l'année (effet suivant).
  const selectedYear = form.watch("annee")
  React.useEffect(() => {
    // QA cmsw8z9jt — ITP vidé ⇒ purger le bandeau « fenêtre dépassée », sinon
    // le message de l'ITP fantôme restait affiché indéfiniment.
    if (!selectedItp) {
      setDateSemisInfo(null)
      return
    }
    const itp = itps.find((i) => i.id === selectedItp)
    if (!itp) return

    const saisies = saisiesManuellesRef.current
    if (!saisies.has("nbRangs") && itp.nbRangs) {
      form.setValue("nbRangs", itp.nbRangs)
    }
    // Bug #29 — Pré-remplir espacement depuis l'ITP. Fallback sur espacementRangs
    // si espacement (sur le rang) absent, pour ne pas laisser le champ vide alors
    // que le calcul "Quantité plants" l'utilise.
    const espVal = itp.espacement ?? itp.espacementRangs
    if (!saisies.has("espacement") && espVal) {
      form.setValue("espacement", Math.round(espVal))
    }
    if (CHAMPS_DATE.some((champ) => saisies.has(champ))) {
      // Dates de l'utilisateur conservées : le bandeau « fenêtre dépassée »
      // d'un ITP précédent ne les décrit plus.
      setDateSemisInfo(null)
      completerDatesManquantes(itp, selectedYear || new Date().getFullYear())
      return
    }
    appliquerCycleItp(itp, selectedYear || new Date().getFullYear())
  }, [selectedItp, selectedYear, itps, form, appliquerCycleItp, completerDatesManquantes])

  // Revue du 2026-10-10 (cmv2qzhkf) — changer l'année gardait les dates saisies
  // dans l'ancienne, sans signal : une culture 2027 partait semée en 2026. Les
  // dates saisies CALÉES SUR L'ANCIENNE ANNÉE la suivent, décalées du même
  // nombre d'années ; des dates déjà tapées pour une autre saison (saison 2027
  // préparée depuis la vue 2026, puis année corrigée) ne bougent pas. Sans date
  // de cycle saisie, l'effet précédent recalcule le cycle de l'ITP, et seule une
  // fin de récolte saisie restée avant ce nouveau début est décalée.
  const anneeDatesRef = React.useRef<number | null>(null)
  React.useEffect(() => {
    // Année en cours de frappe (« 2 », « 20 »…) : attendre une année complète.
    if (!selectedYear || selectedYear < 2000 || selectedYear > 2100) return
    const precedente = anneeDatesRef.current
    anneeDatesRef.current = selectedYear
    if (precedente === null || precedente === selectedYear) return
    const saisies = saisiesManuellesRef.current
    const lire = (champ: ChampDate | "finRecolte") => {
      const v = form.getValues(champ)
      return v ? new Date(v) : null
    }
    let champs: (ChampDate | "finRecolte")[] = []
    if (CHAMPS_DATE.some((champ) => saisies.has(champ))) {
      const debut = lire("datePlantation") ?? lire("dateSemis") ?? lire("dateRecolte")
      if (debut && debut.getFullYear() === precedente) champs = [...CHAMPS_DATE, "finRecolte"]
    } else if (saisies.has("finRecolte")) {
      const fin = lire("finRecolte")
      const debut = lire("datePlantation") ?? lire("dateSemis")
      if (fin && debut && fin < debut) champs = ["finRecolte"]
    }
    const ecart = selectedYear - precedente
    let decalees = 0
    for (const champ of champs) {
      const v = lire(champ)
      if (!v) continue
      form.setValue(champ, addYears(v, ecart))
      decalees++
    }
    if (decalees === 0) return
    const debut = lire("datePlantation") ?? lire("dateSemis")
    if (debut) debutCycleRef.current = debut.toISOString()
    setDateSemisInfo(
      `Année ${selectedYear} : vos dates sont décalées de ${ecart > 0 ? "+" : ""}${ecart} an${Math.abs(ecart) > 1 ? "s" : ""}.`
    )
  }, [selectedYear, form])

  // QA cmsfxvbab + friction 2026-08-14 — la date de récolte SUIT le début de
  // cycle saisi. Les dates n'étaient recalculées qu'au changement d'ITP : un
  // ail planté le 05/03 gardait la récolte de l'ancrage ITP d'automne
  // (11/07 de l'année suivante), et une récolte restée ANTÉRIEURE au début
  // partait dans un payload que l'API refuse en 400. À chaque changement de
  // semis/plantation, la récolte est recalée en préservant la durée du cycle
  // ITP (`recolteApresDebut`, source unique). Éditer la seule récolte ne
  // déclenche rien, et une récolte saisie à la main tient même quand le début
  // bouge, tant qu'elle lui reste postérieure (QA cmv2qzhkf).
  const watchedDateSemis = form.watch("dateSemis")
  const watchedDatePlantation = form.watch("datePlantation")
  // 2026-10-25 — une aubergine (fenêtre S16–S18) partait plantée un 25 octobre :
  // la date d'implantation hors de la fenêtre de l'ITP est dite sous le champ,
  // par la règle de la route (`alerteSaisonCulture`), sans bloquer.
  const alerteSaison = React.useMemo(
    () =>
      alerteSaisonCulture({
        itp: itps.find((i) => i.id === selectedItp) ?? null,
        dateSemis: watchedDateSemis,
        datePlantation: watchedDatePlantation,
      }),
    [itps, selectedItp, watchedDateSemis, watchedDatePlantation]
  )
  React.useEffect(() => {
    // Valeurs COURANTES du formulaire, pas celles du rendu : quand un autre
    // effet du même passage vient de poser la plantation (complétion depuis
    // l'ITP), les valeurs observées sont encore celles d'avant, et la récolte
    // était recalée sur le semis avec la durée prévue depuis la plantation
    // (récolte au 20/12 pour une plantation au 06/12, constaté en production).
    const dateValide = (brute: unknown): Date | null => {
      if (!brute) return null
      const date = new Date(brute as Date | string)
      return Number.isNaN(date.getTime()) ? null : date
    }
    const semis = dateValide(form.getValues("dateSemis"))
    const plantation = dateValide(form.getValues("datePlantation"))
    const debut = plantation ?? semis
    if (!debut) return
    const debutKey = debut.toISOString()
    const debutChange = debutCycleRef.current !== null && debutCycleRef.current !== debutKey
    debutCycleRef.current = debutKey

    // Une récolte volontairement vide n'est jamais re-remplie ici.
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
      recolteSaisie: saisiesManuellesRef.current.has("dateRecolte"),
    })
    if (!nouvelleRecolte) return
    form.setValue("dateRecolte", nouvelleRecolte)
  }, [watchedDateSemis, watchedDatePlantation, selectedItp, itps, form])

  // Friction 2026-08-23 — « déjà fait » à la création (cf. lib/cultures/
  // deja-fait.ts). La case ne survit pas à une date devenue future ou vidée,
  // quel que soit le chemin qui a déplacé la date (saisie, préremplissage ITP,
  // changement d'année) : une étape faite ne peut pas être datée dans le futur.
  React.useEffect(() => {
    if (form.getValues("semisFait") && !etapeDejaRealisable(watchedDateSemis)) {
      form.setValue("semisFait", false)
    }
  }, [watchedDateSemis, form])
  React.useEffect(() => {
    if (form.getValues("plantationFaite") && !etapeDejaRealisable(watchedDatePlantation)) {
      form.setValue("plantationFaite", false)
    }
  }, [watchedDatePlantation, form])

  const watchedVariete = form.watch("varieteId")
  const watchedQuantite = form.watch("quantite")
  const typeEspece = especes.find((e) => e.id === selectedEspece)?.type
  const especeSaisie = especes.find((e) => e.id === selectedEspece) as
    | React.ComponentProps<typeof ManqueSemisVariete>["espece"]
    | undefined

  // Mettre à jour la longueur quand la planche change
  React.useEffect(() => {
    if (selectedPlanche) {
      const planche = planches.find((p) => p.id === selectedPlanche)
      if (planche?.longueur) {
        form.setValue("longueur", planche.longueur)
      }
    }
  }, [selectedPlanche, planches, form])

  // Auto-calculer la quantité de plants (BUG-10 : null si inputs incomplets),
  // sauf si elle a été saisie à la main.
  React.useEffect(() => {
    if (quantiteEstManuelle()) return
    const quantite = estimerNombrePlantsStrict(
      watchedLongueur ?? null,
      watchedNbRangs ?? null,
      watchedEspacement ?? null
    )
    form.setValue("quantite", quantite)
  }, [watchedNbRangs, watchedLongueur, watchedEspacement, form, quantiteEstManuelle])

  /**
   * Bug #1 — Soumission avec gestion du 409 rotationViolation.
   * Si `confirmRotation` est true, on bypass le warning et flag rotationViolee
   * côté serveur. Sinon, on ouvre la modale et on attend l'arbitrage user.
   */
  const submitCulture = async (data: CreateCultureInput, confirmRotation = false) => {
    if (lectureEspeceRef.current) {
      setSubmitError("Les variétés et itinéraires de cette espèce sont encore en cours de chargement. Patientez un instant, puis enregistrez.")
      return
    }
    setIsSubmitting(true)
    setSubmitError(null)
    setAjustementsRefus([])
    setInfoAjustement(null)
    // Culture créée : le bouton reste inactif pendant la navigation, sinon un
    // second clic créait un doublon.
    let creee = false
    try {
      const response = await fetch("/api/cultures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Dates calculées à l'écran envoyées en jour seul : en instant (minuit
        // local), elles étaient enregistrées la veille à l'est de Paris.
        body: JSON.stringify({ ...datesCalculeesEnJoursSeuls(data), confirmRotation }),
      })

      // QA cmsp5927v — le corps était lu deux fois sur un 409 sans
      // `rotationViolation` (le second appel jette « body already read »), ce
      // qui transformait un refus métier explicite en erreur incompréhensible.
      // Une seule lecture, réutilisée ensuite.
      // Une passerelle qui répond à la place du serveur ne dit pas si la culture est créée.
      if (STATUTS_SANS_VERDICT.includes(response.status)) throw new TypeError("Réponse de passerelle")
      const payload = await response.json().catch(() => null)

      if (response.status === 409 && payload?.rotationViolation) {
        setRotationWarning({ payload: data, violation: payload.rotationViolation })
        return
      }

      if (!response.ok) {
        // Les refus d'occupation de planche arrivent avec des suggestions
        // d'ajustement : elles ne servent à rien dans un toast de 5 s.
        const suggestions: string[] = Array.isArray(payload?.suggestions) ? payload.suggestions : []
        const ajustements: AjustementOccupation[] = Array.isArray(payload?.ajustements) ? payload.ajustements : []
        const message = [payload?.error || "Erreur lors de la création", ...suggestions].join(" · ")
        // Les ajustements applicables sont des boutons sous le message : on ne
        // les répète pas dans le texte.
        const applicables = ajustements.filter((a) => a.reduireRangs)
        setAjustementsRefus(applicables)
        setSubmitError(
          applicables.length > 0
            ? [payload?.error || "Erreur lors de la création", ...suggestions.filter((t) => !applicables.some((a) => a.message === t))].join(" · ")
            : message
        )
        throw new Error(message)
      }

      const culture = payload
      creee = true
      // Un seul message est visible à la fois : en envoyer un par avertissement
      // ne laissait lire que le dernier.
      const avertissements = avertissementsReponse(culture)
      if (avertissements.length > 0) {
        toast({ title: "Culture créée, à vérifier", description: avertissements.join(" · "), duration: 15000 })
      } else {
        toast({
          title: "Culture créée",
          description: `La culture #${culture.id} a été créée avec succès`,
        })
      }
      router.push("/maraichage/cultures")
    } catch (error) {
      // Réponse non reçue : la culture est peut-être créée. Ressaisie après rechargement, le même semis
      // comptait deux fois (fiche du 2026-12-31).
      const sansReponse = envoiIncertain(error)
      toast({
        variant: "destructive",
        title: sansReponse ? "Réponse non reçue" : "Erreur",
        description: sansReponse
          ? "La culture est peut-être enregistrée : vérifiez la liste des cultures avant de recommencer. Un nouvel essai avec les mêmes valeurs ne créera pas une seconde culture sans vous le demander, même après avoir rechargé la page."
          : error instanceof Error ? error.message : "Erreur inconnue",
        ...(sansReponse ? { duration: 30_000 } : {}),
      })
    } finally {
      if (!creee) setIsSubmitting(false)
    }
  }

  const onSubmit = (data: CreateCultureInput) => submitCulture(data, false)

  // QA cmv2r1v63 — un envoi bloqué par le formulaire (date incohérente…)
  // laissait affiché le refus de l'essai précédent : « la même erreur revient »
  // alors que rien n'était parti. Le message dit désormais ce qui bloque.
  const onInvalid = (erreurs: FieldErrors<CreateCultureInput>) => {
    setAjustementsRefus([])
    setInfoAjustement(null)
    const champs = Object.keys(erreurs).map((champ) => LIBELLE_CHAMP_FORMULAIRE[champ] ?? champ)
    setSubmitError(
      champs.length > 0
        ? `Enregistrement impossible : vérifiez ${champs.length > 1 ? "les champs" : "le champ"} ${champs.join(", ")}.`
        : "Enregistrement impossible : vérifiez le formulaire."
    )
  }

  // Un refus décrit l'essai précédent : il s'efface dès que l'utilisateur
  // modifie un champ (les pré-remplissages par setValue ne comptent pas).
  React.useEffect(() => {
    const abonnement = form.watch((_valeurs, { type }) => {
      if (type !== "change") return
      setSubmitError(null)
      setAjustementsRefus([])
      setInfoAjustement(null)
    })
    return () => abonnement.unsubscribe()
  }, [form])

  const appliquerAjustement = (ajustement: AjustementOccupation) => {
    if (!ajustement.reduireRangs) return
    marquerSaisie("nbRangs")
    form.setValue("nbRangs", ajustement.reduireRangs, { shouldDirty: true, shouldValidate: true })
    setAjustementsRefus([])
    setSubmitError(null)
    setInfoAjustement(
      `Nombre de rangs ramené à ${ajustement.reduireRangs} : enregistrez pour créer la culture.`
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
            <h1 className="text-xl font-bold">Nouvelle culture</h1>
          </div>
        </div>
      </PageToolbar>

      {/* Form */}
      {/* QA cmsbu4f00 — pb-24 : les pastilles flottantes ne doivent pas
          recouvrir les boutons de soumission en bas de formulaire mobile. */}
      <main className="container mx-auto px-4 py-6 pb-24 max-w-2xl">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit, onInvalid)} className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Plante et emplacement</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {echecListes && (
                  <ErreurChargementPlanification
                    message="Vos espèces et vos planches n'ont pas pu être chargées."
                    onReessayer={() => setEssaiListes((n) => n + 1)}
                  />
                )}
                <FormField
                  control={form.control}
                  name="especeId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Espèce *</FormLabel>
                      <FormControl>
                        {/* Bug #12 + Bug #31 — Combobox searchable, défaut = types
                            potager (le verger reste accessible via l'onglet). */}
                        <EspeceCombobox
                          options={especes}
                          value={field.value || null}
                          onChange={(id) => field.onChange(id || "")}
                          defaultTypes={["legume", "aromatique", "fleur", "engrais_vert", "champignon"]}
                          recentStorageKey="espece-recents-maraichage"
                          placeholder="Rechercher une espèce…"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {echecEspece && (
                  <ErreurChargementPlanification
                    message="Les variétés et les itinéraires de cette espèce n'ont pas pu être chargés."
                    onReessayer={() => setEssaiEspece((n) => n + 1)}
                  />
                )}

                <FormField
                  control={form.control}
                  name="varieteId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Variété</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value ?? ""}
                        disabled={!selectedEspece || varietes.length === 0}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={echecEspece ? "Non chargées" : varietes.length === 0 ? "Aucune variété" : "Sélectionner"} />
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
                        onValueChange={(v) => {
                          // Un choix explicite n'est plus réévalué au changement de
                          // planche (relecture cmv4z6yhg) ; la ré-affirmation Radix
                          // sur "" reste intacte. Radix ne signale pas la re-sélection
                          // de la valeur courante : voir `marquerChoixItp` sur l'item.
                          if (v) autoItpRef.current = null
                          field.onChange(v)
                        }}
                        value={field.value ?? ""}
                        disabled={!selectedEspece || itps.length === 0}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={echecEspece ? "Non chargés" : itps.length === 0 ? "Aucun ITP" : "Sélectionner un ITP"} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {itps.map((itp) => (
                            <SelectItem
                              key={itp.id}
                              value={itp.id}
                              onPointerUp={marquerChoixItp}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") marquerChoixItp()
                              }}
                            >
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

                <AvisItpPlanche
                  itp={itps.find((i) => i.id === selectedItp) ?? null}
                  planche={plancheSelectionnee}
                  motifSansProposition={motifProposition}
                />

                <FormField
                  control={form.control}
                  name="plancheId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Planche</FormLabel>
                      {/* QA 2026-09-28 — <select> natif : voir SelectNatif. */}
                      <FormControl>
                        <SelectNatif
                          name="plancheId"
                          value={field.value || ""}
                          onChange={(e) => field.onChange(e.target.value || null)}
                        >
                          <option value="">Sélectionner une planche</option>
                          {planches.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.nom || p.id}
                            </option>
                          ))}
                        </SelectNatif>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Conseils de rotation. Planche adressée par son identifiant et
                    non par son nom : l'enregistrement contrôle la rotation sur
                    l'id, donc passer le libellé exposait les deux verdicts à un
                    repli de résolution différent (et cassait au renommage). */}
                {selectedPlanche && (
                  <RotationAdviceCompact
                    plancheId={selectedPlanche}
                    especeId={selectedEspece || undefined}
                    year={selectedAnnee || undefined}
                  />
                )}

                {/* Bug #10 — Compatibilités voisinage (planches du même îlot). */}
                {selectedEspece && selectedPlanche && (
                  <AdjacenceAdvisor
                    especeId={selectedEspece}
                    plancheId={selectedPlanche}
                    // Occupation prévue : permet d'analyser aussi la planche elle-même.
                    debut={watchedDatePlantation ?? watchedDateSemis}
                    fin={form.watch("finRecolte") ?? form.watch("dateRecolte")}
                  />
                )}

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
                <CardTitle>Dates prévisionnelles</CardTitle>
                {selectedItp && (() => {
                  const itp = itps.find((i) => i.id === selectedItp)
                  if (!itp || (!itp.semaineSemis && !itp.semainePlantation && !itp.semaineRecolte)) return null
                  return (
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-600 bg-blue-50 border border-blue-100 rounded p-2 mt-2">
                      <span>
                        💡 {datesSaisies ? "Calendrier de l'ITP" : "Dates pré-remplies depuis l'ITP"}{" "}
                        <strong>{nomAffichableItp(itp)}</strong> (
                        {[
                          itp.semaineSemis ? `${formatSemaine(itp.semaineSemis)} semis` : null,
                          // QA cmsfxvbab — ITP sans jalon semis/plantation : la
                          // fenêtre d'implantation sert de semis proposé.
                          !itp.semaineSemis && !itp.semainePlantation && itp.semaineImplantationDebut
                            ? `${formatSemaine(itp.semaineImplantationDebut)} implantation (semis proposé)`
                            : null,
                          itp.semainePlantation ? `${formatSemaine(itp.semainePlantation)} plantation` : null,
                          itp.semaineRecolte ? `${formatSemaine(itp.semaineRecolte)} récolte` : null,
                        ].filter(Boolean).join(" · ")}).{" "}
                        {datesSaisies ? "Vos dates saisies sont conservées." : "Modifiable."}
                      </span>
                      <button
                        type="button"
                        className="text-blue-700 underline hover:text-blue-900"
                        onClick={() => {
                          for (const champ of CHAMPS_DATE) saisiesManuellesRef.current.delete(champ)
                          setDatesSaisies(false)
                          // QA cmsfxvbab — même ancrage (et même décalage d'une
                          // fenêtre dépassée) que l'auto-remplissage.
                          appliquerCycleItp(itp, form.getValues("annee") || new Date().getFullYear())
                        }}
                      >
                        {datesSaisies ? "Appliquer les dates de l'ITP" : "Resynchroniser"}
                      </button>
                    </div>
                  )
                })()}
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
                            {...field}
                            value={valeurChampDate(field.value)}
                            onChange={(e) => {
                              const date = e.target.value ? new Date(e.target.value) : null
                              marquerSaisie("dateSemis")
                              field.onChange(date)
                              // Antidater est le geste de qui enregistre un
                              // semis déjà en terre : la case suit la saisie.
                              if (cocherApresSaisieManuelle(date)) {
                                form.setValue("semisFait", true)
                              }
                            }}
                          />
                        </FormControl>
                        {dateSemisInfo && (
                          <p className="text-xs text-amber-700 mt-1">{dateSemisInfo}</p>
                        )}
                        {etapeDejaRealisable(field.value) && (
                          <FormField
                            control={form.control}
                            name="semisFait"
                            render={({ field: fait }) => (
                              <label className="flex items-center gap-2 mt-1 text-xs text-muted-foreground cursor-pointer">
                                <Checkbox
                                  checked={fait.value}
                                  onCheckedChange={(v) => fait.onChange(v === true)}
                                />
                                Semis déjà réalisé
                              </label>
                            )}
                          />
                        )}
                        {alerteSaison?.champ === "dateSemis" && <EncartSaison message={alerteSaison.message} />}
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
                            {...field}
                            value={valeurChampDate(field.value)}
                            onChange={(e) => {
                              const date = e.target.value ? new Date(e.target.value) : null
                              marquerSaisie("datePlantation")
                              field.onChange(date)
                              if (cocherApresSaisieManuelle(date)) {
                                form.setValue("plantationFaite", true)
                              }
                            }}
                          />
                        </FormControl>
                        {etapeDejaRealisable(field.value) && (
                          <FormField
                            control={form.control}
                            name="plantationFaite"
                            render={({ field: fait }) => (
                              <label className="flex items-center gap-2 mt-1 text-xs text-muted-foreground cursor-pointer">
                                <Checkbox
                                  checked={fait.value}
                                  onCheckedChange={(v) => fait.onChange(v === true)}
                                />
                                Plantation déjà réalisée
                              </label>
                            )}
                          />
                        )}
                        {alerteSaison?.champ === "datePlantation" && <EncartSaison message={alerteSaison.message} />}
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
                            {...field}
                            value={valeurChampDate(field.value)}
                            onChange={(e) => {
                              marquerSaisie("dateRecolte")
                              field.onChange(e.target.value ? new Date(e.target.value) : null)
                            }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* Une récolte DURE : sans cette borne, la culture passait
                      « en retard » dès le lendemain de son premier jour. Laissée
                      vide, elle est déduite de l'itinéraire technique. */}
                  <FormField
                    control={form.control}
                    name="finRecolte"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Fin de récolte</FormLabel>
                        <FormControl>
                          <Input
                            type="date"
                            {...field}
                            value={valeurChampDate(field.value)}
                            onChange={(e) => {
                              marquerSaisie("finRecolte")
                              field.onChange(e.target.value ? new Date(e.target.value) : null)
                            }}
                          />
                        </FormControl>
                        <FormDescription>
                          Laissez vide : Gleba la déduit de la durée de récolte de
                          l&apos;itinéraire technique.
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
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
                          <ChampDecimalNombre
                            name={field.name}
                            ref={field.ref}
                            onBlur={field.onBlur}
                            value={field.value ?? null}
                            onNombre={field.onChange}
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
                            onChange={(e) => {
                              marquerSaisie("nbRangs")
                              field.onChange(
                                e.target.value ? parseInt(e.target.value) : null
                              )
                            }}
                          />
                        </FormControl>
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
                            onChange={(e) => {
                              marquerSaisie("espacement")
                              field.onChange(
                                e.target.value ? parseInt(e.target.value) : null
                              )
                            }}
                          />
                        </FormControl>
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
                        {/* Bug #2 — formule active pour rendre transparent
                            l'origine du chiffre et lever l'impression
                            d'une valeur figée depuis l'ITP. */}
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
                {especeSaisie && watchedVariete && (
                  <ManqueSemisVariete
                    espece={especeSaisie}
                    itp={itps.find((i) => i.id === selectedItp)}
                    varieteId={watchedVariete}
                    surfaceM2={(planches.find((p) => p.id === selectedPlanche)?.largeur ?? 0) * (watchedLongueur ?? 0)}
                    nbPlants={watchedQuantite ?? null}
                    semisPrevu={!!watchedDateSemis || !watchedDatePlantation}
                    plantationPrevue={!!watchedDatePlantation}
                  />
                )}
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

            {submitError && (
              <div role="alert" className="space-y-2 text-sm text-red-600">
                <p>{submitError}</p>
                {ajustementsRefus.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {ajustementsRefus.map((a) => (
                      <Button
                        key={a.message}
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => appliquerAjustement(a)}
                      >
                        {a.message}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {infoAjustement && (
              <p role="status" className="text-sm text-emerald-700">{infoAjustement}</p>
            )}

            <div className="flex justify-end gap-4">
              <Link href="/maraichage/cultures">
                <Button variant="outline">Annuler</Button>
              </Link>
              <Button type="submit" disabled={isSubmitting}>
                <Save className="h-4 w-4 mr-2" />
                {isSubmitting ? "Enregistrement..." : "Enregistrer"}
              </Button>
            </div>
          </form>
        </Form>
      </main>

      {/* Bug #1 — Modale alerte violation de rotation. */}
      <Dialog
        open={rotationWarning !== null}
        onOpenChange={(open) => {
          if (!open) setRotationWarning(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              ⚠️ Plan de rotation non respecté
            </DialogTitle>
            <DialogDescription>
              Cette planche suit un plan de rotation qui prévoit une autre famille botanique cette année.
            </DialogDescription>
          </DialogHeader>
          {rotationWarning && (
            <div className="space-y-3 text-sm">
              <div className="rounded-md bg-amber-50 border border-amber-200 p-3 text-amber-900">
                {rotationWarning.violation.message}
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <div className="text-muted-foreground">Famille attendue</div>
                  <div className="font-medium">
                    {rotationWarning.violation.familleAttendue ?? "—"}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Famille demandée</div>
                  <div className="font-medium">
                    {rotationWarning.violation.familleDemandee ?? "—"}
                  </div>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Si vous continuez, la culture sera créée mais marquée « rotation violée » pour traçabilité.
              </p>
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => setRotationWarning(null)}>
              Annuler
            </Button>
            {rotationWarning && (
              <Link
                href={`/maraichage/rotations/${encodeURIComponent(rotationWarning.violation.rotationId)}`}
                target="_blank"
              >
                <Button variant="outline">Voir la rotation</Button>
              </Link>
            )}
            <Button
              variant="default"
              onClick={() => {
                if (!rotationWarning) return
                const payload = rotationWarning.payload
                setRotationWarning(null)
                void submitCulture(payload, true)
              }}
              disabled={isSubmitting}
            >
              Continuer quand même
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
