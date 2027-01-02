"use client"

/**
 * Vue 3D du jardin (vue seule). Réutilise le pipeline de données de l'éditeur
 * 2D : /api/jardin, /api/objets-jardin, /api/arbres, et le moteur pur
 * `plan-croissance` pour la taille des cultures/arbres à la date affichée
 * (frise du bas). Fond de plan partagé avec la 2D (useFondPlan). L'édition
 * reste dans /jardin.
 */

import * as React from "react"
import Link from "next/link"
import { getISOWeek } from "date-fns"
import { useSearchParams } from "next/navigation"
import { ArrowLeft, Droplets, RotateCw, SlidersHorizontal, Tags } from "lucide-react"

import { envergureArbreADate } from "@/lib/plan-croissance"
import { Garden3DView, type Garden3DData, type Objet3D, type Planche3D } from "@/components/garden/garden3d"
import { FicheArrosage } from "@/components/garden/arrosage/FicheArrosage"
import { AnnonceArrosage, nommer, PastilleArrosage, ResumeArrosage } from "@/components/garden/arrosage/ResumeArrosage"
import { FriseTemps } from "@/components/garden/frise/FriseTemps"
import { ProchainEvenement } from "@/components/garden/frise/ProchainEvenement"
import { FicheBatiment } from "@/components/garden/garden3d/FicheBatiment"
import { FichePlanche } from "@/components/garden/garden3d/FichePlanche"
import { GardeFocus } from "@/components/garden/garden3d/GardeFocus"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select"
import { budgetPlants } from "@/components/garden/garden3d/implantation"
import { projeterPlanche, premierContact } from "@/components/garden/garden3d/projection"
import { VUE_ENTIERE, zoneLibre } from "@/components/garden/garden3d/visite"
import { useChargementPlanification } from "@/hooks/use-annee-planification"
import { useAdressePlan } from "@/hooks/use-adresse-plan"
import { arrosageEnfonce, useArrosagePlan, type EtatArrosage } from "@/hooks/use-arrosage-plan"
import { useCouchesPlan } from "@/hooks/use-couches-plan"
import { useElevageBatiments } from "@/hooks/use-elevage-batiments"
import { useExploitation } from "@/hooks/use-exploitation"
import { useFond3D } from "@/hooks/use-fond-3d"
import { useGardenLayers } from "@/hooks/use-garden-layers"
import { useLecturePlan } from "@/hooks/use-lecture-plan"
import { useVisite3D } from "@/hooks/use-visite-3d"
import { projeterGpsSurPlan } from "@/lib/gps-plan-utils"
import { evenementContact, evenementsDeLaCampagne, type JourPlan } from "@/lib/jardin/evenements-plan"
import { decalageSemaines } from "@/lib/jardin/frise"
import { placerPlanches } from "@/lib/jardin/grille-planches"
import { culturesIncertaines, direSansCulture } from "@/lib/jardin/occupation-planche"
import { nommerOuvrage } from "@/lib/jardin/ouvrages-plan"
import { phraseEtatEau } from "@/lib/jardin/phrases-eau"
import { ANNEE_PLAN_MAX, lienPlan2D, lireArrosagePlan, lireBatimentPlan, lireDatePlan, urlPlan3D } from "@/lib/jardin/url-plan"
import { jourLocalISO } from "@/lib/jour-civil"
import { decalerJoursCivils, ecartJoursCivils, rangJourAnnee } from "@/lib/dates/jours-civils"

/** Hauteur (px) des bandeaux haut et bas de la scène quand tout est replié. */
const BANDEAUX_PLAN = 116

/** Valeur d'un ouvrage dans la liste des planches. */
const CHOIX_OUVRAGE = "ouvrage:"

/** Aujourd'hui à midi. Rend `avant` tel quel tant que le jour n'a pas changé. */
function relireJour(avant?: Date): Date {
  const jour = new Date()
  jour.setHours(12, 0, 0, 0)
  return avant && ecartJoursCivils(avant, jour) === 0 ? avant : jour
}

export default function Jardin3DPage() {
  return (
    <React.Suspense fallback={<div className="flex min-h-0 items-center justify-center" style={{ height: "calc(100dvh - var(--app-header-h, 0px) - var(--navigation-basse-h, 0px))" }}>Chargement…</div>}>
      <Jardin3DContent />
    </React.Suspense>
  )
}

function Jardin3DContent() {
  const searchParams = useSearchParams()
  // « all » : toutes les parcelles, comme en 2D (FB-USFJJD).
  const parcelle = searchParams.get("parcelle")
  const parcelleId = parcelle && parcelle !== "all" ? parcelle : null
  return (
    <PlanDate
      key={parcelleId} parcelleId={parcelleId} dateInitiale={searchParams.get("date")}
      arrosageAdresse={lireArrosagePlan(searchParams)} batimentAdresse={lireBatimentPlan(searchParams)}
    />
  )
}

interface PlanDateProps {
  parcelleId: string | null
  dateInitiale: string | null
  arrosageAdresse: boolean
  batimentAdresse: number | null
}

