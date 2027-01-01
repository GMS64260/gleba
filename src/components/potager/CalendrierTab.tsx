"use client"

/**
 * Onglet Calendrier & Tâches - Vue par défaut du potager
 * Combine le calendrier des cultures et la liste des tâches de la semaine
 */

import { useDernierChargeur } from "@/hooks/use-chargement"
import { CODE_FICHE_MODIFIEE } from "@/hooks/use-version-fiche"
import { REPONSE_PERDUE, useVersionsLues } from "@/hooks/use-versions-lues"
import { TITRE_AVERTISSEMENT_CULTURE, avertissementsReponse } from "@/lib/cultures/avertissements-reponse"
import { signalerAvertissementsRecolte } from "@/lib/recolte/dar-ecran"
import { noterRecolte } from "@/lib/accueil/client"
import { formatNombre } from "@/lib/format-utils"
import { jourLocalISO } from "@/lib/jour-civil"
import * as React from "react"
import Link from "next/link"
import {
  Sprout,
  Leaf,
  Package,
  Droplets,
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
} from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { Info } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import type { ArrosageDuJour } from "@/lib/irrigation/a-arroser"
import { annulerArrosage, noterArrosage, surPlanche } from "@/lib/irrigation/noter-arrosage"
import { detailArrosageNote } from "@/lib/irrigation/quantite-versee"
import { notifierEnregistrement } from "@/lib/notifications-ecran"
import { LigneArrosage, LigneTache } from "@/components/potager/LigneTache"
import { SaisieArrosage } from "@/components/potager/SaisieArrosage"
import { PastilleEtat } from "@/components/accueil/PastilleEtat"
import { BulkActions } from "@/components/calendrier/BulkActions"
import { CalendarView } from "@/components/dashboard/CalendarView"
import { ItpCalendarView } from "@/components/dashboard/ItpCalendarView"
import { ErreurChargementPlanification } from "@/components/maraichage/SelecteurAnneePlanification"
import { IrrigationAdvisor } from "@/components/meteo"
import { format, startOfWeek, endOfWeek, addWeeks } from "date-fns"
import { fr } from "date-fns/locale"
import { kpiCardClass, kpiSubtleClass } from "@/lib/kpi-theme"
import { formatQuantiteParUnite, saisieQuantite, type QuantiteParUnite } from "@/lib/recolte/quantites"
import { libelleUniteQuantite, type UniteQuantite } from "@/lib/recolte/projection"
import { ChampNombre } from "@/components/ui/champ-decimal"

interface DashboardStats {
  culturesActives: number
  culturesTotal: number
  planches: number
  // surfaceTotale = surface cultivée (compatibilité ancien champ)
  surfaceTotale: number
  surfaceCultivee?: number
  surfacePlanifiee?: number
  recoltesAnnee: number
  // YTD vs YTD année dernière à date égale (cf. src/lib/kpi).
  recoltesAnneePrecedente: number
  recoltesAnneePrecedenteTotal?: number
  comparisonMode?: string
  // Bug #3 — projection unifiée avec PlanificationTab.
  recoltesRealiseesKg?: number
  recoltesProjectionKg?: number
  recoltesTotalAttenduKg?: number
  // Ventilations par unité (2026-08-20) : les champs en kilos n'en sont que la
  // part pondérale, nulle pour une production comptée en tiges ou en bottes.
  recoltesAnneeParUnite?: QuantiteParUnite
  recoltesAnneePrecedenteParUnite?: QuantiteParUnite
  recoltesRealiseesParUnite?: QuantiteParUnite
  recoltesProjectionParUnite?: QuantiteParUnite
  recoltesTotalAttenduParUnite?: QuantiteParUnite
  culturesSansRendement?: number
}

interface TacheItem {
  id: number
  type: "semis" | "plantation" | "recolte"
  /** Unité de saisie d'une récolte (kg par défaut) — cf. taches-potager. */
  unite?: UniteQuantite
  especeId: string
  especeNom?: string | null
  varieteId: string | null
  varieteNom?: string | null
  plancheId: string | null
  date: string
  fait: boolean
  couleur: string | null
  retardJours: number
  /** Version de la culture lue avec la ligne. */
  version?: number | null
}

interface TachesData {
  semis: TacheItem[]
  plantations: TacheItem[]
  recoltes: TacheItem[]
  irrigation: ArrosageDuJour[]
  stats: {
    semisPrevus: number
    semisFaits: number
    plantationsPrevues: number
    plantationsFaites: number
    recoltesPrevues: number
    recoltesFaites: number
    aIrriguer: number
    enRetard: number
  }
}

interface CalendrierTabProps {
  year: number
}

