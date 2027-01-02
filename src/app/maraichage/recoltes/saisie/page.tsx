"use client"

/**
 * Page de saisie rapide des recoltes
 */

import { CODE_ENVOI_ANNULE, DEJA_ENREGISTRE, ENTETE_DEJA_CREE, type OptionsCreation } from "@/lib/creation-cliente"
import { lireNombreSaisi } from "@/lib/saisie/nombre"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import { signalerAvertissementsRecolte } from "@/lib/recolte/dar-ecran"
import { cleLignee } from "@/lib/recolte/lignee"
import * as React from "react"
import Link from "next/link"
import { ArrowLeft, BarChart3, Save } from "lucide-react"
import { format } from "date-fns"
import { fr } from "date-fns/locale"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useToast } from "@/hooks/use-toast"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import {
  RENDEMENT_COMPTE_EN,
  libelleUniteQuantite,
  lireUniteQuantite,
  rendementParM2,
  uniteQuantiteRecolte,
  type UniteQuantite,
} from "@/lib/recolte/projection"
import { lienChezMoiEspece } from "@/lib/especes/fiche-url"
import { midiLocalDuJour } from "@/lib/cultures/champ-date"
import { estPreteARecolter as estPreteLeJour } from "@/lib/cultures/tri-recolte"
import { jourLocalISO } from "@/lib/jour-civil"
import { MESSAGE_RECOLTE_FUTURE } from "@/lib/interventions/date-realisee"
import {
  ajouterQuantite,
  formatQuantitesPesees,
  type QuantiteParUnite,
} from "@/lib/recolte/quantites"
import { libelleUniteRendement } from "@/lib/validations/espece"
import { surfaceCultureM2 } from "@/lib/culture-surface"
import { useJourNavigateur } from "@/hooks/use-jour-navigateur"
import { BoutonPartagerRecolte } from "@/components/avis/PartagerRecolte"
import { formatNombre } from "@/lib/format-utils"
import { Label } from "@/components/ui/label"

interface Culture {
  id: number
  especeId: string
  varieteId: string | null
  plancheId: string | null
  /** Longueur cultivée (m) : portion de la planche occupée par CETTE culture. */
  longueur: number | null
  dateRecolte: string | null
  finRecolte: string | null
  terminee: string | null
  espece: { id: string; nom: string | null; rendement: number | null; uniteRendement: string | null }
  variete: { id: string; nom: string | null } | null
  planche: { id: string; nom?: string; longueur: number | null; largeur: number | null; surface: number | null } | null
  porteePesee?: string
  recoltes?: { id: number }[]
  totalRecolte: number
  totalRecolteParUnite?: Partial<Record<UniteQuantite, number>>
}

/** Lot relu sur la fiche de la culture ; vendu ou sorti en partie, une pesée y tient en plusieurs. */
interface PeseeLue { id: number; quantite: number; unite?: string | null; recolteOrigineId?: number | null }

/** Poids actuel d'une pesée, parts vendues ou sorties comprises : 1,5 kg partis de 2 kg n'en corrigent pas le poids. */
function peseeEntiere(lots: readonly PeseeLue[], id: number): { quantite: number; unite?: string | null } | null {
  const lot = lots.find((l) => l.id === id)
  if (!lot) return null
  const parts = lots.filter((l) => cleLignee(l) === cleLignee(lot))
  return { quantite: Math.round(parts.reduce((s, l) => s + l.quantite, 0) * 1000) / 1000, unite: lot.unite }
}

/** Une seule page à la fois ; les suivantes restent accessibles au formulaire. */
const TAILLE_PAGE_CULTURES = 50
/** Saisies de la session affichées ; le total, lui, les compte toutes. */
const NB_SAISIES_AFFICHEES = 5

/** Vérifie si une culture est prête à récolter (dateRecolte dans ±14 jours). */
/**
 * Le jour de référence est toujours fourni : la date saisie dans le formulaire.
 * Avec « aujourd'hui » par défaut, le badge « Prête » contredisait le
 * classement du sélecteur pour une récolte saisie à une autre date (D307).
 */
function estPreteARecolter(culture: Culture, jourReference: string): boolean {
  return estPreteLeJour(culture.dateRecolte, jourReference)
}

/** Formate une date de recolte pour l'affichage dans le sélecteur */
function formaterDateRecolte(dateStr: string | null): string {
  const date = midiLocalDuJour(dateStr)
  return date ? format(date, "d MMM", { locale: fr }) : ""
}