function PlanDate({ parcelleId, dateInitiale, arrosageAdresse, batimentAdresse }: PlanDateProps) {
  const { couches, sessionExpiree, nonChargees, enLecture: couchesEnLecture, relireEchecs } = useCouchesPlan(parcelleId)
  const { fond, fond3D, pret: fondPret, echec: fondEnEchec, enLecture: fondEnLecture, recharger: rechargerFond } = useFond3D(parcelleId)
  const [autoRotate, setAutoRotate] = React.useState(false)
  const [showLabels, setShowLabels] = React.useState(false)
  const [heureSolaire, setHeureSolaire] = React.useState(14)
  /** Jour choisi, AAAA-MM-JJ ; `null` : aujourd'hui, même quand la page est retrouvée le lendemain. */
  const [jourChoisi, setJourChoisi] = React.useState(() => {
    const date = lireDatePlan(dateInitiale)
    return date && ecartJoursCivils(new Date(), date) !== 0 ? jourLocalISO(date) : null
  })
  const [selectedPlancheId, setSelectedPlancheId] = React.useState<string | null>(null)
  const [ficheReduite, setFicheReduite] = React.useState(false)
  const [sans3D, setSans3D] = React.useState(false)
  // Outils du haut repliés par défaut, en faible hauteur seulement.
  const [outilsOuverts, setOutilsOuverts] = React.useState(false)
  /** « Mois, année et heure » de la frise, repliés sur les petits écrans. */
  const [reglagesOuverts, setReglagesOuverts] = React.useState(false)
  /** Jour rejoint par « Prochain événement » : ses planches sont repérées sur le plan. */
  const [repere, setRepere] = React.useState<JourPlan | null>(null)
  const [historiqueRepere, setHistoriqueRepere] = React.useState(false)
  // L'adresse suit ensuite le bâtiment ouvert : seule sa première valeur est une demande.
  const [batimentDemande] = React.useState(batimentAdresse)
  const cadre = React.useRef<HTMLDivElement>(null)
  const retourRef = React.useRef<HTMLAnchorElement>(null)
  const outilsRef = React.useRef<HTMLButtonElement>(null)
  const choixPlancheRef = React.useRef<HTMLButtonElement>(null)
  const titreFicheRef = React.useRef<HTMLHeadingElement>(null)
  const ficheChoisie = React.useRef(false)

  // Date d'ancrage (aujourd'hui) + date affichée (frise)
  const [today, setToday] = React.useState(relireJour)
  React.useEffect(() => {
    const retour = () => setToday(relireJour)
    window.addEventListener("focus", retour)
    document.addEventListener("visibilitychange", retour)
    return () => {
      window.removeEventListener("focus", retour)
      document.removeEventListener("visibilitychange", retour)
    }
  }, [])
  const dateAffichee = React.useMemo(
    () => jourChoisi ? new Date(`${jourChoisi}T12:00:00`) : today,
    [today, jourChoisi]
  )
  const offsetDays = ecartJoursCivils(today, dateAffichee)
  const setOffsetDays = (jours: number) => setJourChoisi(jours ? jourLocalISO(decalerJoursCivils(today, jours)) : null)
  const estAujourdhui = offsetDays === 0
  const jourAffiche = jourLocalISO(dateAffichee)
  const [, , reglageArrosage] = useGardenLayers(arrosageAdresse)
  // Seul un réglage demandé passe dans l'adresse et les liens, pas celui allumé d'office.
  const arrosageDemande = reglageArrosage.allume && reglageArrosage.choisi
  const { peutEcrire } = useExploitation()
  const annee = dateAffichee.getFullYear()
  const campagne = useChargementPlanification<Planche3D[]>(urlPlan3D(annee, parcelleId), null)
  const etatCampagne = campagne.chargement ? "chargement" : Array.isArray(campagne.resultat) ? "prete" : "echec"

  // En changeant d'année, conserver le cadrage et les planches nues pendant
  // la requête. Seule la réponse correspondant à l'année choisie est visible.
  const [planchesNues, setPlanchesNues] = React.useState<Planche3D[] | null>(null)
  React.useEffect(() => {
    if (Array.isArray(campagne.resultat)) {
      setPlanchesNues(campagne.resultat.map(p => ({ ...p, cultures: [] })))
    }
  }, [campagne.resultat])
  // Une planche jamais placée (créée depuis Maraîchage) prend la même place
  // qu'en 2D : toutes s'empilaient à l'origine de la scène.
  const planchesAnnee = React.useMemo(() => {
    const lues = Array.isArray(campagne.resultat) ? campagne.resultat : planchesNues
    return lues && placerPlanches(lues).planches
  }, [campagne.resultat, planchesNues])

  // Données dérivées à la date affichée (croissance des cultures + envergure des arbres)
  const data: Garden3DData | null = React.useMemo(() => {
    if (!couches) return null
    const planches = (planchesAnnee ?? []).map(p => projeterPlanche(p, dateAffichee, today))
    const arbres = couches.arbres.map((a) => {
      const arbre = a as {
        gpsLat?: unknown
        gpsLng?: unknown
        posX?: unknown
        posY?: unknown
      }
      const position =
        couches.geometryParcelle &&
        fond &&
        fond3D &&
        fond.source === "parcelle" &&
        fond.parcelleKey === parcelleId &&
        fond.contour &&
        typeof arbre.gpsLat === "number" &&
        typeof arbre.gpsLng === "number"
          ? projeterGpsSurPlan({
              gpsLat: arbre.gpsLat,
              gpsLng: arbre.gpsLng,
              geometryGeoJson: couches.geometryParcelle,
              contour: fond.contour,
              fond,
              imageWidth: fond3D.imageWidth,
              imageHeight: fond3D.imageHeight,
            })
          : null
      return {
        ...(a as object),
        posX: position?.x ?? arbre.posX,
        posY: position?.y ?? arbre.posY,
        envergure: envergureArbreADate(a as never, dateAffichee, today),
      }
    })
      // D369 — avant sa plantation l'arbre n'existe pas : la scène lui gardait
      // un modèle à sa taille minimale. Même seuil que le plan 2D.
      .filter((a) => {
        if (a.envergure > 0.05) return true
        const plantation = (a as { datePlantation?: string | Date | null }).datePlantation
        return !(plantation && new Date(plantation).getTime() > dateAffichee.getTime())
      })
    // Le soleil et les feuillages de la scène suivent le nord : une demi-année plus loin pour le sud.
    const dateScene = couches.hemisphere === "sud" ? decalerJoursCivils(dateAffichee, 182) : dateAffichee
    return { jourAnnee: rangJourAnnee(dateScene) + 1, semaine: getISOWeek(dateScene), planches, objets: couches.objets as never, arbres: arbres as never }
  }, [couches, planchesAnnee, dateAffichee, today, fond, fond3D, parcelleId])

  // Conserver seulement l'identifiant : la planche sélectionnée doit toujours
  // provenir des données recalculées par la frise.
  const selectedPlanche = React.useMemo(
    () => data?.planches.find((planche) => planche.id === selectedPlancheId) ?? null, [data, selectedPlancheId])
  /** La même, avec les cultures de toute la campagne. */
  const plancheSource = React.useMemo(
    () => planchesAnnee?.find(p => p.id === selectedPlancheId) ?? null, [planchesAnnee, selectedPlancheId])

  const { visite, ouvrages, ouvert: ouvrageOuvert, entrer, montrer, refermer } = useVisite3D(data?.objets, batimentDemande)
  const { elevage, echec: elevageEnEchec, enAttente: elevageAttendu, relire: relireElevage } = useElevageBatiments(ouvrages.length > 0, jourLocalISO(today))
  const batimentOuvert = elevage?.batiments.find(b => b.id === ouvrageOuvert?.id)
  /** Les bêtes que la scène montre dans chaque bâtiment ouvert, et combien elle en a dessiné. */
  const betes = React.useMemo(() => new Map(elevage?.batiments.map(b => [b.id, b.lots.flatMap(l => l.allures ?? [])])), [elevage])
  const [dessinees, setDessinees] = React.useState<ReadonlyMap<number, number>>(new Map())
  const compterBetes = React.useCallback((id: number, nombre: number) => setDessinees(d => (d.get(id) ?? 0) === nombre ? d : new Map(d).set(id, nombre)), [])
  /** Le bâtiment ouvert, quand des lots y logent. Leur fiche s'efface devant celle d'une planche choisie. */
  const batimentHabite = !selectedPlanche && batimentOuvert?.lots.length ? batimentOuvert : null
  const ficheOuverte = !!selectedPlanche || !!batimentHabite
  /** Bâtiment vide, quand des lots en attendent un. */
  const aLoger = peutEcrire && batimentOuvert?.type === "batiment" && !batimentOuvert.lots.length && !!elevage?.sansBatiment.length

  const nonCharges = [...nonChargees, ...(fondEnEchec ? ["fond de plan"] : []), ...(elevageEnEchec ? ["animaux des bâtiments"] : [])]
  const relectureEnCours = couchesEnLecture || fondEnLecture
  function reessayer() {
    rendreFocus()
    relireEchecs()
    if (fondEnEchec) void rechargerFond()
    if (elevageEnEchec) void relireElevage()
  }

  /** Place que les outils, la frise et la fiche laissent à la scène. */
  const lireZone = React.useCallback(() => {
    const toile = cadre.current?.querySelector("canvas")
    const panneaux = [...cadre.current?.querySelectorAll("[data-panneau]") ?? []]
    return toile ? zoneLibre(toile.getBoundingClientRect(), panneaux.map(p => p.getBoundingClientRect())) : VUE_ENTIERE
  }, [])
  // Vide = rien dans le jardin, à aucune date. Un jardin dont le seul arbre
  // n'est pas encore planté à la date choisie garde sa scène et sa frise :
  // sans elle, impossible de revenir à aujourd'hui sans recharger.
  const isEmpty =
    etatCampagne === "prete" && data && couches && data.planches.length === 0 && data.objets.length === 0 && couches.arbres.length === 0 && !nonChargees.length && !fond3D
  const rienACetteDate =
    etatCampagne === "prete" && !isEmpty && !!data && data.planches.length === 0 && data.objets.length === 0 && data.arbres.length === 0 && !nonChargees.length && !fond3D
  const sceneOuverte = !sessionExpiree && !!data && fondPret && !isEmpty && !sans3D

  const lecture = useLecturePlan({
    pret: sceneOuverte && etatCampagne === "prete",
    echec: etatCampagne === "echec",
    toile: () => cadre.current?.querySelector("canvas"),
    avancer: () => {
      const suivant = decalageSemaines(today, offsetDays, 1)
      if (suivant !== null) setOffsetDays(suivant)
      return suivant !== null
    },
  })
  // Pendant la lecture, une étape sur cinq : une page rechargée reprend à quelques semaines près.
  const adresseAEcrire = !lecture.active || Math.floor(offsetDays / 7) % 5 === 0
  useAdressePlan(adresseAEcrire ? { jour: jourAffiche, aujourdhui: estAujourdhui, arrosage: arrosageDemande, batiment: visite?.objet ?? null } : null)

  const arrosage = useArrosagePlan({
    // La lecture traverse la date du jour sans s'y arrêter : ni conseil demandé, ni gouttes le temps d'une étape.
    reglage: reglageArrosage, jour: jourAffiche, aujourdhui: estAujourdhui && !lecture.active,
    planches: etatCampagne === "prete" ? data?.planches ?? null : null,
  })
  const arrosageAllume = arrosageEnfonce(reglageArrosage, arrosage)
  /** Rien à en dire pendant la lecture : « Revenir à aujourd'hui » paraîtrait dès l'appui. */
  const arrosageMontre: EtatArrosage = lecture.active ? { etat: "inactif" } : arrosage
  const eau = arrosage.etat === "pret" ? arrosage.bilan.planches : undefined
  const [arrosageOuvert, setArrosageOuvert] = React.useState(false)
  const etatEau = (id: string) => {
    const planche = eau?.get(id)
    return planche ? phraseEtatEau(planche) : ""
  }

  // Budget de la campagne en cours, sans les cultures terminées : le contact
  // annoncé ne change pas selon la date affichée.
  const contact = React.useMemo(() => plancheSource && planchesAnnee
    ? premierContact(plancheSource, annee, budgetPlants(planchesAnnee.map(p => projeterPlanche(p, today))), today)
    : null, [planchesAnnee, plancheSource, annee, today])
  const jours = React.useMemo(() => etatCampagne === "prete" && planchesAnnee
    ? evenementsDeLaCampagne(planchesAnnee, annee, jourLocalISO(today), plancheSource && contact ? [evenementContact(plancheSource, contact)] : [])
    : null, [etatCampagne, planchesAnnee, annee, today, plancheSource, contact])

  /** Une culture terminée a pu y être en place ce jour-là, sans que rien ne le dise. */
  const incompletes = React.useMemo(
    () => planchesAnnee?.filter(p => culturesIncertaines(p, dateAffichee, today).length > 0) ?? [], [planchesAnnee, dateAffichee, today])
  const historique = offsetDays < 0 && incompletes.length > 0
    ? `Historique incomplet sur ${incompletes.length} planche${incompletes.length > 1 ? "s" : ""}` : ""
  const historiqueMontre = historiqueRepere && !repere && offsetDays < 0
  const reperees = React.useMemo(() => {
    const ids = repere ? repere.plancheIds : historiqueMontre ? incompletes.map(p => p.id) : []
    return ids.length ? new Set(ids) : undefined
  }, [repere, historiqueMontre, incompletes])
  const direPlancheNue = (id: string) =>
    etatCampagne === "chargement" ? `Chargement des cultures de ${annee}…`
      : etatCampagne === "echec" ? `Cultures de ${annee} non lues`
      : incompletes.some(p => p.id === id) ? "Historique incomplet"
      : direSansCulture(dateAffichee, today)

  const planchesAuChoix = React.useMemo(() => [...(planchesAnnee ?? [])]
    .sort((a, b) => (a.nom || "").localeCompare(b.nom || "", "fr", { numeric: true })), [planchesAnnee])

  const nommerPlanche = (p: { nom?: string | null; parcelleGeo?: { nom: string | null } | null }) =>
    (p.nom || "Planche") + (!parcelleId && p.parcelleGeo?.nom ? ` · ${p.parcelleGeo.nom}` : "")

  /** Tout geste sur la frise : la lecture s'arrête, et « Aujourd'hui » suit une page ouverte depuis la veille. */
  function interrompre() {
    lecture.arreter()
    setToday(relireJour)
  }
  /** Toute date choisie à la main passe ici : les repères d'un autre jour s'effacent. */
  function allerAu(decalage: number) {
    interrompre()
    setRepere(null)
    setOffsetDays(decalage)
  }
  const allerAuJour = (jour: string) => allerAu(ecartJoursCivils(today, new Date(jour + "T12:00:00")))
  function basculerLecture() {
    if (lecture.active) return lecture.arreter()
    setRepere(null)
    setHistoriqueRepere(false)
    // Une animation à la fois : sans carte graphique, les images de la rotation passent avant l'étape attendue.
    setAutoRotate(false)
    lecture.lire()
  }
  function choisirPlanche(id: string, reduite = false, surPlace = false) {
    lecture.arreter()
    setSelectedPlancheId(id)
    setFicheReduite(reduite)
    const planche = planchesAnnee?.find(p => p.id === id)
    if (planche) montrer(planche, surPlace)
    // Sur un petit écran, la fiche prend leur place.
    setOutilsOuverts(false)
    setReglagesOuverts(false)
  }
  /** La fiche fermée, une serre reste ouverte sur ses autres planches ; l'abri d'une seule planche se referme avec elle. */
  function fermerFiche() {
    setSelectedPlancheId(null)
    if (visite?.planche && visite.objet === null) refermer()
  }
  // Échap ferme d'abord la fiche, puis la vue en coupe, où que soit le focus.
  const surEchap = React.useRef(() => {})
  surEchap.current = selectedPlanche ? fermerFiche : refermer
  const enCoupe = ouvrageOuvert !== null
  React.useEffect(() => {
    if (!enCoupe) return
    const touche = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) surEchap.current() }
    window.addEventListener("keydown", touche)
    return () => window.removeEventListener("keydown", touche)
  }, [enCoupe])
  function visiter(ouvrage: Objet3D) {
    lecture.arreter()
    entrer(ouvrage)
    // La fiche d'une planche restée ailleurs cacherait la moitié de l'ouvrage.
    setSelectedPlancheId(null)
    setOutilsOuverts(false)
    setReglagesOuverts(false)
  }
  /** Depuis une liste : le focus va à la fiche ouverte. */
  function ouvrirFiche(id: string, reduite?: boolean) {
    choisirPlanche(id, reduite)
    requestAnimationFrame(() => titreFicheRef.current?.focus())
  }
  /** Quand l'élément utilisé disparaît, le focus revient au premier outil du haut qui peut le prendre. */
  function rendreFocus() {
    for (const { current } of [choixPlancheRef, outilsRef, retourRef]) {
      current?.focus()
      if (current && document.activeElement === current) return
    }
  }

  const btn = "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium shadow-sm sm:px-3 sm:text-sm backdrop-blur transition motion-reduce:transition-none"
  const eteint = "bg-white/90 text-gray-700 hover:bg-white"
  const allume = "bg-emerald-600 text-white forced-colors:underline"
  const repli = outilsOuverts ? "" : "[@media(max-height:500px)]:hidden"
  // En paysage au téléphone, les messages se rangent à côté des outils : centrés, ils cacheraient le jardin.
  const message = "flex justify-center [&:not(:empty)]:mt-2 [@media(max-height:500px)]:!mt-0"
  const pastille = "pointer-events-auto flex min-h-11 items-center gap-3 rounded-xl bg-white/95 px-4 text-sm font-medium text-gray-800 shadow [&>span]:py-1"
  const lien = "min-h-11 shrink-0 rounded text-emerald-800 underline disabled:text-gray-600 disabled:no-underline"

  return (
    // Zoom à 400 % (320 × 256) : la scène garde 20 rem et la page défile, sinon la frise couvrirait les outils ;
    // les marges de défilement gardent le focus hors des barres. -mb-4 : la réserve du bas de page, inutile ici.
    <div ref={cadre} className="relative flex min-h-0 min-w-0 w-full flex-col overflow-hidden bg-gradient-to-b from-sky-100 to-emerald-50 [&:fullscreen]:!h-[100dvh] [@media(max-width:1023px)]:-mb-4 [@media(max-width:479px)_and_(max-height:300px)]:min-h-[20rem] [@media(max-width:479px)_and_(max-height:300px)]:[&_:is(a,button,input,select)]:scroll-mb-[calc(var(--navigation-basse-h,0px)+4px)] [&_:is(a,button,input,select)]:scroll-mt-[calc(max(3.25rem,var(--app-header-visible-h,0px))+4px)]" style={{ height: "calc(100dvh - var(--app-header-h, 0px) - var(--navigation-basse-h, 0px))" }}>
      {/* Outils et messages du haut, à côté de la fiche ouverte. */}
      <div
        data-panneau=""
        onKeyDown={event => {
          // La liste des planches, ouverte, se ferme d'abord elle-même.
          if (event.key !== "Escape" || event.defaultPrevented || !outilsOuverts) return
          event.preventDefault()
          setOutilsOuverts(false)
          outilsRef.current?.focus()
        }}
        className={`pointer-events-none absolute inset-x-3 top-3 flex flex-col [&>*]:relative [&>*]:z-10 [@media(max-height:500px)]:inset-x-1 [@media(max-height:500px)]:top-1 [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:flex-wrap [@media(max-height:500px)]:items-start [@media(max-height:500px)]:gap-1 ${ficheOuverte ? `md:mr-[min(24rem,50%)] ${reglagesOuverts ? "[@media(max-height:500px)]:mr-0" : "[@media(max-height:500px)]:mr-[min(24rem,50%)]"}` : ""}`}
      >
      <div className="flex flex-wrap items-center justify-between gap-2 [@media(max-height:500px)]:gap-1">
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 [@media(max-height:500px)]:gap-1">
          <Link ref={retourRef} href={lienPlan2D(parcelleId, dateAffichee, arrosageDemande)} className={`${btn} ${eteint}`}>
            <ArrowLeft className="h-4 w-4" />
            Plan 2D
          </Link>
          <span className="hidden rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white shadow-sm sm:inline-flex [@media(max-height:500px)]:hidden">
            Vue 3D
          </span>
          <button
            ref={outilsRef}
            type="button"
            onClick={() => setOutilsOuverts((v) => !v)}
            aria-expanded={outilsOuverts} aria-controls="choix-planche-3d outils-plan-3d"
            className={`${btn} hidden [@media(max-height:500px)]:inline-flex ${outilsOuverts ? allume : eteint}`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            Outils
          </button>
          {sceneOuverte && planchesAuChoix.length + ouvrages.length > 0 && (
            <Select value={selectedPlanche?.id ?? (ouvrageOuvert ? CHOIX_OUVRAGE + ouvrageOuvert.id : "")}
              onValueChange={id => {
                const ouvrage = ouvrages.find(o => CHOIX_OUVRAGE + o.id === id)
                if (!ouvrage && !id) return
                ficheChoisie.current = true
                if (ouvrage) visiter(ouvrage)
                else choisirPlanche(id)
              }}>
              <SelectTrigger ref={choixPlancheRef} id="choix-planche-3d"
                aria-label={ouvrages.length === 0 ? "Choisir une planche pour ouvrir sa fiche" : planchesAuChoix.length ? "Choisir une planche ou un bâtiment" : "Choisir un bâtiment"}
                className={`${btn} h-11 w-auto max-w-[12rem] border-0 [&>span]:block [&>span]:truncate ${eteint} focus:ring-2 focus:ring-emerald-700 data-[placeholder]:text-gray-700 ${repli}`}>
                <SelectValue placeholder={planchesAuChoix.length ? "Choisir une planche" : "Choisir un bâtiment"}>
                  {selectedPlanche ? nommerPlanche(selectedPlanche) : ouvrageOuvert && nommerOuvrage(ouvrageOuvert)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent className="motion-reduce:!animate-none" onCloseAutoFocus={event => {
                // Après un choix, le focus va à la fiche ouverte et non au sélecteur (FB-XB5GV5).
                if (ficheChoisie.current && titreFicheRef.current) {
                  event.preventDefault()
                  titreFicheRef.current.focus()
                }
                ficheChoisie.current = false
              }}>
                {planchesAuChoix.map(p => (
                  <SelectItem key={p.id} value={p.id} className="min-h-11">
                    {nommerPlanche(p)}
                    {etatEau(p.id) && ` · ${etatEau(p.id)}`}
                  </SelectItem>
                ))}
                {ouvrages.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>Serres et bâtiments</SelectLabel>
                    {ouvrages.map(o => (
                      <SelectItem key={o.id} value={CHOIX_OUVRAGE + o.id} className="min-h-11">{nommerOuvrage(o)}</SelectItem>
                    ))}
                  </SelectGroup>
                )}
              </SelectContent>
            </Select>
          )}
        </div>
        <div id="outils-plan-3d" className={`pointer-events-auto ml-auto flex flex-wrap items-center justify-end gap-2 [@media(max-height:500px)]:gap-1 ${repli}`}>
          <button
            type="button"
            onClick={() => reglageArrosage.choisir(!arrosageAllume)}
            aria-pressed={arrosageAllume}
            title="Montrer les planches qui manquent d'eau"
            className={`${btn} ${arrosageAllume ? allume : eteint}`}
          >
            <Droplets className="h-4 w-4" />
            Arrosage
          </button>
          {!sans3D && <>
          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            aria-pressed={showLabels}
            className={`${btn} ${showLabels ? allume : eteint}`}
          >
            <Tags className="h-4 w-4" />
            Étiquettes
          </button>
          {/* Animations réduites : la rotation ne se propose pas, mais s'arrête toujours. */}
          <button
            type="button"
            onClick={() => {
              lecture.arreter()
              setAutoRotate((v) => !v)
            }}
            aria-pressed={autoRotate}
            className={`${btn} ${autoRotate ? allume : `${eteint} motion-reduce:hidden`}`}
          >
            <RotateCw className={`h-4 w-4 ${autoRotate ? "motion-safe:animate-spin" : ""}`} />
            Rotation
          </button>
          </>}
        </div>
      </div>
      <div role="status" className={message}>
        {sceneOuverte && ouvrageOuvert && (
          // La fiche du bâtiment porte déjà son nom et de quoi le refermer.
          <p className={batimentHabite ? "sr-only" : pastille}>
            <span>Vue en coupe&nbsp;: {nommerOuvrage(ouvrageOuvert)}</span>
            {aLoger && <Link href="/elevage/batiments" className={`${lien} inline-flex items-center`}>Y loger un lot</Link>}
            {!batimentHabite && <button type="button" className={lien} onClick={refermer}>Refermer</button>}
          </p>
        )}
      </div>
      <AnnonceArrosage etat={arrosageMontre} />
      <div role="status" className={message}>
        {sceneOuverte && etatCampagne !== "prete" && (
          <p className={pastille}>
            {etatCampagne === "echec" ? (
              <>
                <span>Impossible de charger les cultures de {annee}.</span>
                <button type="button" className={lien} onClick={() => campagne.recharger()}>Réessayer</button>
              </>
            ) : `Chargement des cultures de ${annee}…`}
          </p>
        )}
      </div>
      {sceneOuverte && etatCampagne !== "echec" && (
        // Dépliée, au-dessus de la fiche et de la frise. Au téléphone, « Revenir à aujourd'hui » passerait sous la fiche.
        <div className={`${message} ${arrosageOuvert && eau ? "!z-30" : ""} ${ficheOuverte && arrosageMontre.etat === "autre-jour" ? "hidden md:flex [@media(max-height:500px)]:flex" : ""}`}>
          <PastilleArrosage
            etat={arrosageMontre} ouverte={arrosageOuvert} onOuvrir={setArrosageOuvert}
            onChoisir={id => ouvrirFiche(id)} onAujourdhui={() => allerAu(0)} avecArbres={data.arbres.length > 0}
          />
        </div>
      )}
      {sceneOuverte && historique && (
        // Sur un petit écran, la fiche ouverte le dit pour sa planche.
        <div className={`${message} ${ficheOuverte ? "hidden md:flex [@media(max-height:500px)]:hidden" : ""}`}>
          <p className={pastille}>
            <span>
              {historique}
              <span role="status">{historiqueMontre && ` : ${nommer(incompletes)}`}</span>
            </span>
            <button type="button" className={lien} aria-label={historiqueMontre ? "Masquer les repères" : undefined}
              onClick={() => {
                lecture.arreter()
                setRepere(null)
                setHistoriqueRepere(!historiqueMontre)
              }}>
              {historiqueMontre ? "Masquer" : "Repérer"}
            </button>
          </p>
        </div>
      )}
      {sceneOuverte && nonCharges.length > 0 && (
        <div role="status" className={message}>
          <p className={pastille}>
            <span>Plan incomplet. Éléments non chargés : {nonCharges.join(", ")}.</span>
            <button type="button" disabled={relectureEnCours} onClick={reessayer} className={lien}>
              {relectureEnCours ? "Chargement…" : "Réessayer"}
            </button>
          </p>
        </div>
      )}
      </div>

      {/* Contenu */}
      {sessionExpiree ? (
        <div className="flex h-full items-center justify-center">
          <div className="rounded-xl bg-white/90 px-6 py-4 text-center shadow">
            <p className="text-sm font-medium text-gray-700">Session expirée. Reconnectez-vous.</p>
            <Link href="/login" className="mt-2 inline-block text-sm text-emerald-700 underline">
              Se connecter
            </Link>
          </div>
        </div>
      ) : !data || !fondPret ? (
        <div className="flex h-full items-center justify-center">
          <div className="flex flex-col items-center gap-3 text-emerald-700">
            <div className="h-8 w-8 rounded-full border-2 border-emerald-300 border-t-emerald-600 motion-safe:animate-spin" />
            <p className="text-sm font-medium">Chargement du jardin…</p>
          </div>
        </div>
      ) : isEmpty ? (
        <div className="flex h-full items-center justify-center">
          <div className="rounded-xl bg-white/90 px-6 py-4 text-center shadow">
            <p className="text-sm font-medium text-gray-700">Aucune planche, aucun objet ni arbre à afficher.</p>
            <Link href="/jardin" className="mt-2 inline-block text-sm text-emerald-700 underline">
              Composer le plan en 2D
            </Link>
          </div>
        </div>
      ) : sans3D ? (
        <div className="flex h-full overflow-y-auto px-3 pb-3 pt-16">
          <div className="m-auto max-w-md space-y-3">
          <div role="alert" className="rounded-xl bg-white/95 px-6 py-4 text-center shadow">
            <p className="text-sm font-semibold text-gray-900">La vue 3D ne peut pas s&apos;afficher sur cet appareil.</p>
            <p className="mt-1 text-sm text-gray-700">
              Votre navigateur ne donne pas accès au rendu 3D (WebGL). Activez l&apos;accélération graphique dans ses réglages, essayez un autre navigateur ou continuez sur le plan 2D.
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4">
              <Link href={lienPlan2D(parcelleId, dateAffichee, arrosageDemande)} className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald-800 underline">
                Ouvrir le plan 2D
              </Link>
              <button type="button" onClick={() => setSans3D(false)} className="min-h-11 text-sm font-medium text-emerald-800 underline">
                Réessayer
              </button>
            </div>
          </div>
          {arrosageMontre.etat !== "inactif" && (
            <section aria-label="Arrosage du jour" className="rounded-xl bg-white/95 px-6 py-4 shadow">
              <ResumeArrosage etat={arrosageMontre} onAujourdhui={() => allerAu(0)} avecArbres={data.arbres.length > 0} />
            </section>
          )}
          </div>
        </div>
      ) : (
        <>
          {planchesAnnee && (
            <Garden3DView
              data={data} fond={fond3D} autoRotate={autoRotate} showLabels={showLabels}
              heureSolaire={heureSolaire} voirContacts={(selectedPlanche?.cultures.length ?? 0) > 1}
              selectedPlancheId={selectedPlancheId} onSelectPlanche={planche => choisirPlanche(planche.id, false, true)}
              // Demandé par l'adresse, un bâtiment attend ses lots : la caméra se cadre à côté de leur fiche.
              visite={elevageAttendu && batimentDemande !== null && visite?.objet === batimentDemande ? null : visite} onVisite={visiter} zoneLibre={lireZone}
              betes={betes} onCompte={compterBetes}
              reperees={reperees} direPlancheNue={direPlancheNue}
              eau={eau} bandeaux={BANDEAUX_PLAN} onIndisponible={() => setSans3D(true)}
            />
          )}

          {rienACetteDate && (
            <div className="pointer-events-none absolute inset-x-0 top-1/3 z-10 flex justify-center px-3">
              <p className="rounded-xl bg-white/90 px-6 py-4 text-center text-sm font-medium text-gray-700 shadow">
                Rien n&apos;est encore planté à cette date.
              </p>
            </div>
          )}

          <div className="pointer-events-none absolute inset-0 z-20 flex flex-col-reverse gap-2 pb-3 [@media(max-height:500px)]:pb-1">
            {/* Laisser à droite la place de la bulle d'assistance, à gauche celle de l'avis sur grand écran. */}
            <div data-panneau="" className={`pointer-events-none flex shrink-0 justify-center pl-3 pr-[80px] lg:pl-[76px] ${ficheOuverte ? `${reglagesOuverts ? "" : "max-md:[--place-haut:8rem]"} md:mr-[min(24rem,50%)] md:pr-3 [@media(max-height:500px)]:mr-0 [@media(max-height:500px)]:pr-[80px]` : ""}`}>
              <FriseTemps
                date={dateAffichee} aujourdhui={today} hemisphere={couches?.saisons ?? null}
                lecture={lecture} campagne={etatCampagne} remarque={historique}
                heureSolaire={heureSolaire} onHeureSolaire={setHeureSolaire}
                onDecalage={allerAu} onLecture={basculerLecture} onInteraction={interrompre}
                ouvert={reglagesOuverts} onOuvrir={setReglagesOuverts}
                evenement={planchesAnnee?.length !== 0 && (
                  <ProchainEvenement
                    jours={jours} echec={etatCampagne === "echec"} annee={annee}
                    jour={jourAffiche} aujourdhui={jourLocalISO(today)}
                    planche={selectedPlanche && { id: selectedPlanche.id, nom: selectedPlanche.nom || "Planche" }}
                    repere={repere}
                    onAller={jour => {
                      allerAuJour(jour.jour)
                      setHistoriqueRepere(false)
                      setRepere(jour)
                    }}
                    onAnneeSuivante={annee < ANNEE_PLAN_MAX ? () => allerAu(ecartJoursCivils(today, new Date(annee + 1, 0, 1))) : null}
                    // Réduite au téléphone : entière, elle cacherait les planches qui viennent d'être repérées.
                    onChoisirPlanche={id => ouvrirFiche(id, true)}
                    onEffacer={() => setRepere(null)}
                  />
                )}
              />
            </div>
            {selectedPlanche && plancheSource && (
              <FichePlanche
                key={selectedPlanche.id} planche={selectedPlanche} source={plancheSource} titreRef={titreFicheRef}
                campagne={etatCampagne} annee={annee} date={dateAffichee} aujourdhui={today}
                contact={contact} onDate={allerAuJour} onFermer={fermerFiche} effacee={reglagesOuverts} reduite={ficheReduite}
                arrosage={
                  <FicheArrosage
                    etat={arrosageMontre} plancheId={selectedPlanche.id} peutEcrire={peutEcrire}
                    className="border-b border-lin pb-3 md:pb-5"
                  />
                }
                sansCumul7j={!!eau?.get(selectedPlanche.id)?.pluie}
              />
            )}
            {batimentHabite && (
              <FicheBatiment
                key={batimentHabite.id} batiment={batimentHabite} dessinees={dessinees.get(batimentHabite.id)} titreRef={titreFicheRef}
                autreJour={estAujourdhui ? null : jourAffiche} effacee={reglagesOuverts} onFermer={refermer}
              />
            )}
          </div>
        </>
      )}
      <GardeFocus zone={cadre} rendre={rendreFocus} />
    </div>
  )
}