export function CalendrierTab({ year }: CalendrierTabProps) {
  const { toast } = useToast()
  const [calendarMode, setCalendarMode] = React.useState<"cultures" | "itps">("cultures")
  const [stats, setStats] = React.useState<DashboardStats | null>(null)
  const [taches, setTaches] = React.useState<TachesData | null>(null)
  const [loadingStats, setLoadingStats] = React.useState(true)
  const [loadingTaches, setLoadingTaches] = React.useState(true)
  const [weekOffset, setWeekOffset] = React.useState(0)
  const [pendingHarvest, setPendingHarvest] = React.useState<{
    cultureId: number
    especeId: string
    // Unité de saisie, portée par la tâche : la boîte de dialogue l'affiche et
    // le toast la reprend (kg, tiges, pièces, bottes).
    unite?: UniteQuantite
  } | null>(null)
  const [harvestQuantity, setHarvestQuantity] = React.useState("")
  const [harvestLoading, setHarvestLoading] = React.useState(false)
  // Planche dont on note l'arrosage, avec la quantité versée (ticket QA cmv3japsf).
  const [arrosageANoter, setArrosageANoter] = React.useState<ArrosageDuJour | null>(null)
  const [arrosageEnCours, setArrosageEnCours] = React.useState(false)
  const { weekStart, weekEnd } = React.useMemo(() => {
    // Une saison passée/future conserve le mois et le jour courants, mais
    // dans l'année choisie. Sinon `year=2027` interrogeait encore une semaine
    // datée de 2026 et mélangeait la notion de saison avec le calendrier réel.
    const now = new Date()
    const base = new Date(year, now.getMonth(), now.getDate())
    const current = addWeeks(base, weekOffset)
    return {
      weekStart: startOfWeek(current, { weekStartsOn: 1 }),
      weekEnd: endOfWeek(current, { weekStartsOn: 1 }),
    }
  }, [weekOffset, year])

  // Charger stats dashboard. En échec, les chiffres s'effacent : ni « 0 culture »,
  // ni ceux de l'année quittée sous le nom de la nouvelle.
  const chargerStats = React.useCallback(async (estActuelle: () => boolean) => {
    setLoadingStats(true)
    let lues: DashboardStats | null = null
    try {
      const res = await fetch(`/api/dashboard?year=${year}`)
      if (res.ok) lues = (await res.json()).stats ?? null
    } catch {
      // Réseau coupé : même message que pour un refus du serveur.
    }
    if (!estActuelle()) return
    setStats(lues)
    setLoadingStats(false)
  }, [year])
  const fetchStats = useDernierChargeur(chargerStats)

  React.useEffect(() => {
    void fetchStats()
  }, [fetchStats, chargerStats])

  // Charger tâches
  // QA Camille 2026-05-15 — Bug #2 : on inclut `year` pour que l'API
  // filtre les cultures concernées sur l'année sélectionnée
  // (sinon les tâches restent figées sur l'année courante).
  // La dernière demande gagne, et un rechargement après une action relit avec
  // les filtres affichés (jamais ceux de la fermeture qui l'a lancé).
  // Versions des cultures affichées et file des gestes par culture (étape cochée).
  const versionsCultures = useVersionsLues()
  const chargerTaches = React.useCallback(async (estActuelle: () => boolean) => {
    setLoadingTaches(true)
    try {
      const res = await fetch(
        `/api/taches?year=${year}&start=${jourLocalISO(weekStart)}&end=${jourLocalISO(weekEnd)}`
      )
      if (res.ok) {
        const result = await res.json()
        if (!estActuelle()) return
        setTaches(result)
        versionsCultures.retenir([...(result?.semis ?? []), ...(result?.plantations ?? []), ...(result?.recoltes ?? [])])
      } else if (estActuelle()) {
        // Lecture refusée : les tâches d'une autre semaine ne restent pas actionnables.
        setTaches(null)
      }
    } catch {
      if (estActuelle()) setTaches(null)
    } finally {
      if (estActuelle()) setLoadingTaches(false)
    }
  }, [year, weekStart, weekEnd, versionsCultures])
  const fetchTaches = useDernierChargeur(chargerTaches)

  React.useEffect(() => {
    void fetchTaches()
  }, [fetchTaches, chargerTaches])

  const [versionCalendrier, setVersionCalendrier] = React.useState(0)
  // Arrosage noté ou annulé, depuis les tâches ou les conseils : le mois affiché le montre aussi.
  React.useEffect(() => {
    const handleIrrigationUpdated = () => {
      setVersionCalendrier((v) => v + 1)
      void fetchTaches()
    }
    window.addEventListener("gleba:irrigation-updated", handleIrrigationUpdated)
    return () => window.removeEventListener("gleba:irrigation-updated", handleIrrigationUpdated)
  }, [fetchTaches])

  // Semaine, chiffres et mois affichés ensemble montrent les mêmes cultures :
  // une saisie dans l'un se relit dans les autres (même cause que FB-21SQQS).
  const relireAutour = () => {
    setVersionCalendrier((v) => v + 1)
    void fetchStats()
  }

  // Toggle tâche
  const toggleTache = async (
    cultureId: number,
    type: "semis" | "plantation" | "recolte",
    currentValue: boolean,
    especeId: string,
    quantity?: number,
    unite?: UniteQuantite
  ) => {
    if (type === "recolte" && !currentValue) {
      if (quantity === undefined) {
        setHarvestQuantity("")
        setPendingHarvest({ cultureId, especeId, unite })
        return
      }
      const quantite = quantity
      if (isNaN(quantite) || quantite <= 0) {
        toast({ variant: "destructive", title: "Quantité invalide" })
        return
      }
      setHarvestLoading(true)
      const resultat = await noterRecolte({ cultureId, especeId, unite }, quantite)
      setHarvestLoading(false)
      if (!resultat.ok) {
        // Pesée peut-être enregistrée : la version de la culture n'est plus sûre.
        if (resultat.incertain) { versionsCultures.oublier(cultureId); fetchTaches(); relireAutour() }
        // Unité de la ferme changée depuis l'affichage : la quantité tapée reste, l'unité montrée devient la bonne.
        const nouvelle = resultat.unite
        if (nouvelle) setPendingHarvest((p) => p && { ...p, unite: nouvelle })
        toast({ variant: "destructive", title: resultat.titre ?? "Récolte non enregistrée", description: resultat.error, ...(resultat.incertain ? { duration: 30_000 } : {}) })
        return
      }
      versionsCultures.oublier(cultureId)
      // La récolte existe : fenêtre laissée ouverte, elle était saisie deux fois.
      setPendingHarvest(null)
      toast({
        title: "Récolte enregistrée",
        description: resultat.avertissement ?? `${formatNombre(quantite, 3)} ${libelleUniteQuantite(unite ?? "kg", quantite)}`,
      })
      // Un seul message tient à l'écran : le délai avant récolte passe en dernier.
      signalerAvertissementsRecolte(resultat.reponse, toast)
      fetchTaches()
      relireAutour()
      return
    }

    // Un geste à la fois par culture, avec la version de la ligne affichée : la culture remplacée sur un autre
    // poste depuis l'affichage n'est pas validée sous son ancien nom (fiche du 2026-12-31).
    const affichee = taches?.[({ semis: "semis", plantation: "plantations", recolte: "recoltes" } as const)[type]].find((t) => t.id === cultureId)?.version
    await versionsCultures.enFile(cultureId, async () => {
    try {
      const lue = versionsCultures.joindre(cultureId, affichee)
      const fieldMap = { semis: "semisFait", plantation: "plantationFaite", recolte: "recolteFaite" }
      const res = await fetch(`/api/cultures/${cultureId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [fieldMap[type]]: !currentValue, ...lue }),
      })
      if (!res.ok) {
        const p = await res.json().catch(() => null)
        toast(p?.code === CODE_FICHE_MODIFIEE
          ? { variant: "destructive", title: "Culture modifiée ailleurs", description: "Elle a été corrigée ou remplacée sur un autre poste depuis l'affichage. Rien n'est changé : la liste se relit, vérifiez la ligne avant de la cocher.", duration: 15000 }
          : { variant: "destructive", title: "Erreur", description: p?.error || "Impossible de mettre à jour la tâche" })
        fetchTaches()
        return
      }
      const reponse = await res.json().catch(() => null)
      versionsCultures.adopter(cultureId, reponse?.version, lue.versionLue)
      const avertissements = avertissementsReponse(reponse)
      setTaches((prev) => {
        if (!prev) return prev
        const key = type === "semis" ? "semis" : type === "plantation" ? "plantations" : "recoltes"
        return {
          ...prev,
          [key]: prev[key].map((t) => (t.id === cultureId ? { ...t, fait: !currentValue } : t)),
        }
      })
      relireAutour()
      if (avertissements.length > 0) {
        toast({ title: TITRE_AVERTISSEMENT_CULTURE, description: avertissements.join(" · "), duration: 15000 })
      } else {
        toast({ title: currentValue ? "Annulé" : "Fait !" })
      }
    } catch {
      // Étape peut-être enregistrée : la semaine se relit, sinon le second essai passait pour celui d'un autre poste.
      toast({ variant: "destructive", title: "Réponse perdue", description: REPONSE_PERDUE, duration: 15000 })
      versionsCultures.oublier(cultureId)
      fetchTaches()
      relireAutour()
    }
    })
  }

  // PROMPT 20a — Bulk "Tout fait" pour semis ou plantation (récolte exclu : qty manuelle)
  const bulkDoneTaches = async (type: "semis" | "plantation" | "recolte") => {
    if (!taches || type === "recolte") return
    const key = type === "semis" ? "semis" : "plantations"
    const ids = taches[key].filter((t) => !t.fait).map((t) => t.id)
    if (ids.length === 0) return
    // Optimistic update
    setTaches((prev) => {
      if (!prev) return prev
      return { ...prev, [key]: prev[key].map((t) => (ids.includes(t.id) ? { ...t, fait: true } : t)) }
    })
    try {
      const res = await fetch("/api/cultures/bulk-fait", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // La version de chaque ligne affichée : la culture remplacée ailleurs n'est pas cochée sous son ancien nom.
        body: JSON.stringify({ ids, type, versions: Object.fromEntries(ids.flatMap((id) => { const v = versionsCultures.joindre(id, taches[key].find((t) => t.id === id)?.version).versionLue; return v === undefined ? [] : [[String(id), v]] })) }),
      })
      if (!res.ok) throw new Error("Échec")
      // Chaque culture cochée a changé de version : l'étape suivante ne dit rien d'elle tant que la liste
      // n'est pas relue, sinon l'écran se refusait son propre geste (contre-relecture du 2027-01-01).
      ids.forEach((id) => versionsCultures.oublier(id))
      fetchTaches()
      relireAutour()
      // Une culture refusée par le serveur reste « à faire » : on recharge pour
      // défaire l'affichage optimiste. Un débordement de planche, lui, est
      // enregistré et seulement signalé (`avertissements`).
      const payload = (await res.json().catch(() => null)) as
        | { updated?: number; refusees?: Array<{ id: number; error: string }> }
        | null
      const avertissements = [...new Set(avertissementsReponse(payload))]
      const refusees = payload?.refusees ?? []
      const faites = payload?.updated ?? ids.length
      // Un seul toast est visible à la fois : l'avertissement porte le décompte.
      const marquees = `${faites} tâche${faites > 1 ? "s" : ""} marquée${faites > 1 ? "s" : ""} comme faite${faites > 1 ? "s" : ""}`
      if (avertissements.length > 0) {
        toast({ title: `${marquees}, planche à vérifier`, description: avertissements.join(" · "), duration: 15000 })
      } else if (faites > 0) {
        toast({ title: marquees })
      }
      if (refusees.length > 0) {
        const noms = refusees
          .map((r) => {
            const t = taches[key].find((x) => x.id === r.id)
            return [t?.especeNom ?? `Culture #${r.id}`, t?.varieteNom].filter(Boolean).join(" ")
          })
          .join(", ")
        toast({
          variant: "destructive",
          title: `${refusees.length} tâche${refusees.length > 1 ? "s" : ""} non marquée${refusees.length > 1 ? "s" : ""}`,
          description: `${noms} — ${refusees[0].error}`,
        })
        fetchTaches()
      }
    } catch {
      toast({ variant: "destructive", title: "Erreur, recharge en cours" })
      fetchTaches()
    }
  }

  // Noter l'arrosage d'une planche (besoin du jour, bilan hydrique). Avec la
  // quantité versée, le bilan retranche ces litres et la planche peut rester
  // à arroser (rechargement par « gleba:irrigation-updated ») ; sans, il
  // compte comme complet.
  const noterArrosagePlanche = async (arrosage: ArrosageDuJour, litres: number | null, notes: string | null) => {
    setArrosageEnCours(true)
    const resultat = await noterArrosage(arrosage.cultureIds, notes, litres, "calendrier", arrosage.porteeArrosage, surPlanche(arrosage.cultureIds, arrosage.plancheRefId))
    setArrosageEnCours(false)
    if (!resultat.ok) {
      // Culture retirée ou déplacée : la ligne ouverte n'existe plus, les tâches se relisent.
      if (resultat.perimee) setArrosageANoter(null)
      toast({ variant: "destructive", title: "Erreur", description: resultat.erreur })
      return
    }
    setArrosageANoter(null)
    if (!litres) {
      setTaches((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          irrigation: prev.irrigation.filter((a) => a.cle !== arrosage.cle),
          stats: { ...prev.stats, aIrriguer: Math.max(0, prev.stats.aIrriguer - 1) },
        }
      })
    }
    // Un tap de trop s'annule : inverse exact (revue du 2026-10-10).
    notifierEnregistrement({
      titre: "Arrosage noté",
      detail: detailArrosageNote(resultat.plancheNom ?? arrosage.plancheNom ?? arrosage.especes, litres),
      annuler: async () => {
        const annule = await annulerArrosage(resultat.annulation)
        if (!annule.ok) throw new Error(annule.erreur)
        fetchTaches()
      },
    })
  }

  const yearDiff = stats ? stats.recoltesAnnee - stats.recoltesAnneePrecedente : 0
  const yearDiffPercent = stats?.recoltesAnneePrecedente
    ? Math.round((yearDiff / stats.recoltesAnneePrecedente) * 100)
    : 0
  // Bug #26 — Ne pas afficher "+0% vs N-1" si la donnée N-1 n'existe pas ou
  // est trop faible (< 5 kg → 1 cagette, statistiquement non significatif).
  // Bug cmp8sitxl (Marc 2026-05-16) — seuil 5kg trop strict (95% des
  // micro-fermes en début de saison avaient "Pas de comparatif"). On bascule
  // sur >0 kg N-1 (sinon la comparaison n'a aucun sens), et on supprime le
  // "-100%" affolant quand l'année en cours n'a pas encore démarré : on
  // affiche plutôt "Saison à venir" + référence absolue.
  // Bug feedback testeur 2026-05-25 (cmplkaazg) — sur l'année courante
  // avec récoltes (N=85kg) mais N-1=0, on disait "Pas de comparatif" alors
  // que c'était la première année avec activité. On distingue désormais 3
  // cas: première année (N>0, N-1=0), saison à venir (N=0, N-1>0), comparatif
  // disponible (les deux > 0).
  const recoltesN = stats?.recoltesAnnee ?? 0
  const recoltesN1 = stats?.recoltesAnneePrecedente ?? 0
  const hasComparatifN1 = recoltesN1 > 0 && recoltesN > 0
  const aucuneRecolteN = recoltesN === 0 && recoltesN1 > 0
  const premiereAnnee = recoltesN > 0 && recoltesN1 === 0

  return (
    <div className="space-y-6">
      {!loadingStats && !stats && (
        <ErreurChargementPlanification
          message={`Les chiffres du potager en ${year} n’ont pas pu être chargés.`}
          onReessayer={() => void fetchStats()}
          className="mb-0"
        />
      )}
      {/* Mini-stats */}
      <TooltipProvider delayDuration={150}>
        <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
          <Card className={kpiCardClass("neutre")}>
            <CardHeader className="pb-1 pt-3 px-4">
              <Tooltip>
                <TooltipTrigger asChild>
                  <CardDescription className={`${kpiSubtleClass("neutre")} text-xs flex items-center gap-1 cursor-help`}>
                    Cultures actives
                    <Info className="h-3 w-3 opacity-80" />
                  </CardDescription>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-xs text-left">
                  <p className="font-semibold mb-1">Cultures actives</p>
                  <p className="text-xs leading-relaxed">
                    Cultures actuellement en cours sur vos planches (semées ou plantées, pas
                    encore arrachées). Permet de visualiser l&apos;activité réelle du jardin
                    par rapport au total enregistré sur l&apos;année.
                  </p>
                </TooltipContent>
              </Tooltip>
              <CardTitle className="text-2xl">
                {loadingStats ? "..." : stats ? stats.culturesActives : "—"}
              </CardTitle>
            </CardHeader>
            <CardContent className="pb-3 px-4">
              {/* Bug cmp8skl7r (Marc 2026-05-16) — Cultures actives 15 sur
                  19 total prêtait à confusion avec "19 cultures prévues" en
                  Planification. On précise le statut des 4 inactives :
                  planifiées non démarrées ou terminées. */}
              {stats && (() => {
                const total = stats.culturesTotal || 0
                const actives = stats.culturesActives || 0
                const delta = Math.max(0, total - actives)
                if (delta === 0) {
                  return <p className={`text-xs ${kpiSubtleClass("neutre")}`}>sur {total} planifiée{total > 1 ? 's' : ''}</p>
                }
                return (
                  <p className={`text-xs ${kpiSubtleClass("neutre")}`}>
                    sur {total} planifiées · {delta} non démarrée{delta > 1 ? 's' : ''}/terminée{delta > 1 ? 's' : ''}
                  </p>
                )
              })()}
            </CardContent>
          </Card>

          <Card className={kpiCardClass("neutre")}>
            <CardHeader className="pb-1 pt-3 px-4">
              <Tooltip>
                <TooltipTrigger asChild>
                  <CardDescription className={`${kpiSubtleClass("neutre")} text-xs flex items-center gap-1 cursor-help`}>
                    Surface cultivée
                    <Info className="h-3 w-3 opacity-80" />
                  </CardDescription>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-xs text-left">
                  <p className="font-semibold mb-1">Surface cultivée</p>
                  <p className="text-xs leading-relaxed">
                    Somme des surfaces (longueur × largeur) des planches portant actuellement
                    une culture active. À comparer avec votre surface totale disponible pour
                    estimer le taux d&apos;occupation du jardin.
                  </p>
                </TooltipContent>
              </Tooltip>
              <CardTitle className="text-2xl">
                {loadingStats
                  ? "..."
                  : stats
                    ? `${formatNombre(stats.surfaceCultivee ?? stats.surfaceTotale ?? 0, 3)} m²`
                    : "—"}
              </CardTitle>
            </CardHeader>
            <CardContent className="pb-3 px-4">
              {stats?.surfacePlanifiee !== undefined &&
              stats.surfacePlanifiee !== (stats.surfaceCultivee ?? stats.surfaceTotale) ? (
                <p className={`text-xs ${kpiSubtleClass("neutre")}`}>
                  / Planifiée {formatNombre(stats.surfacePlanifiee, 3)} m² · {stats.planches} planches
                </p>
              ) : stats ? (
                <p className={`text-xs ${kpiSubtleClass("neutre")}`}>{stats.planches || 0} planches</p>
              ) : null}
            </CardContent>
          </Card>

          <Card className={kpiCardClass("revenu")}>
            <CardHeader className="pb-1 pt-3 px-4">
              <Tooltip>
                <TooltipTrigger asChild>
                  <CardDescription className={`${kpiSubtleClass("revenu")} text-xs flex items-center gap-1 cursor-help`}>
                    Récoltes {year}
                    <Info className="h-3 w-3 opacity-80" />
                  </CardDescription>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-xs text-left">
                  <p className="font-semibold mb-1">Récoltes de l&apos;année</p>
                  <p className="text-xs leading-relaxed">
                    Cumul de toutes les récoltes enregistrées entre le 1<sup>er</sup> janvier
                    et aujourd&apos;hui. La comparaison vs N-1 indique si la saison est meilleure
                    ou moins bonne que l&apos;an dernier à la même date.
                  </p>
                </TooltipContent>
              </Tooltip>
              <CardTitle className="text-2xl">
                {/* Ventilée par unité : une ferme de fleurs coupées lisait
                    « 0 kg » ici alors qu'elle avait récolté des milliers de
                    tiges (2026-08-20). */}
                {loadingStats
                  ? "..."
                  : stats
                    ? formatQuantiteParUnite(stats.recoltesAnneeParUnite ?? {})
                    : "—"}
              </CardTitle>
            </CardHeader>
            <CardContent className="pb-3 px-4">
              {/* Bug #3 — afficher le prévisionnel restant pour éviter
                  l'impression que les 85 kg = total de l'année (le bloc
                  Planification annonçait 1367 kg attendus). */}
              {(stats?.recoltesProjectionKg ?? 0) > 0 && (
                <p className={`text-xs ${kpiSubtleClass("revenu")} mb-0.5`}>
                  + {formatQuantiteParUnite(stats?.recoltesProjectionParUnite ?? {})} à venir
                  {stats?.recoltesTotalAttenduParUnite
                    ? ` (total attendu ${formatQuantiteParUnite(stats.recoltesTotalAttenduParUnite)})`
                    : ""}
                </p>
              )}
              {(stats?.culturesSansRendement ?? 0) > 0 && (
                <p className={`text-xs ${kpiSubtleClass("revenu")} mb-0.5`}>
                  Total partiel : <Link href="/maraichage/planification/recoltes-prevues" className="underline underline-offset-2">{stats!.culturesSansRendement} culture{stats!.culturesSansRendement! > 1 ? "s" : ""} sans rendement</Link>
                </p>
              )}
              {!stats ? null : aucuneRecolteN ? (
                <p className={`text-xs ${kpiSubtleClass("revenu")} italic`}>
                  Saison à venir (N-1 : {formatQuantiteParUnite(stats?.recoltesAnneePrecedenteParUnite ?? {})})
                </p>
              ) : premiereAnnee ? (
                <p className={`text-xs ${kpiSubtleClass("revenu")} italic`}>
                  Première année avec activité (N-1 = 0 kg)
                </p>
              ) : hasComparatifN1 ? (
                <>
                  <div className="flex items-center gap-1 text-xs">
                    {yearDiff >= 0 ? (
                      <TrendingUp className="h-3 w-3 text-green-200" />
                    ) : (
                      <TrendingDown className="h-3 w-3 text-red-200" />
                    )}
                    <span className={yearDiff >= 0 ? "text-green-200" : "text-red-200"}>
                      {yearDiff >= 0 ? "+" : ""}
                      {yearDiffPercent}% vs {year - 1}
                    </span>
                  </div>
                  <p className={`text-xs ${kpiSubtleClass("revenu")} mt-0.5`}>
                    (à la même date l&apos;an dernier)
                  </p>
                </>
              ) : (
                <p className={`text-xs ${kpiSubtleClass("revenu")} italic`}>
                  Pas de comparatif N-1 disponible
                </p>
              )}
            </CardContent>
          </Card>

          {/* Tâches résumé */}
          <Card className={kpiCardClass("alerte")}>
            <CardHeader className="pb-1 pt-3 px-4">
              <Tooltip>
                <TooltipTrigger asChild>
                  <CardDescription className={`${kpiSubtleClass("alerte")} text-xs flex items-center gap-1 cursor-help`}>
                    Cette semaine
                    <Info className="h-3 w-3 opacity-80" />
                  </CardDescription>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-xs text-left">
                  <p className="font-semibold mb-1">Tâches de la semaine</p>
                  <p className="text-xs leading-relaxed">
                    Total des semis, plantations et récoltes à faire entre lundi et dimanche
                    de la semaine en cours, plus les planches à arroser aujourd&apos;hui. Les
                    tâches « en retard » sont des actions prévues les semaines passées et
                    toujours non cochées ; un arrosage n&apos;est jamais en retard.
                  </p>
                </TooltipContent>
              </Tooltip>
              <CardTitle className="text-2xl">
                {loadingTaches
                  ? "..."
                  : taches
                    ? taches.semis.filter((t) => !t.fait).length +
                      taches.plantations.filter((t) => !t.fait).length +
                      taches.recoltes.filter((t) => !t.fait).length +
                      taches.irrigation.length
                    : "—"}
              </CardTitle>
            </CardHeader>
            <CardContent className="pb-3 px-4">
              {taches && taches.stats.enRetard > 0 ? (
                <p className="text-xs text-red-200 flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3" />
                  dont {taches.stats.enRetard} en retard
                </p>
              ) : (
                <p className={`text-xs ${kpiSubtleClass("alerte")}`}>{taches || loadingTaches ? "tâches à faire" : "tâches non chargées"}</p>
              )}
            </CardContent>
          </Card>
        </div>
      </TooltipProvider>

      {/* Irrigation — bug feedback testeur 2026-05-25 (cmplk9r2d) :
          les conseils irrigation se basent sur les cultures actives
          (terminee=null), donc ils n'ont de sens que sur l'année en
          cours. Sur 2024/2025/2027, on masque le bloc plutôt que
          d'afficher les mêmes cultures urgentes à tort. */}
      {year === new Date().getFullYear() ? (
        <IrrigationAdvisor />
      ) : (
        <div className="border rounded-lg p-4 bg-slate-50 text-sm text-slate-600">
          Les conseils d&apos;irrigation sont calculés sur les cultures actives à
          ce jour. Pour les consulter, sélectionnez l&apos;année en cours.
        </div>
      )}

      {/* Calendrier */}
      <div>
        <div className="flex items-center gap-3 mb-3">
          {/* Bug feedback testeur 2026-05-25 — l'onglet "Calendrier des ITPs"
              restait inerte avec le composant Tabs (probable conflit de
              focus/event-bubbling). On remplace par un toggle button-group
              explicite qui appelle setCalendarMode directement. */}
          {/* Responsive 360px — les 2 libellés nowrap ≈ 343px : wrap sur 2 lignes (sm:h-9 = rendu desktop inchangé) */}
          <div role="tablist" className="inline-flex h-auto sm:h-9 flex-wrap items-center justify-center rounded-lg bg-muted p-1 text-muted-foreground">
            <button
              type="button"
              role="tab"
              aria-selected={calendarMode === "cultures"}
              onClick={() => setCalendarMode("cultures")}
              className={`inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium transition-all ${calendarMode === "cultures" ? "bg-background text-foreground shadow" : "hover:bg-background/50"}`}
            >
              Calendrier des cultures
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={calendarMode === "itps"}
              onClick={() => setCalendarMode("itps")}
              className={`inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium transition-all ${calendarMode === "itps" ? "bg-background text-foreground shadow" : "hover:bg-background/50"}`}
            >
              Calendrier des ITPs
            </button>
          </div>
        </div>
        {calendarMode === "cultures" ? (
          <CalendarView
            year={year}
            version={versionCalendrier}
            onModifie={() => { void fetchTaches(); void fetchStats() }}
            versions={versionsCultures}
          />
        ) : (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-lg">Calendrier des ITPs</CardTitle>
              <p className="text-sm text-muted-foreground">
                Timeline annuelle des itinéraires techniques
              </p>
            </CardHeader>
            <CardContent>
              <ItpCalendarView />
            </CardContent>
          </Card>
        )}
      </div>

      {/* Tâches de la semaine */}
      <div>
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 mb-3">
          <h2 className="text-lg font-semibold">Tâches de la semaine</h2>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" aria-label="Semaine précédente" onClick={() => setWeekOffset((o) => o - 1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <button
              onClick={() => setWeekOffset(0)}
              className="text-sm font-medium hover:text-green-600 min-w-[120px] sm:min-w-[140px] text-center"
            >
              {weekOffset === 0
                ? "Cette semaine"
                : weekOffset === 1
                  ? "Semaine prochaine"
                  : weekOffset === -1
                    ? "Semaine dernière"
                    : format(weekStart, "d MMM", { locale: fr }) +
                      " - " +
                      format(weekEnd, "d MMM", { locale: fr })}
            </button>
            <Button variant="ghost" size="sm" aria-label="Semaine suivante" onClick={() => setWeekOffset((o) => o + 1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {loadingTaches ? (
          <div className="grid gap-4 md:grid-cols-2">
            {[...Array(4)].map((_, i) => (
              <Skeleton key={i} className="h-40" />
            ))}
          </div>
        ) : taches ? (
          <>
            {/* Résumé rapide */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
              <div className="bg-orange-50 rounded-lg p-2 text-center">
                <Sprout className="h-4 w-4 mx-auto text-orange-600 mb-1" />
                <p className="text-lg font-bold text-orange-700">
                  {taches.semis.filter((t) => !t.fait).length}
                </p>
                <p className="text-xs text-orange-600">Semis</p>
              </div>
              <div className="bg-green-50 rounded-lg p-2 text-center">
                <Leaf className="h-4 w-4 mx-auto text-green-600 mb-1" />
                <p className="text-lg font-bold text-green-700">
                  {taches.plantations.filter((t) => !t.fait).length}
                </p>
                <p className="text-xs text-green-600">Plantations</p>
              </div>
              <div className="bg-purple-50 rounded-lg p-2 text-center">
                <Package className="h-4 w-4 mx-auto text-purple-600 mb-1" />
                <p className="text-lg font-bold text-purple-700">
                  {taches.recoltes.filter((t) => !t.fait).length}
                </p>
                <p className="text-xs text-purple-600">Récoltes</p>
              </div>
              <div className="bg-cyan-50 rounded-lg p-2 text-center">
                <Droplets className="h-4 w-4 mx-auto text-cyan-600 mb-1" />
                <p className="text-lg font-bold text-cyan-700">
                  {taches.irrigation.length}
                </p>
                <p className="text-xs text-cyan-600">
                  Arrosage
                </p>
              </div>
            </div>

            {/* Listes de tâches en grille */}
            <div className="grid gap-4 md:grid-cols-2">
              <TaskSection
                title="Semis à faire"
                icon={Sprout}
                iconColor="text-orange-600"
                items={taches.semis}
                type="semis"
                emptyText="Aucun semis cette semaine"
                onToggle={toggleTache}
                onBulkDone={bulkDoneTaches}
              />
              <TaskSection
                title="Plantations"
                icon={Leaf}
                iconColor="text-green-600"
                items={taches.plantations}
                type="plantation"
                emptyText="Aucune plantation cette semaine"
                onToggle={toggleTache}
                onBulkDone={bulkDoneTaches}
              />
              <TaskSection
                title="Récoltes"
                icon={Package}
                iconColor="text-purple-600"
                items={taches.recoltes}
                type="recolte"
                emptyText="Aucune récolte cette semaine"
                onToggle={toggleTache}
              />
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                    <Droplets className="h-5 w-5 text-cyan-600" />
                    À arroser aujourd&apos;hui
                    {taches.irrigation.length > 0 && (
                      <Badge variant="secondary" className="ml-auto">
                        {taches.irrigation.length} planche{taches.irrigation.length > 1 ? "s" : ""}
                      </Badge>
                    )}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {/* Refonte du 2026-10-10 : le besoin du jour vient du bilan
                      hydrique (pluie, prévisions, ET0, dernier arrosage noté),
                      plus d'un plan pré-généré à cadence fixe. */}
                  {taches.irrigation.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-2">
                      Aucune planche à arroser aujourd&apos;hui. Le conseil d&apos;irrigation détaille chaque culture.
                    </p>
                  ) : (
                    <div className="max-h-[300px] overflow-y-auto rounded-lg border border-lin-doux bg-craie">
                      {taches.irrigation.map((arrosage) => (
                        <LigneArrosage
                          key={arrosage.cle}
                          titre={arrosage.plancheNom ?? arrosage.especes}
                          urgence={arrosage.urgence}
                          details={[
                            arrosage.plancheNom ? arrosage.especes : null,
                            arrosage.cultureIds.length > 1 ? `${arrosage.cultureIds.length} cultures` : null,
                            arrosage.raison,
                            arrosage.sousAbri ? "sous abri" : null,
                          ]}
                          onAction={() => setArrosageANoter(arrosage)}
                        />
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        ) : (
          <ErreurChargementPlanification
            message="Les tâches de cette semaine n’ont pas pu être chargées."
            onReessayer={() => void fetchTaches()}
          />
        )}
      </div>
      <Dialog open={pendingHarvest !== null} onOpenChange={(nextOpen) => {
        if (!nextOpen && !harvestLoading) setPendingHarvest(null)
      }}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-purple-100">
              <Package className="h-5 w-5 text-purple-600" />
            </div>
            <DialogTitle>Enregistrer la récolte</DialogTitle>
            <DialogDescription>Indiquez la quantité réellement récoltée. Elle sera ajoutée au suivi des récoltes.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 rounded-xl border border-purple-200 bg-purple-50/60 p-4">
            <Label htmlFor="calendar-harvest-quantity">Quantité récoltée</Label>
            <div className="relative">
              <ChampNombre
                id="calendar-harvest-quantity"
                {...saisieQuantite(pendingHarvest?.unite ?? "kg")}
                autoFocus
                value={harvestQuantity}
                onChange={(e) => setHarvestQuantity(e.target.value)}
                placeholder="0,00"
                className="h-11 bg-white pr-12 text-base"
              />
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm font-medium text-muted-foreground">
                {libelleUniteQuantite(pendingHarvest?.unite ?? "kg")}
              </span>
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setPendingHarvest(null)} disabled={harvestLoading}>Retour</Button>
            <Button
              disabled={harvestLoading || !pendingHarvest}
              onClick={() => {
                if (!pendingHarvest) return
                toggleTache(
                  pendingHarvest.cultureId,
                  "recolte",
                  false,
                  pendingHarvest.especeId,
                  Number.parseFloat(harvestQuantity.replace(",", ".")),
                  pendingHarvest.unite
                )
              }}
            >
              Enregistrer la récolte
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={arrosageANoter !== null} onOpenChange={(nextOpen) => {
        if (!nextOpen && !arrosageEnCours) setArrosageANoter(null)
      }}>
        <DialogContent className="max-h-[calc(100dvh-1rem)] overflow-y-auto sm:max-w-[430px]">
          {arrosageANoter && (
            <SaisieArrosage
              key={arrosageANoter.cle}
              arrosage={arrosageANoter}
              libelle={[arrosageANoter.plancheNom, arrosageANoter.especes].filter(Boolean).join(" · ")}
              enCours={arrosageEnCours}
              onNoter={(litres, notes) => noterArrosagePlanche(arrosageANoter, litres, notes)}
              onRetour={() => setArrosageANoter(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

// Composant réutilisable pour une section de tâches
function TaskSection({
  title,
  icon: Icon,
  iconColor,
  items,
  type,
  emptyText,
  onToggle,
  onBulkDone,
}: {
  title: string
  icon: React.ComponentType<{ className?: string }>
  iconColor: string
  items: TacheItem[]
  type: "semis" | "plantation" | "recolte"
  emptyText: string
  onToggle: (
    id: number,
    type: "semis" | "plantation" | "recolte",
    fait: boolean,
    especeId: string,
    quantity?: number,
    unite?: UniteQuantite,
  ) => void
  onBulkDone?: (type: "semis" | "plantation" | "recolte") => void | Promise<void>
}) {
  const enRetardCount = items.filter(i => i.retardJours > 0 && !i.fait).length
  const aFaireCount = items.filter(i => !i.fait).length
  // Feedback Marc 2026-05-16 — V2 Bug 7 : afficher "fait/total" plutôt
  // que "à faire/total" (Haricot vert coché donnait 0/1, l'utilisateur
  // lisait "0 fait sur 1" alors qu'il était fait → maintenant 1/1).
  const faitCount = items.length - aFaireCount

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <Icon className={`h-5 w-5 ${iconColor}`} />
          {title}
          <div className="flex items-center gap-1.5 ml-auto">
            {enRetardCount > 0 && <PastilleEtat etat="critique" libelle={`${enRetardCount} en retard`} />}
            {items.length > 0 && (
              <Badge variant="secondary" title="Tâches faites / total">
                {faitCount}/{items.length}
              </Badge>
            )}
            {/* PROMPT 20a — bouton "Tout fait" sur semis/plantation seulement
                (la récolte requiert saisie quantité, traitée individuellement) */}
            {type !== "recolte" && aFaireCount >= 2 && onBulkDone && (
              <BulkActions count={aFaireCount} onMarkAllDone={() => onBulkDone(type)} reportEnabled={false} />
            )}
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground py-2">{emptyText}</p>
        ) : (
          // P4 « une liste est un registre » (2026-10-09) : liseré d'état,
          // verbe en pastille, une action ; plus de fond rouge.
          <div className="max-h-[300px] overflow-y-auto rounded-lg border border-lin-doux bg-craie">
            {items.map((item) => (
              <LigneTache
                key={`${item.id}-${item.retardJours}`}
                type={type}
                especeNom={item.especeNom ?? item.especeId}
                varieteNom={item.varieteId ? item.varieteNom ?? item.varieteId : null}
                plancheNom={item.plancheId}
                couleur={item.couleur}
                date={item.date}
                fait={item.fait}
                retardJours={item.retardJours}
                onAction={() => onToggle(item.id, type, item.fait, item.especeId, undefined, item.unite)}
              />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