function libelleCulture(culture: Culture): string {
  const espece = culture.espece.nom ?? culture.espece.id
  const variete = culture.variete
    ? ` - ${culture.variete.nom ?? culture.variete.id}`
    : ""
  const planche = culture.planche
    ? ` (${culture.planche.nom || culture.planche.id})`
    : ""
  const recolte = culture.dateRecolte
    ? ` · ${formaterDateRecolte(culture.dateRecolte)}`
    : ""
  return `#${culture.id} · ${espece}${variete}${planche}${recolte}`
}

export default function SaisieRecoltePage() {
  const { toast } = useToast()
  const [cultures, setCultures] = React.useState<Culture[]>([])
  const [etatCultures, setEtatCultures] = React.useState<"chargement" | "ok" | "erreur">("chargement")
  const [rechercheCultures, setRechercheCultures] = React.useState("")
  const [pageCultures, setPageCultures] = React.useState(1)
  const [totalPagesCultures, setTotalPagesCultures] = React.useState(0)
  const [essaiCultures, setEssaiCultures] = React.useState(0)
  // Garder l'objet sélectionné indépendamment des résultats paginés : son id,
  // son unité et ses données restent disponibles pour le POST de récolte.
  const [selectedCultureData, setSelectedCultureData] = React.useState<Culture | null>(null)
  const selectedCulture = selectedCultureData?.id.toString() ?? ""
  const [quantite, setQuantite] = React.useState<string>("")
  // Date par défaut = jour du navigateur, vide au prérendu du build et à
  // l'hydratation : une valeur initiale calculée au rendu y figeait le jour du
  // build dans le HTML (value="2026-10-23" servi le 25, 2026-10-25). Le jour
  // vaut tant que la personne n'a pas choisi de date (`null`) ; vider le champ
  // reste un choix (`""`), refusé à l'envoi comme avant.
  const jourNavigateur = useJourNavigateur()
  const [dateChoisie, setDate] = React.useState<string | null>(null)
  const date = dateChoisie ?? jourNavigateur ?? ""
  // Jour civil de référence des classements « prête à récolter » : la date du formulaire.
  const jourReference = date || jourLocalISO(new Date())
  // Dernier jour pour lequel la liste a été demandée.
  const jourLu = React.useRef(jourReference)
  const champDate = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => {
    // Une date tapée avant l'hydratation (champ alors vide côté React) reste
    // celle du champ : lue avant le re-rendu qui pose le jour.
    const tapee = champDate.current?.value
    if (tapee) setDate(tapee)
  }, [])
  const [datePeremption, setDatePeremption] = React.useState<string>("")
  const [notes, setNotes] = React.useState<string>("")
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  // Ce que le formulaire montre à l'instant, pour la remise à zéro qui suit un envoi lent.
  const saisieCourante = React.useRef({ culture: selectedCulture, quantite, datePeremption, notes })
  saisieCourante.current = { culture: selectedCulture, quantite, datePeremption, notes }
  // Un refus du serveur (récolte avant la plantation…) reste affiché sous le
  // formulaire : un toast de quelques secondes passait inaperçu (cmsp5927v).
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  const boutonEnvoi = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => {
    // L’alerte s’insère au-dessus du bouton. Sans ce recalage, sa partie
    // droite peut passer sous la pastille de l’assistant lors de la reprise.
    if (submitError) boutonEnvoi.current?.scrollIntoView?.({ block: "nearest", behavior: "instant" })
  }, [submitError])
  const [recentRecoltes, setRecentRecoltes] = React.useState<{id: number | null; especeId: string; especeNom?: string; cultureId: number; quantite: number; unite: UniteQuantite}[]>([])

  // Recherche et pagination côté serveur. La temporisation regroupe la frappe ;
  // une nouvelle demande annule la précédente, y compris au démontage.
  React.useEffect(() => {
    // Date changée : l'ordre « prêtes d'abord » aussi, la lecture repart de la
    // page 1, après un court délai (la frappe d'une année émet une date
    // complète à chaque chiffre).
    const dateChangee = jourReference !== jourLu.current
    jourLu.current = jourReference
    if (dateChangee && pageCultures !== 1) {
      setPageCultures(1)
      return
    }
    const controller = new AbortController()
    setEtatCultures("chargement")
    setCultures([])
    setTotalPagesCultures(0)
    const params = new URLSearchParams({
      enCours: "1",
      tri: "recolte",
      // Tri du serveur sur la date saisie, comme le classement à l'écran (D307).
      jour: jourReference,
      page: String(pageCultures),
      pageSize: String(TAILLE_PAGE_CULTURES),
      search: rechercheCultures.trim(),
    })
    const timer = setTimeout(() => {
      fetch(`/api/cultures?${params}`, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error("Chargement des cultures impossible")
        return r.json()
      })
      .then((data) => {
        // Certains transports finissent malgré l'annulation : une réponse
        // périmée ne doit remplacer ni les résultats ni l'état de chargement.
        if (controller.signal.aborted) return
        // Filtrer pour garder les cultures actives (non terminées)
        const actives = [...new Map<number, Culture>((data.data || []).map((c: Culture) => [c.id, c])).values()].filter(
          (c: Culture) => !c.terminee
        )
        // L'ordre (prêtes à récolter d'abord) vient du serveur, calculé sur
        // toutes les cultures en cours et non sur cette seule page.
        setCultures(actives)
        setTotalPagesCultures(data.totalPages || 0)
        setEtatCultures("ok")
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setCultures([])
        setEtatCultures("erreur")
      })
    }, rechercheCultures.trim() || dateChangee ? 300 : 0)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [pageCultures, rechercheCultures, essaiCultures, jourReference])

  /**
   * Unité de la culture sélectionnée — celle du rendement effectif de l'espèce
   * (surcharge de la ferme comprise, résolue par l'API des cultures).
   * La saisie s'exprime dans cette unité et la récolte enregistrée la porte.
   */
  const uniteCulture = uniteQuantiteRecolte(selectedCultureData?.espece.uniteRendement)
  const libelleUnite = libelleUniteQuantite(uniteCulture)

  // Estimation du rendement restant pour la culture sélectionnée
  const estimation = React.useMemo(() => {
    if (!selectedCultureData) return null

    // Le rendement du référentiel n'est pas toujours en kg/m² (kg/arbre pour
    // un fruitier, t/ha pour un engrais vert, tiges/m² pour une fleur coupée) :
    // on le ramène d'abord au m² DANS SON UNITÉ, et on n'estime rien quand il
    // ne s'y ramène pas. `rendementParM2` remplace ici `rendementKgParM2`, qui
    // rendait null pour une espèce comptée en tiges — l'écran n'affichait alors
    // aucune estimation à un maraîcher-fleuriste.
    const parM2 = rendementParM2(
      selectedCultureData.espece.rendement,
      selectedCultureData.espece.uniteRendement,
    )
    const planche = selectedCultureData.planche
    if (!parM2 || !planche) return null

    // QA cmswu7zfb — la surface de la culture, pas de la planche entière :
    // une culture de 5 m sur une planche de 10 m était estimée à 12 kg au
    // lieu de 6 (SSOT surfaceCultureM2 : la longueur cultivée prime).
    const surface = surfaceCultureM2({ longueur: selectedCultureData.longueur, planche })
    if (surface <= 0) return null

    const rendementTotal = parM2 * surface
    if (rendementTotal <= 0) return null

    // Soustraire les recoltes déjà effectuées (de la session en cours + de la
    // DB). Côté DB on prend la part de l'unité courante : `totalRecolteParUnite`
    // est ventilé, additionner les autres unités serait faux.
    // Les pesées de la session sont reportées dans ce total à l'enregistrement :
    // les compter aussi à part les doublait dès que la liste était rechargée (D122).
    const dejaRecolteDB =
      selectedCultureData.totalRecolteParUnite?.[uniteCulture] ??
      (uniteCulture === 'kg' ? selectedCultureData.totalRecolte || 0 : 0)
    // L'estimation s'arrondit au centième de kilo ; ce qui est pesé, et le reste qui s'en déduit, au gramme.
    // Les deux au centième, 3,125 kg pesés devenaient 3,13 kg et le reste 11,88 kg : 15,01 kg pour 15 prévus
    // (fiche du 2026-12-31).
    const arrondi = (valeur: number, decimales: number) => Math.round(valeur * 10 ** decimales) / 10 ** decimales
    const estime = arrondi(rendementTotal, uniteCulture === 'kg' ? 2 : 0)
    const pese = arrondi(dejaRecolteDB, uniteCulture === 'kg' ? 3 : 0)

    return {
      rendementTotal: estime,
      dejaRecolte: pese,
      restant: arrondi(Math.max(0, estime - pese), uniteCulture === 'kg' ? 3 : 0),
      surface: Math.round(surface * 100) / 100,
      rendementM2: Math.round(parM2 * 1000) / 1000,
    }
  }, [selectedCultureData, uniteCulture])

  // Pré-remplir la quantité quand on change de culture (si estimation disponible)
  const prevSelectedCulture = React.useRef(selectedCulture)
  React.useEffect(() => {
    if (selectedCulture !== prevSelectedCulture.current) {
      prevSelectedCulture.current = selectedCulture
      if (estimation && estimation.restant > 0) {
        setQuantite(estimation.restant.toString())
      } else {
        setQuantite("")
      }
    }
  }, [selectedCulture, estimation])

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isSubmitting) return
    setSubmitError(null)
    const envoyee = { ...saisieCourante.current }

    // QA cmv2r0qua — filet FormData (même règle que la récolte de fruits,
    // cmv2ejjvp) : la date visible dans le champ gagne sur l'état React, qu'un
    // remplissage sans onChange laissait à aujourd'hui (17/10 affiché, 10/10
    // enregistré). Lu avant tout await.
    const formulaireSoumis = e.currentTarget
    const champsSoumis = new FormData(formulaireSoumis)
    for (const [champName, label] of [
      ["date", "de récolte"],
      ["datePeremption", "de péremption"],
    ] as const) {
      const champ = formulaireSoumis.elements.namedItem(champName) as HTMLInputElement | null
      if (champ?.validity?.badInput) {
        toast({
          variant: "destructive",
          title: `Date ${label} incomplète`,
          description: "Saisissez jj/mm/aaaa ou utilisez le calendrier.",
        })
        return
      }
    }
    const dateSoumise = String(champsSoumis.get("date") || "").trim() || date
    const peremptionSoumise = String(champsSoumis.get("datePeremption") || "").trim() || datePeremption
    if (dateSoumise !== date) setDate(dateSoumise)
    if (peremptionSoumise !== datePeremption) setDatePeremption(peremptionSoumise)
    // La date lue dans le champ (remplie par le navigateur sans prévenir React) est celle qui part :
    // c'est elle que la remise à zéro d'après envoi compare, sinon elle passait à la cagette suivante.
    envoyee.datePeremption = peremptionSoumise
    // Un champ vidé partait en `new Date("")`, que le serveur lisait 01/01/1970.
    if (!dateSoumise) {
      setSubmitError("Indiquez la date de la récolte.")
      return
    }
    // Le serveur garde un jour de marge pour les fuseaux en avance : c'est
    // l'écran qui connaît le jour de l'utilisateur (D282).
    if (dateSoumise > jourLocalISO(new Date())) {
      setSubmitError(MESSAGE_RECOLTE_FUTURE)
      return
    }

    if (!selectedCulture || !quantite) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: "Veuillez sélectionner une culture et indiquer une quantité",
      })
      return
    }
    const quantiteLue = lireNombreSaisi(quantite)
    if (quantiteLue === null || !Number.isFinite(quantiteLue) || quantiteLue <= 0) {
      setSubmitError("Indiquez une quantité supérieure à zéro (ex. 2,5).")
      return
    }

    const cultureData = selectedCultureData
    if (!cultureData) return

    const especeNom = cultureData.espece.nom ?? cultureData.especeId
    const appliquer = (modifier: (c: Culture) => Culture) => {
      const changer = (c: Culture) => c.id === cultureData.id ? modifier(c) : c
      setSelectedCultureData((actuelle) => actuelle && changer(actuelle))
      setCultures((liste) => liste.map(changer))
    }

    const compterPesee = (lot: { id: number; unite?: string }) => {
      const unite = lireUniteQuantite(lot.unite) ?? uniteQuantiteRecolte(cultureData.espece.uniteRendement)
      // Après rechargement, la réponse perdue a souvent déjà été comptée
      // par GET /api/cultures. Vérifier l'identifiant sur chaque copie.
      appliquer((c) => c.recoltes?.some((r) => r.id === lot.id) ? c : {
        ...c,
        recoltes: [...(c.recoltes ?? []), { id: lot.id }],
        totalRecolteParUnite: ajouterQuantite({ kg: c.totalRecolte, ...c.totalRecolteParUnite }, unite, quantiteLue),
        totalRecolte: unite === "kg" ? (c.totalRecolte || 0) + quantiteLue : c.totalRecolte,
      })
      setRecentRecoltes((prev) => prev.some((r) => r.id === lot.id) ? prev : [
        { id: lot.id, especeId: cultureData.especeId, especeNom, cultureId: cultureData.id, quantite: quantiteLue, unite },
        ...prev,
      ])
      return unite
    }

    /**
     * Relit les pesées de la culture quand un envoi était déjà enregistré : le lot a pu être corrigé depuis au
     * bureau, et le cumul du téléphone additionnait encore l'ancien poids (fiche du 2027-01-02). Sans réponse,
     * l'affichage reste tel quel.
     */
    const relirePesees = async (): Promise<PeseeLue[]> => {
      const lue = await fetch(`/api/cultures/${cultureData.id}`, { cache: "no-store" })
        .then((r) => r.ok ? r.json() : null).catch(() => null)
      if (lue?.id !== cultureData.id || !Array.isArray(lue.recoltes)) return []
      const pesees: PeseeLue[] = lue.recoltes
      appliquer((c) => ({ ...c, recoltes: pesees, totalRecolte: lue.totalRecolte, totalRecolteParUnite: lue.totalRecolteParUnite }))
      setRecentRecoltes((liste) => liste.flatMap((r) => {
        if (r.cultureId !== cultureData.id || r.id === null) return [r]
        const lot = peseeEntiere(pesees, r.id)
        return lot ? [{ ...r, quantite: lot.quantite, unite: lireUniteQuantite(lot.unite) ?? r.unite }] : []
      }))
      return pesees
    }

    // Vrai quand le serveur reconnaît un envoi précédent, y compris avant d'ajouter une seconde pesée.
    let dejaFaite = false
    setIsSubmitting(true)
    try {
      const options: OptionsCreation = {
        method: "POST",
        porteePesee: cultureData.porteePesee,
        avantSecondePesee: (premiere) => {
          dejaFaite = true
          compterPesee(premiere)
        },
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          especeId: cultureData.especeId,
          cultureId: cultureData.id,
          quantite: quantiteLue,
          uniteAttendue: uniteQuantiteRecolte(cultureData.espece.uniteRendement),
          date: new Date(dateSoumise),
          datePeremption: peremptionSoumise ? new Date(peremptionSoumise) : null,
          notes: notes || null,
        }),
      }
      const response = await fetch("/api/recoltes", options)
      if (!response.ok) {
        const error = await response.json().catch(() => null)
        if (error?.code === DEJA_ENREGISTRE || error?.code === CODE_ENVOI_ANNULE) {
          // La saisie a changé entre les deux essais, ou la première a été retirée au bureau. Montrer le
          // cumul du moment sans jamais y ajouter la quantité refusée.
          await relirePesees()
        }
        // Unité de la ferme changée depuis l'affichage : la quantité tapée reste, l'unité montrée devient la bonne,
        // pour toutes les cultures de l'espèce. Le rendement affiché comptait dans l'ancienne : 20 tiges/m² ne
        // font pas 20 bottes/m², l'estimation se tait jusqu'au prochain chargement.
        const nouvelle = lireUniteQuantite(error?.unite)
        if (nouvelle) {
          const changer = (c: Culture): Culture => c.especeId === cultureData.especeId
            ? { ...c, espece: { ...c.espece, uniteRendement: RENDEMENT_COMPTE_EN[nouvelle], rendement: null } } : c
          setSelectedCultureData((actuelle) => actuelle && changer(actuelle))
          setCultures((liste) => liste.map(changer))
          // Proposée par l'estimation, pas tapée : 200 tiges restantes ne deviennent pas 200 bottes.
          // Un autre poids tapé pendant l'envoi reste.
          const maintenant = saisieCourante.current
          if (estimation && quantite === estimation.restant.toString() && maintenant.culture === envoyee.culture && maintenant.quantite === envoyee.quantite) setQuantite("")
        }
        throw new Error(error?.error || "Erreur lors de l'enregistrement")
      }

      const creee = await response.json()
      const uniteEnregistree = compterPesee(creee)
      if (response.headers.has(ENTETE_DEJA_CREE)) dejaFaite = true
      const actuelle = dejaFaite ? peseeEntiere(await relirePesees(), creee.id) : null
      const corrigee = actuelle && Math.abs(actuelle.quantite - quantiteLue) >= 0.0005 ? actuelle : null
      const poids = corrigee?.quantite ?? quantiteLue

      toast({
        title: corrigee ? "Récolte déjà enregistrée, corrigée depuis" : "Récolte enregistrée",
        description: `${formatNombre(poids, 3)} ${libelleUniteQuantite(lireUniteQuantite(corrigee?.unite) ?? uniteEnregistree, poids)} de ${especeNom}`,
      })

      // Délai avant récolte d'un traitement encore en cours : la récolte est
      // enregistrée, l'avertissement reste affiché jusqu'à sa fermeture.
      signalerAvertissementsRecolte(creee, toast)

      // Réinitialiser le formulaire (garder la culture sélectionnée), mais seulement la saisie qui est
      // partie : sur une connexion lente, la cagette suivante (autre planche, 3,75 kg, sa note) était
      // déjà tapée quand la réponse revenait, et elle était vidée avec la première (fiche du 2026-12-31).
      const maintenant = saisieCourante.current
      if (maintenant.culture === envoyee.culture) {
        if (maintenant.quantite === envoyee.quantite) setQuantite("")
        if (maintenant.datePeremption === envoyee.datePeremption) setDatePeremption("")
        if (maintenant.notes === envoyee.notes) setNotes("")
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erreur inconnue"
      // Garder le conseil près du bouton, avec la saisie intacte. La réponse
      // a pu se perdre après l'écriture et un autre appareil n'a pas la clé.
      setSubmitError(error instanceof TypeError || (error instanceof DOMException && error.name === "TimeoutError")
        ? `${message} Gardez cette page ouverte et les mêmes valeurs. Si vous changez d’appareil, vérifiez d’abord les récoltes.`
        : message)
    } finally {
      setIsSubmitting(false)
    }
  }

  // Raccourcis pour les quantités courantes
  // Des kilos se pèsent au demi, des tiges ou des bottes se comptent : proposer
  // « 0,5 tige » n'aurait pas de sens.
  const quickQuantities = uniteCulture === 'kg' ? [0.5, 1, 2, 5, 10] : [5, 10, 25, 50, 100]

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      {/* Header */}
      <AppHeader current="maraichage" showLune />
      <PageToolbar>
        <div className="flex items-center gap-4">
          <Link href="/maraichage/recoltes">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Retour
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <BarChart3 className="h-6 w-6 text-blue-600" />
            <h1 className="text-xl font-bold">Saisie récolte</h1>
          </div>
        </div>
      </PageToolbar>

      {/* Form */}
      {/* QA cmsbu4f00 — pb-24 : les pastilles flottantes (Assistant IA,
          Feedback) recouvraient le bouton « Enregistrer la récolte » en bas
          de page sur mobile. Même pattern que /taches (pb-20). */}
      <main className="container mx-auto px-4 py-6 pb-24 max-w-lg">
        <form onSubmit={handleSubmit} onChange={() => setSubmitError(null)} className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Nouvelle récolte</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Date */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-sm font-medium" htmlFor="saisie-recolte-date">Date récolte</label>
                  {/* QA cmv2r0qua — name + resynchronisation au blur : la date
                      affichée est celle enregistrée (filet relu à l'envoi). */}
                  <Input
                    ref={champDate}
                    id="saisie-recolte-date"
                    type="date"
                    required
                    name="date"
                    value={date}
                    max={jourNavigateur ?? undefined}
                    onChange={(e) => setDate(e.target.value)}
                    onBlur={(e) => {
                      const valeur = e.currentTarget.value
                      if (valeur && valeur !== date) setDate(valeur)
                    }}
                    className="mt-1"
                  />
                </div>
                <div>
                  <label className="text-sm font-medium" htmlFor="saisie-recolte-peremption">Péremption</label>
                  <Input
                    id="saisie-recolte-peremption"
                    type="date"
                    name="datePeremption"
                    min={date || undefined}
                    value={datePeremption}
                    onChange={(e) => setDatePeremption(e.target.value)}
                    onBlur={(e) => {
                      const valeur = e.currentTarget.value
                      if (valeur && valeur !== datePeremption) setDatePeremption(valeur)
                    }}
                    className="mt-1"
                    placeholder="Optionnel"
                  />
                </div>
              </div>

              {/* Culture */}
              <div>
                <label className="text-sm font-medium" htmlFor="saisie-recolte-culture">Culture *</label>
                <div className="mt-2">
                  <label className="text-sm" htmlFor="saisie-recolte-recherche">Rechercher une culture</label>
                  <Input
                    id="saisie-recolte-recherche"
                    type="search"
                    value={rechercheCultures}
                    onChange={(event) => {
                      // Chercher n'est pas corriger la saisie : le refus reste lisible.
                      event.stopPropagation()
                      setRechercheCultures(event.target.value)
                      setPageCultures(1)
                    }}
                    onKeyDown={(event) => {
                      // Entrée dans la recherche ne doit pas créer de récolte.
                      if (event.key === "Enter") event.preventDefault()
                    }}
                    placeholder="Espèce, variété ou planche"
                    className="mt-1"
                  />
                </div>
                {(() => {
                  // Un select natif garde une sélection fiable, y compris
                  // avec une longue liste et les navigateurs mobiles. Le
                  // regroupement se base sur la date saisie dans le formulaire
                  // plutôt que sur la date du jour.
                  const pretes = cultures.filter((c) => estPreteARecolter(c, jourReference))
                  const autres = cultures.filter((c) => !estPreteARecolter(c, jourReference))
                  return (
                    <select
                      id="saisie-recolte-culture"
                      value={selectedCulture}
                      onChange={(event) => {
                        const id = event.target.value
                        setSelectedCultureData(cultures.find((c) => c.id.toString() === id) ??
                          (id === selectedCulture ? selectedCultureData : null))
                      }}
                      aria-busy={etatCultures === "chargement"}
                      className="mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-ring"
                    >
                      <option value="">Sélectionner une culture</option>
                      {selectedCultureData && !cultures.some((c) => c.id === selectedCultureData.id) && (
                        <optgroup label="Sélection conservée">
                          <option value={selectedCulture}>{libelleCulture(selectedCultureData)}</option>
                        </optgroup>
                      )}
                      {pretes.length > 0 && (
                        <optgroup label={`Prêtes à récolter (${pretes.length})`}>
                          {pretes.map((culture) => (
                            <option key={culture.id} value={culture.id.toString()}>
                              {libelleCulture(culture)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {autres.length > 0 && (
                        <optgroup label="Autres cultures">
                          {autres.map((culture) => (
                            <option key={culture.id} value={culture.id.toString()}>
                              {libelleCulture(culture)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  )
                })()}
                <div aria-live="polite">
                  {etatCultures === "chargement" && (
                    <p role="status" className="mt-1 text-sm text-muted-foreground">Chargement des cultures…</p>
                  )}
                  {etatCultures === "erreur" && (
                    <div className="mt-1 space-y-2">
                      <p role="alert" className="text-sm text-red-700">
                        Les cultures n&apos;ont pas pu être chargées.
                      </p>
                      <Button type="button" variant="outline" size="sm" onClick={() => setEssaiCultures((essai) => essai + 1)}>
                        Réessayer
                      </Button>
                    </div>
                  )}
                  {etatCultures === "ok" && cultures.length === 0 && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      {rechercheCultures.trim()
                        ? "Aucune culture en cours ne correspond à cette recherche. Modifiez ou effacez la recherche."
                        : "Aucune culture en cours. Créez une culture avant de saisir sa récolte."}
                    </p>
                  )}
                  {etatCultures === "ok" && totalPagesCultures > 1 && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <Button type="button" variant="outline" size="sm" aria-label="Page précédente"
                        disabled={pageCultures <= 1} onClick={() => setPageCultures((page) => page - 1)}>
                        Précédente
                      </Button>
                      <p className="text-xs text-muted-foreground">Page {pageCultures} sur {totalPagesCultures}</p>
                      <Button type="button" variant="outline" size="sm" aria-label="Page suivante"
                        disabled={pageCultures >= totalPagesCultures} onClick={() => setPageCultures((page) => page + 1)}>
                        Suivante
                      </Button>
                    </div>
                  )}
                </div>
                {selectedCultureData && (
                  <div className="mt-1 space-y-1">
                    <div className="text-sm text-muted-foreground">
                      Culture #{selectedCultureData.id}
                      {selectedCultureData.dateRecolte && (
                        <>
                          {" — Récolte prévue : "}
                          {format(midiLocalDuJour(selectedCultureData.dateRecolte) ?? new Date(selectedCultureData.dateRecolte), "d MMMM yyyy", { locale: fr })}
                          {estPreteARecolter(selectedCultureData, jourReference) && (
                            <Badge variant="outline" className="ml-2 text-green-700 border-green-300 bg-green-50">
                              Prête
                            </Badge>
                          )}
                        </>
                      )}
                    </div>
                    {estimation && (
                      <div className="text-xs bg-blue-50 border border-blue-200 rounded-md px-3 py-2 space-y-0.5">
                        <p className="font-medium text-blue-700">
                          Estimation : {formatNombre(estimation.rendementTotal, 3)} {libelleUnite}
                          <span className="font-normal text-blue-600">
                            {" "}({formatNombre(estimation.rendementM2, 3)}{" "}
                            {libelleUniteRendement(selectedCultureData?.espece.uniteRendement)} x{" "}
                            {formatNombre(estimation.surface, 3)} m²)
                          </span>
                        </p>
                        {estimation.dejaRecolte > 0 && (
                          <p className="text-blue-600">
                            Déjà récolté : {formatNombre(estimation.dejaRecolte, 3)} {libelleUnite}
                          </p>
                        )}
                        <p className="text-blue-700 font-medium">
                          Restant estimé : {formatNombre(estimation.restant, 3)} {libelleUnite}
                        </p>
                      </div>
                    )}
                    {selectedCultureData && !estimation && selectedCultureData.planche && (
                      <p className="text-xs text-muted-foreground italic">
                        Pas d’estimation : le rendement de cette espèce ou la surface de la planche n’est pas renseigné, ou l’unité vient de changer.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Quantité, dans l'unité de comptage de l'espèce sur la ferme.
                  Ticket QA du 2026-10-19 : l'unité n'était ni dite ni
                  atteignable d'ici. Elle se décide pour l'espèce entière
                  (récoltes, stock, projections), donc sur sa fiche, pas dans
                  ce formulaire : on la montre et on y renvoie. */}
              <div>
                <label className="text-sm font-medium" htmlFor="saisie-recolte-quantite">
                  Quantité ({libelleUnite}) *
                </label>
                {/* Champ décimal commun : « 2,50 » se lit 2,5 quel que soit le
                    navigateur (un champ `number` en faisait 250, D72). */}
                <ChampDecimal
                  id="saisie-recolte-quantite"
                  value={quantite}
                  onValeur={setQuantite}
                  placeholder="0,00"
                  className="mt-1 text-2xl h-14 text-center"
                />
                {selectedCultureData && (
                  <p className="mt-1 text-xs text-muted-foreground" data-testid="saisie-recolte-unite">
                    Unité de comptage de l&apos;espèce {selectedCultureData.espece.nom ?? selectedCultureData.espece.id} sur
                    votre ferme : {libelleUnite}.{" "}
                    <Link
                      href={lienChezMoiEspece(selectedCultureData.espece.id)}
                      className="text-primary underline underline-offset-2"
                    >
                      Changer l&apos;unité sur la fiche de l&apos;espèce
                    </Link>
                  </p>
                )}
                {/* Raccourcis */}
                <div className="flex flex-wrap gap-2 mt-2">
                  {quickQuantities.map((q) => (
                    <Button
                      key={q}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setQuantite(q.toString())}
                    >
                      {formatNombre(q, 1)} {libelleUnite}
                    </Button>
                  ))}
                </div>
              </div>

              {/* Notes */}
              <div>
                <Label className="text-sm font-medium">Notes (optionnel)</Label>
                <Input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Qualité, remarques..."
                  className="mt-1"
                />
              </div>
            </CardContent>
          </Card>

          {submitError && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">{submitError}</p>
          )}

          <Button
            ref={boutonEnvoi}
            type="submit"
            className="w-full h-14 text-lg scroll-mb-[calc(var(--navigation-basse-h,0px)+5rem)]"
            disabled={isSubmitting || !quantite}
          >
            <Save className="h-5 w-5 mr-2" />
            {isSubmitting ? "Enregistrement..." : "Enregistrer la récolte"}
          </Button>
        </form>

        {/* Récoltes récentes de cette session */}
        {recentRecoltes.length > 0 && (
          <Card className="mt-6">
            <CardHeader>
              <CardTitle className="text-sm">Récoltes de cette session</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2">
                {recentRecoltes.slice(0, NB_SAISIES_AFFICHEES).map((r, i) => (
                  <li key={r.id ?? i} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span>{r.especeNom ?? r.especeId}</span>
                    <span className="font-medium text-green-600">
                      {formatNombre(r.quantite, 3)} {libelleUniteQuantite(r.unite, r.quantite)}
                    </span>
                    {r.id !== null && <BoutonPartagerRecolte recolteId={r.id} />}
                  </li>
                ))}
              </ul>
              {recentRecoltes.length > NB_SAISIES_AFFICHEES && (
                <p className="mt-2 text-xs text-muted-foreground">
                  {recentRecoltes.length - NB_SAISIES_AFFICHEES} saisie{recentRecoltes.length - NB_SAISIES_AFFICHEES > 1 ? "s" : ""} plus ancienne{recentRecoltes.length - NB_SAISIES_AFFICHEES > 1 ? "s" : ""} comptée{recentRecoltes.length - NB_SAISIES_AFFICHEES > 1 ? "s" : ""} dans le total.
                </p>
              )}
              <div className="border-t mt-3 pt-3 flex justify-between font-medium">
                <span>Total session ({recentRecoltes.length} saisie{recentRecoltes.length > 1 ? "s" : ""})</span>
                {/* Une session peut mêler des kilos et des tiges : on ventile
                    plutôt que d'additionner. */}
                <span className="text-green-600">
                  {formatQuantitesPesees(
                    recentRecoltes.reduce<QuantiteParUnite>(
                      (acc, r) => ajouterQuantite(acc, r.unite, r.quantite),
                      {},
                    ),
                  )}
                </span>
              </div>
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  )
}
