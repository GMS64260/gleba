"use client"

/**
 * Page Taches du jour - Vue mobile-friendly pour le travail au champ
 * Affiche les taches urgentes avec actions rapides
 */

import { libelleJourCivil } from "@/lib/jour-civil"
import { TITRE_AVERTISSEMENT_CULTURE, avertissementsReponse } from "@/lib/cultures/avertissements-reponse"
import { signalerAvertissementsRecolte } from "@/lib/recolte/dar-ecran"
import * as React from "react"
import { useDerniereDemande } from "@/hooks/use-derniere-demande"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Suspense } from "react"
import {
  ArrowLeft,
  Sprout,
  Leaf,
  Package,
  Droplets,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  AlertTriangle,
  CalendarClock,
  ClipboardList,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useToast } from "@/hooks/use-toast"
import { refusPeseeSansVerdict, verdictPeseeSansReponse } from "@/lib/accueil/client"
import { format, startOfWeek, endOfWeek, addWeeks } from "date-fns"
import { fr } from "date-fns/locale"
import { libelleUniteQuantite, lireUniteQuantite, type UniteQuantite } from "@/lib/recolte/projection"
import { saisieQuantite } from "@/lib/recolte/quantites"
import type { ArrosageDuJour } from "@/lib/irrigation/a-arroser"
import { annulerArrosage, noterArrosage, surPlanche } from "@/lib/irrigation/noter-arrosage"
import { detailArrosageNote } from "@/lib/irrigation/quantite-versee"
import { phraseExcluesTournee, phraseHorsTournee, type CultureHorsTournee } from "@/lib/irrigation/hors-tournee"
import { notifierEnregistrement } from "@/lib/notifications-ecran"
import { LigneArrosage, LigneTache } from "@/components/potager/LigneTache"
import { SaisieArrosage } from "@/components/potager/SaisieArrosage"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { formatNombre, todayLocalISO } from "@/lib/format-utils"
import { jourLocalISO } from "@/lib/jour-civil"
import { saisieInvalide } from "@/lib/saisie/saisies-invalides"
import { avecEtatVu, CODE_FICHE_CHANGEE } from "@/lib/api/etat-vu"
import { CODE_FICHE_MODIFIEE } from "@/hooks/use-version-fiche"
import { REPONSE_PERDUE, useVersionsLues } from "@/hooks/use-versions-lues"

interface TacheItem {
  id: number
  type: "semis" | "plantation" | "recolte"
  especeId: string
  especeNom?: string
  varieteId: string | null
  varieteNom?: string | null
  plancheId: string | null
  date: string
  fait: boolean
  couleur: string | null
  /** Unité de saisie d'une récolte (kg par défaut) — cf. taches-potager. */
  unite?: UniteQuantite
  retardJours?: number
  /** Version de la fiche de la culture, renvoyée quand une étape est cochée. */
  version?: number
}

/** Pesées qu'une annulation de récolte retirerait, telles que lues à l'ouverture de la question. */
type PeseesAnnulees = { lots: Array<{ id: number; quantite: number | null; unite: string | null; statut?: string | null }>; vu: string }
/** Lot qu'une annulation ne peut pas retirer : déjà vendu, consommé ou perdu. */
const lotRetenu = (l: { statut?: string | null }) => l.statut != null && l.statut !== "en_stock" && l.statut !== "ecart"

interface TachesData {
  semis: TacheItem[]
  plantations: TacheItem[]
  recoltes: TacheItem[]
  irrigation: ArrosageDuJour[]
  /** Cultures en urgence non cochées « à irriguer », hors tournée (QA cmvge3o5z). */
  irrigationHorsTournee?: CultureHorsTournee[]
  stats: {
    semisPrevus: number
    semisFaits: number
    plantationsPrevues: number
    plantationsFaites: number
    recoltesPrevues: number
    recoltesFaites: number
    aIrriguer: number
  }
}

function TachesContent() {
  const { toast } = useToast()
  const [data, setData] = React.useState<TachesData | null>(null)
  const [isLoading, setIsLoading] = React.useState(true)
  const [weekOffset, setWeekOffset] = React.useState(0)
  const [pendingAction, setPendingAction] = React.useState<
    | { kind: "recolte"; cultureId: number; especeId: string; label: string; unite?: UniteQuantite }
    // `pesees` : absent pendant la lecture, "echec" si elle n'a pas abouti ; la réponse ne vaut que pour elles.
    | { kind: "annulation-recolte"; cultureId: number; especeId: string; label: string; unite?: UniteQuantite; pesees?: PeseesAnnulees | "echec" }
    | { kind: "irrigation"; arrosage: ArrosageDuJour; label: string; unite?: undefined }
    | { kind: "report"; cultureId: number; type: "semis" | "plantation" | "recolte"; label: string; unite?: undefined; dateVue: string | null }
    | null
  >(null)
  // Commande qui a ouvert la fenêtre d'action : le focus lui est rendu à la fermeture (D426).
  const declencheurActionRef = React.useRef<HTMLElement | null>(null)
  // Versions des cultures affichées et file des gestes par culture (étape cochée).
  const versionsCultures = useVersionsLues()
  const ouvrirAction = (action: NonNullable<typeof pendingAction>) => {
    declencheurActionRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setPendingAction(action)
  }
  const [actionValue, setActionValue] = React.useState("")
  const [actionLoading, setActionLoading] = React.useState(false)
  // Une écriture à la fois. Entrée appelle ces fonctions sans passer par le
  // bouton, que `actionLoading` grise ; et l'état n'est lu qu'au rendu suivant.
  // Pressée deux fois avant la première réponse, la touche enregistrait deux
  // récoltes de 2,5 kg sous deux clés (fiche du 2026-12-31).
  const ecritureEnCours = React.useRef(false)
  const commencerEcriture = () => {
    if (ecritureEnCours.current) return false
    ecritureEnCours.current = true
    setActionLoading(true)
    return true
  }
  const finirEcriture = () => {
    ecritureEnCours.current = false
    setActionLoading(false)
  }
  /**
   * La fenêtre dont l'écriture vient d'aboutir. Le verrou est rendu avant que
   * React ait retiré la fenêtre : une Entrée traitée dans l'intervalle, ou la
   * répétition d'une touche maintenue, repartait avec la saisie déjà enregistrée.
   */
  const actionAboutie = React.useRef<unknown>(null)
  const fermerActionAboutie = () => {
    actionAboutie.current = pendingAction
    setPendingAction(null)
  }
  const dejaAboutie = () => pendingAction != null && actionAboutie.current === pendingAction

  // TICKET cmsoeqjmv — le dashboard peut pointer ici avec ?year= (saison
  // choisie) : la semaine s'ancre alors dans cette année, même règle que
  // CalendrierTab (mois et jour courants conservés). Sans paramètre valide,
  // comportement historique : semaine réelle.
  const searchParams = useSearchParams()
  const anneeChoisie = React.useMemo(() => {
    const brut = searchParams.get("year")
    const annee = brut ? parseInt(brut, 10) : NaN
    return Number.isInteger(annee) && annee >= 2000 && annee <= 2100 ? annee : null
  }, [searchParams])

  // Calculer la semaine courante - mémoriser pour éviter les boucles infinies
  const { weekStart, weekEnd } = React.useMemo(() => {
    const now = new Date()
    const base = anneeChoisie === null ? now : new Date(anneeChoisie, now.getMonth(), now.getDate())
    const current = addWeeks(base, weekOffset)
    return {
      weekStart: startOfWeek(current, { weekStartsOn: 1 }),
      weekEnd: endOfWeek(current, { weekStartsOn: 1 }),
    }
  }, [weekOffset, anneeChoisie])

  // Jours civils de la ferme : l'instant du lundi minuit, à l'ouest de Paris,
  // laissait dehors les semis du lundi (contre-revue du 2026-12-28).
  const startIso = React.useMemo(() => jourLocalISO(weekStart), [weekStart])
  const endIso = React.useMemo(() => jourLocalISO(weekEnd), [weekEnd])

  // `silencieux` : recharger sans remplacer la page par le squelette (arrosage
  // noté avec sa quantité : on reste à sa place dans la liste).
  const derniereDemande = useDerniereDemande()
  const fetchData = React.useCallback(async ({ silencieux = false }: { silencieux?: boolean } = {}) => {
    const actuelle = derniereDemande()
    if (!silencieux) setIsLoading(true)
    try {
      const response = await fetch(
        `/api/taches?start=${startIso}&end=${endIso}${anneeChoisie !== null ? `&year=${anneeChoisie}` : ""}`
      )
      if (!response.ok) throw new Error("Erreur")
      const result = await response.json()
      if (!actuelle()) return
      setData(result)
      versionsCultures.retenir([...(result?.semis ?? []), ...(result?.plantations ?? []), ...(result?.recoltes ?? [])])
    } catch {
      if (!actuelle()) return
      toast({
        variant: "destructive",
        title: "Erreur",
        description: "Impossible de charger les tâches",
      })
    } finally {
      if (actuelle()) setIsLoading(false)
    }
  }, [startIso, endIso, anneeChoisie, toast, derniereDemande, versionsCultures])

  // Autre semaine : l'ancienne liste ne reste pas sous le nouveau titre si la lecture échoue.
  React.useEffect(() => {
    setData(null)
    fetchData()
  }, [fetchData])

  /**
   * Pesées que l'annulation retirerait : lues à l'ouverture de la question, montrées, et renvoyées avec la
   * réponse. La question ne montrait aucun lot : restée ouverte, elle supprimait aussi la pesée qui avait
   * remplacé, entre-temps, celle déjà retirée au bureau (fiche du 2026-12-31).
   */
  const lirePeseesAnnulees = async (cultureId: number) => {
    const poser = (pesees: PeseesAnnulees | "echec" | undefined) =>
      setPendingAction((a) => (a?.kind === "annulation-recolte" && a.cultureId === cultureId ? { ...a, pesees } : a))
    poser(undefined)
    try {
      const res = await fetch(`/api/cultures/${cultureId}/annuler-recolte`)
      if (!res.ok) throw new Error("Pesées illisibles")
      const lu = await res.json()
      poser(Array.isArray(lu?.lots) && typeof lu?.vu === "string" ? { lots: lu.lots, vu: lu.vu } : "echec")
    } catch {
      poser("echec")
    }
  }

  // Marquer une tache comme faite
  const toggleTache = async (cultureId: number, type: "semis" | "plantation" | "recolte", currentValue: boolean, especeId: string, label: string, unite?: UniteQuantite) => {
    if (type === "recolte" && !currentValue) {
      setActionValue("")
      // L'unité vient de la tâche : la quantité récoltée se saisit en kilos,
      // en tiges, en pièces ou en bottes selon l'espèce (2026-08-20).
      ouvrirAction({ kind: "recolte", cultureId, especeId, label, unite })
      return
    }

    if (type === "recolte" && currentValue) {
      setActionValue("")
      ouvrirAction({ kind: "annulation-recolte", cultureId, especeId, label, unite })
      void lirePeseesAnnulees(cultureId)
      return
    }

    await updateSimpleTache(cultureId, type, currentValue)
  }

  const enregistrerRecolte = async (cultureId: number, especeId: string) => {
      if (saisieInvalide()) return
      const quantiteStr = actionValue

      // Accepte la virgule décimale française ("2,5" → 2.5) — parseFloat seul
      // tronquait à 2 (audit 2026-07, #47).
      const quantite = parseFloat(quantiteStr.replace(",", ".").trim())
      if (isNaN(quantite) || quantite <= 0) {
        toast({ variant: "destructive", title: "Quantité invalide" })
        return
      }

      if (dejaAboutie() || !commencerEcriture()) return
      let recolteCreee = false
      let creee: unknown = null
      try {
        // Créer la recolte — on vérifie le succès avant de marquer "fait"
        // et d'afficher la confirmation (sinon faux succès, audit #32).
        const recolteRes = await fetch("/api/recoltes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            cultureId,
            especeId,
            date: todayLocalISO(),
            quantite,
            uniteAttendue: pendingAction?.unite,
          }),
        })
        // Une erreur du serveur ou d'une passerelle peut suivre l'écriture : ce n'est pas un refus établi.
        if (recolteRes.status >= 500) {
          const verdict = await verdictPeseeSansReponse(cultureId, todayLocalISO(), quantite, "erreur")
          toast({ variant: "destructive", title: verdict.titre, description: verdict.error, duration: 30_000 })
          // La pesée a pu faire avancer la version de la culture : l'étape cochée ensuite ne dit rien d'elle.
          versionsCultures.oublier(cultureId)
          return
        }
        // Premier envoi encore en cours, interrompu, ou déjà enregistré avec un autre poids : pas un refus.
        const sansVerdict = await refusPeseeSansVerdict(recolteRes)
        if (sansVerdict) {
          toast({ variant: "destructive", title: sansVerdict.titre, description: sansVerdict.error, duration: 30_000 })
          versionsCultures.oublier(cultureId)
          return
        }
        if (!recolteRes.ok) {
          const p = await recolteRes.json().catch(() => null)
          // Unité de la ferme changée depuis l'affichage : la quantité tapée reste, l'unité montrée devient la bonne.
          const nouvelle = lireUniteQuantite(p?.unite)
          if (nouvelle) setPendingAction((a) => (a?.kind === "recolte" ? { ...a, unite: nouvelle } : a))
          toast({ variant: "destructive", title: "Erreur", description: p?.error || "La récolte n'a pas pu être enregistrée." })
          return
        }
        recolteCreee = true
        creee = await recolteRes.json().catch(() => null)

        // Marquer comme fait
        const patchRes = await fetch(`/api/cultures/${cultureId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ recolteFaite: true }),
        })
        if (!patchRes.ok) {
          toast({ variant: "destructive", title: "Récolte enregistrée mais statut non mis à jour", description: "La quantité est bien notée : ne la saisissez pas une seconde fois." })
          // Fenêtre laissée ouverte, la même récolte était enregistrée deux fois.
          fermerActionAboutie()
          fetchData()
          return
        }

        toast({
          title: "Récolte enregistrée",
          description: `${formatNombre(quantite, 3)} ${libelleUniteQuantite(pendingAction?.unite ?? "kg", quantite)}`,
        })
        fermerActionAboutie()
        fetchData() // Recharger
      } catch {
        // Réponse perdue : la version de la culture n'est plus sûre tant que la liste n'est pas relue.
        versionsCultures.oublier(cultureId)
        if (recolteCreee) {
          toast({ variant: "destructive", title: "Récolte enregistrée mais statut non mis à jour", description: "La quantité est bien notée : ne la saisissez pas une seconde fois." })
          fermerActionAboutie()
          // Le serveur a déjà marqué la culture. Relire la liste sans réseau
          // remplacerait ce message par une erreur de lecture.
          setData(prev => prev && { ...prev, recoltes: prev.recoltes.map(t => t.id === cultureId ? { ...t, fait: true } : t) })
        } else {
          // Réponse non reçue : la pesée est peut-être enregistrée. Les lots du jour sont relus pour le dire.
          const verdict = await verdictPeseeSansReponse(cultureId, todayLocalISO(), quantite)
          toast({ variant: "destructive", title: verdict.titre, description: verdict.error, duration: 30_000 })
        }
      } finally {
        // Un seul message tient à l'écran : la confirmation effaçait aussitôt
        // le délai avant récolte, qui passe donc en dernier.
        if (recolteCreee) signalerAvertissementsRecolte(creee, toast)
        finirEcriture()
      }
  }

    // Décochage d'une récolte : retirer les récoltes encore en stock, sinon
    // elles restaient comptées dans le stock et un recochage en créait une
    // seconde → double comptage (audit 2026-07, #81). Le serveur fait tout
    // d'un bloc (revue du 2026-11-04) : avant, l'écran supprimait les lots un
    // par un PUIS se voyait refuser l'annulation (récolte vendue), et les lots
    // en stock étaient perdus sous un message « Annulation refusée ».
  const annulerRecolte = async (cultureId: number, vu: string) => {
      if (dejaAboutie() || !commencerEcriture()) return
      try {
        const res = await fetch(avecEtatVu(`/api/cultures/${cultureId}/annuler-recolte`, vu), { method: "POST" })
        if (!res.ok) {
          // QA cmsio8o54 — le refus nomme les récoltes qui retiennent
          // l'annulation : le taire laissait l'utilisateur sans issue.
          const detail = await res.json().catch(() => null)
          // Les pesées ont changé depuis la question : rien n'est annulé, elles se relisent dans la fenêtre,
          // qui reste ouverte pour une nouvelle réponse.
          if (detail?.code === CODE_FICHE_CHANGEE) void lirePeseesAnnulees(cultureId)
          throw new Error(detail?.error || "Erreur")
        }
        toast({ title: "Récolte annulée" })
        fermerActionAboutie()
        fetchData()
      } catch (e) {
        toast({
          variant: "destructive",
          title: "Annulation refusée",
          description: e instanceof Error ? e.message : "Erreur",
        })
      } finally {
        finirEcriture()
      }
  }

  // Un geste à la fois par culture : double appui, ou semis puis plantation sans attendre la réponse, le
  // second part avec la version que le premier vient de faire avancer, pas avec l'ancienne (il était refusé
  // comme « modifié ailleurs » alors que c'était le geste de la même personne).
  const updateSimpleTache = (cultureId: number, type: "semis" | "plantation" | "recolte", currentValue: boolean) =>
    versionsCultures.enFile(cultureId, () => envoyerEtape(cultureId, type, currentValue))
  const envoyerEtape = async (cultureId: number, type: "semis" | "plantation" | "recolte", currentValue: boolean) => {
    try {
      const fieldMap = {
        semis: "semisFait",
        plantation: "plantationFaite",
        recolte: "recolteFaite",
      }
      const field = fieldMap[type]
      const cle = type === "semis" ? "semis" : type === "plantation" ? "plantations" : "recoltes"
      // La version de la ligne affichée : la culture remplacée entre-temps sur un autre poste n'est pas
      // validée sous son ancien nom. Le semis de radis coché au téléphone validait les navets qui les
      // avaient remplacés au bureau (fiche du 2026-12-31).
      const response = await fetch(`/api/cultures/${cultureId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: !currentValue, ...versionsCultures.joindre(cultureId) }),
      })
      if (!response.ok) {
        const detail = await response.json().catch(() => null)
        if (response.status === 409 && detail?.code === CODE_FICHE_MODIFIEE) {
          // Rien n'est imposé ici : la ligne à jour se relit, la décision se reprend sur elle.
          toast({ variant: "destructive", title: "Culture modifiée ailleurs", description: "Elle a été corrigée ou remplacée sur un autre poste depuis l'affichage. Rien n'est changé : la liste se relit, vérifiez la ligne avant de la cocher.", duration: 15000 })
          fetchData({ silencieux: true })
          return
        }
        throw new Error(detail?.error || "Erreur")
      }
      const reponse = await response.json().catch(() => null)
      const avertissements = avertissementsReponse(reponse)
      // La route recale la date de l'étape (jour de réalisation, ou plan rendu
      // à l'annulation) : la ligne la reprend, sans attendre un rechargement.
      const champDate = type === "semis" ? "dateSemis" : type === "plantation" ? "datePlantation" : "dateRecolte"
      const dateServeur = typeof reponse?.[champDate] === "string" ? (reponse[champDate] as string) : null

      // La version rendue vaut pour toutes les lignes de cette culture (semis, plantation, récolte).
      versionsCultures.adopter(cultureId, reponse?.version)

      // Mettre a jour localement
      setData(prev => {
        if (!prev) return prev
        return {
          ...prev,
          [cle]: prev[cle].map(t =>
            t.id === cultureId ? { ...t, fait: !currentValue, ...(dateServeur ? { date: dateServeur } : {}) } : t
          ),
        }
      })

      if (avertissements.length > 0) {
        toast({ title: TITRE_AVERTISSEMENT_CULTURE, description: avertissements.join(" · "), duration: 15000 })
      } else {
        toast({
          title: currentValue ? "Annulé" : "Fait !",
          description: `${type} ${currentValue ? "à refaire" : "terminé"}`,
        })
      }
    } catch (e) {
      toast({
        variant: "destructive",
        title: "Changement refusé",
        description: e instanceof TypeError ? REPONSE_PERDUE : e instanceof Error ? e.message : "Impossible de mettre à jour",
      })
      // La version affichée reste dite tant que la liste n'est pas relue : au pire, un refus de trop.
      if (e instanceof TypeError) fetchData({ silencieux: true })
    }
  }

  // Friction 2026-08-23 — une tâche en retard n'offrait que « fait » ou rien :
  // un maraîcher a supprimé ses cultures en retard puis recréé les mêmes
  // variétés à dates fraîches. « Reporter » déplace l'échéance et le reste du
  // cycle suit (POST /api/cultures/[id]/reporter, calcul lib/cultures/report).
  const LIBELLE_REPORT = { semis: "Semis", plantation: "Plantation", recolte: "Récolte" } as const
  const ouvrirReport = (item: TacheItem, type: "semis" | "plantation" | "recolte") => {
    setActionValue(format(new Date(), "yyyy-MM-dd"))
    ouvrirAction({
      kind: "report",
      cultureId: item.id,
      type,
      label: `${LIBELLE_REPORT[type]} — ${item.especeNom ?? item.especeId}`,
      // L'échéance telle que la liste la montre : le report porte sur elle, pas sur celle qu'un autre poste aurait posée depuis.
      dateVue: item.date || null,
    })
  }

  const reporterTache = async () => {
    if (!pendingAction || pendingAction.kind !== "report") return
    if (!actionValue) {
      toast({ variant: "destructive", title: "Choisissez une date" })
      return
    }
    if (dejaAboutie() || !commencerEcriture()) return
    try {
      const res = await fetch(`/api/cultures/${pendingAction.cultureId}/reporter`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ etape: pendingAction.type, date: actionValue, dateVue: pendingAction.dateVue }),
      })
      if (!res.ok) {
        const p = await res.json().catch(() => null)
        toast({ variant: "destructive", title: "Report refusé", description: p?.error || "Erreur" })
        // Déplacée ailleurs depuis : la fenêtre se ferme sur l'ancienne échéance et la liste se relit.
        if (p?.code === CODE_FICHE_CHANGEE) {
          setPendingAction(null)
          fetchData()
        }
        return
      }
      const payload = await res.json().catch(() => null)
      const fmt = (d: string | Date) =>
        (libelleJourCivil(d, { day: "2-digit", month: "2-digit" }) ?? "")
      const decalages: Array<{ etape: string; a: string }> = payload?.decalages ?? []
      const suite = decalages
        .slice(1)
        .map((d) => `${d.etape} au ${fmt(d.a)}`)
        .join(", ")
      toast({
        title: "Échéance reportée",
        description: suite
          ? `${pendingAction.label} au ${fmt(actionValue)} — le cycle suit : ${suite}.`
          : `${pendingAction.label} au ${fmt(actionValue)}.`,
      })
      fermerActionAboutie()
      fetchData()
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de reporter l'échéance" })
    } finally {
      finirEcriture()
    }
  }

  // Noter l'arrosage d'une planche à arroser aujourd'hui (bilan hydrique).
  // Avec la quantité versée, le bilan retranche ces litres et la planche peut
  // rester à arroser ; sans, l'arrosage compte comme complet (ticket QA cmv3japsf).
  const marquerIrrigation = async (arrosage: ArrosageDuJour, litres: number | null, notes: string | null) => {
    if (dejaAboutie() || !commencerEcriture()) return
    try {
      const resultat = await noterArrosage(arrosage.cultureIds, notes, litres, "taches", arrosage.porteeArrosage, surPlanche(arrosage.cultureIds, arrosage.plancheRefId))
      if (!resultat.ok) {
        // Plus en place, ou déplacée : la liste a changé, elle se relit (FB-BM5XD9).
        if (resultat.perimee) { setPendingAction(null); fetchData({ silencieux: true }) }
        throw new Error(resultat.erreur)
      }

      // Culture déplacée entre-temps : la ligne affichée n'est plus la bonne, la liste se relit.
      if (litres || resultat.plancheNom) {
        fetchData({ silencieux: true })
      } else {
        setData(prev => {
          if (!prev) return prev
          return {
            ...prev,
            irrigation: prev.irrigation.filter(a => a.cle !== arrosage.cle),
            stats: { ...prev.stats, aIrriguer: Math.max(0, prev.stats.aIrriguer - 1) },
          }
        })
      }

      // Un geste de trop s'annule : inverse exact (revue du 2026-10-10).
      notifierEnregistrement({
        titre: "Arrosage noté",
        detail: detailArrosageNote(resultat.plancheNom ?? arrosage.plancheNom ?? arrosage.especes, litres),
        annuler: async () => {
          const annule = await annulerArrosage(resultat.annulation)
          // Refusée (arrosage corrigé ailleurs depuis) : la liste se relit aussi, elle montre ce qu'il porte.
          if (!annule.ok) { fetchData({ silencieux: true }); throw new Error(annule.erreur) }
          fetchData({ silencieux: true })
        },
      })
      fermerActionAboutie()
    } catch (e) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: e instanceof Error && e.message ? e.message : "Impossible de noter l'arrosage",
      })
    } finally {
      finirEcriture()
    }
  }

  // Fonction de rendu, pas composant : déclarée dans le rendu, un composant
  // changerait d'identité à chaque passage et React remonterait toute la carte.
  // Le bouton qui a ouvert la fenêtre de report n'existait alors plus à sa
  // fermeture, et le focus partait sur BODY malgré D426.
  const rendreCarteTaches = ({
    title,
    icon: Icon,
    iconColor,
    items,
    type,
    emptyText,
  }: {
    title: string
    icon: React.ComponentType<{ className?: string }>
    iconColor: string
    items: TacheItem[]
    type: "semis" | "plantation" | "recolte"
    emptyText: string
  }) => (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Icon className={`h-5 w-5 ${iconColor}`} />
          {title}
          {items.length > 0 && (() => {
            // BUG #17 (audit Marc 2026-05-15) : « Semis à faire 0/1 Haricot
            // vert barré » — ambigu. L'éleveur lit « 0 sur 1 » comme s'il
            // restait des choses à faire alors qu'avec 0/1 + barré, tout est
            // fait. On bascule en « N restant(s) / total » (plus universel),
            // et on affiche « Tout fait ✓ » quand 0 restant.
            const restants = items.filter(i => !i.fait).length
            return (
              <Badge
                variant={restants === 0 ? 'default' : 'secondary'}
                className={`ml-auto ${restants === 0 ? 'bg-green-100 text-green-800 hover:bg-green-100' : ''}`}
              >
                {restants === 0 ? `Tout fait ✓ (${items.length})` : `${restants} restant${restants > 1 ? 's' : ''} / ${items.length}`}
              </Badge>
            )
          })()}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground py-2">{emptyText}</p>
        ) : (
          // P4 « une liste est un registre » (2026-10-09) : liseré d'état,
          // verbe en pastille, une action et le report en geste secondaire ;
          // plus de fond rouge ni de badge destructif.
          <div className="-mx-2">
            {items.map(item => (
              <LigneTache
                key={item.id}
                type={type}
                especeNom={item.especeNom ?? item.especeId}
                varieteNom={item.varieteId ? item.varieteNom ?? item.varieteId : null}
                plancheNom={item.plancheId}
                couleur={item.couleur}
                date={item.date}
                fait={item.fait}
                retardJours={item.retardJours}
                onAction={() => toggleTache(item.id, type, item.fait, item.especeId, item.especeNom ?? item.especeId, item.unite)}
                onReporter={() => ouvrirReport(item, type)}
              />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )

  // Hors de la semaine en cours, le serveur ne calcule pas l'arrosage : « 0 » ne voudrait rien dire.
  const maintenant = new Date()
  const contientAujourdhui = weekStart <= maintenant && maintenant <= weekEnd

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 p-4">
        <Skeleton className="h-12 w-full mb-4" />
        <Skeleton className="h-64 w-full mb-4" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      {/* Header compact pour mobile */}
      <header className="border-b bg-white/80 backdrop-blur-sm sticky top-0 z-50">
        <div className="px-4 py-3">
          <div className="flex items-center justify-between mb-2">
            <Button asChild variant="ghost" size="sm" className="h-8 px-2">
              <Link href="/" aria-label="Revenir à l'accueil" title="Revenir à l'accueil">
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </Button>
            <h1 className="text-lg font-bold">Tâches</h1>
            <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => fetchData()} aria-label="Actualiser" title="Actualiser">
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>

          {/* Navigation semaine */}
          <div className="flex items-center justify-between">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setWeekOffset(o => o - 1)}
              className="h-8 px-2"
              aria-label="Semaine précédente"
              title="Semaine précédente"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <div className="text-center">
              <button
                onClick={() => setWeekOffset(0)}
                className="text-sm font-medium hover:text-green-600"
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
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setWeekOffset(o => o + 1)}
              className="h-8 px-2"
              aria-label="Semaine suivante"
              title="Semaine suivante"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      {/* Contenu */}
      <main className="p-4 space-y-4 pb-20">
        {/* Resume rapide */}
        {data && (
          <div className="grid grid-cols-4 gap-2">
            <div className="bg-orange-50 rounded-lg p-2 text-center">
              <Sprout className="h-4 w-4 mx-auto text-orange-600 mb-1" />
              <p className="text-lg font-bold text-orange-700">
                {data.semis.filter((t) => !t.fait).length}
              </p>
              <p className="text-xs text-orange-600">Semis</p>
            </div>
            <div className="bg-green-50 rounded-lg p-2 text-center">
              <Leaf className="h-4 w-4 mx-auto text-green-600 mb-1" />
              <p className="text-lg font-bold text-green-700">
                {data.plantations.filter((t) => !t.fait).length}
              </p>
              <p className="text-xs text-green-600">Plantations</p>
            </div>
            <div className="bg-purple-50 rounded-lg p-2 text-center">
              <Package className="h-4 w-4 mx-auto text-purple-600 mb-1" />
              <p className="text-lg font-bold text-purple-700">
                {data.recoltes.filter((t) => !t.fait).length}
              </p>
              <p className="text-xs text-purple-600">Récoltes</p>
            </div>
            <div className="bg-cyan-50 rounded-lg p-2 text-center">
              <Droplets className="h-4 w-4 mx-auto text-cyan-600 mb-1" />
              <p className="text-lg font-bold text-cyan-700">{contientAujourdhui ? data.stats.aIrriguer : "–"}</p>
              <p className="text-xs text-cyan-600">Arrosage</p>
            </div>
          </div>
        )}

        {/* QA cmv2r57qk — « Noter » mène ici : un geste hors de la liste
            (désherbage, traitement, taille…) se note au registre des
            interventions, qui n'avait aucun accès depuis le nouvel accueil. */}
        <Link
          href="/interventions?nouvelle=1"
          className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <span className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-orange-600" aria-hidden />
            Noter une intervention hors liste
          </span>
          <span className="text-xs text-slate-500">désherbage, traitement, taille…</span>
        </Link>

        {!data && (
          <Card>
            <CardContent className="space-y-3 py-6 text-center" role="alert">
              <p className="text-sm text-slate-700">Les tâches n&apos;ont pas pu être lues.</p>
              <Button variant="outline" className="min-h-11" onClick={() => fetchData()}>Réessayer</Button>
            </CardContent>
          </Card>
        )}

        {/* Sections de taches */}
        {data && (
          <>
            {rendreCarteTaches({
              title: "Semis à faire",
              icon: Sprout,
              iconColor: "text-orange-600",
              items: data.semis,
              type: "semis",
              emptyText: "Aucun semis prévu cette semaine",
            })}

            {rendreCarteTaches({
              title: "Plantations",
              icon: Leaf,
              iconColor: "text-green-600",
              items: data.plantations,
              type: "plantation",
              emptyText: "Aucune plantation prévue cette semaine",
            })}

            {rendreCarteTaches({
              title: "Récoltes",
              icon: Package,
              iconColor: "text-purple-600",
              items: data.recoltes,
              type: "recolte",
              emptyText: "Aucune récolte prévue cette semaine",
            })}

            {/* Irrigation */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Droplets className="h-5 w-5 text-cyan-600" />
                  À arroser aujourd&apos;hui
                  {data.irrigation.length > 0 && (
                    <Badge variant="secondary" className="ml-auto">
                      {data.irrigation.length}
                    </Badge>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {/* Refonte du 2026-10-10 : une planche est à arroser quand le
                    bilan hydrique d'une de ses cultures l'exige aujourd'hui
                    (src/lib/irrigation/a-arroser.ts). Plus de plan d'avance. */}
                {data.irrigation.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-2">
                    {contientAujourdhui
                      ? "Aucune planche à arroser aujourd'hui. Le conseil d'irrigation détaille chaque culture."
                      : "L'arrosage se calcule jour par jour : revenez à cette semaine pour le voir."}
                  </p>
                ) : (
                  <div className="rounded-lg border border-lin-doux bg-craie">
                    {data.irrigation.map(arrosage => (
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
                        onAction={() => {
                          ouvrirAction({
                            kind: "irrigation",
                            arrosage,
                            label: [arrosage.plancheNom, arrosage.especes].filter(Boolean).join(" · "),
                          })
                        }}
                      />
                    ))}
                  </div>
                )}
                {/* QA cmvge3o5z — la page Irriguer comptait ces cultures « à
                    arroser » ; ici elles étaient écartées sans un mot. */}
                {phraseHorsTournee(data.irrigationHorsTournee ?? []) && (
                  <p className="mt-3 text-xs text-orange-700">
                    {phraseHorsTournee(data.irrigationHorsTournee ?? [])}{" "}
                    <Link href="/maraichage/cultures/irriguer" className="underline underline-offset-2">
                      Cocher sur la page Irriguer
                    </Link>
                  </p>
                )}
                {/* Décochée exprès (goutte-à-goutte…) : dit, sans alerte. */}
                {phraseExcluesTournee(data.irrigationHorsTournee ?? []) && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {phraseExcluesTournee(data.irrigationHorsTournee ?? [])}
                  </p>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </main>

      <Dialog open={pendingAction !== null} onOpenChange={(nextOpen) => {
        if (!nextOpen && !actionLoading) setPendingAction(null)
      }}>
        <DialogContent
          className="max-h-[calc(100dvh-1rem)] overflow-y-auto sm:max-w-[430px]"
          // D426 — la fenêtre s'ouvre par un bouton de la liste, pas par un
          // déclencheur Radix : à la fermeture le focus partait sur BODY. Il
          // revient à la commande d'origine, si elle est encore à l'écran.
          onCloseAutoFocus={(event) => {
            const declencheur = declencheurActionRef.current
            if (declencheur?.isConnected) { event.preventDefault(); declencheur.focus() }
            declencheurActionRef.current = null
          }}
        >
          {pendingAction?.kind === "recolte" && (
            <>
              <DialogHeader>
                <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-purple-100">
                  <Package className="h-5 w-5 text-purple-600" />
                </div>
                <DialogTitle>Enregistrer la récolte</DialogTitle>
                <DialogDescription>{pendingAction.label} — indiquez la quantité réellement récoltée.</DialogDescription>
              </DialogHeader>
              <div className="space-y-2 rounded-xl border border-purple-200 bg-purple-50/60 p-4">
                <Label htmlFor="task-recolte-quantite">Quantité récoltée</Label>
                <div className="relative">
                  <ChampNombre
                    id="task-recolte-quantite"
                    {...saisieQuantite(pendingAction.unite ?? "kg")}
                    autoFocus
                    value={actionValue}
                    onChange={(e) => setActionValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.repeat) enregistrerRecolte(pendingAction.cultureId, pendingAction.especeId)
                    }}
                    placeholder="0,00"
                    className="h-11 bg-white pr-12 text-base"
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm font-medium text-muted-foreground">
                    {libelleUniteQuantite(pendingAction.unite ?? "kg")}
                  </span>
                </div>
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button variant="outline" onClick={() => setPendingAction(null)} disabled={actionLoading}>Retour</Button>
                <Button onClick={() => enregistrerRecolte(pendingAction.cultureId, pendingAction.especeId)} disabled={actionLoading}>
                  {actionLoading && <RefreshCw className="mr-2 h-4 w-4 animate-spin" />}
                  Enregistrer la récolte
                </Button>
              </div>
            </>
          )}

          {pendingAction?.kind === "irrigation" && (
            <SaisieArrosage
              key={pendingAction.arrosage.cle}
              arrosage={pendingAction.arrosage}
              libelle={pendingAction.label}
              enCours={actionLoading}
              onNoter={(litres, notes) => marquerIrrigation(pendingAction.arrosage, litres, notes)}
              onRetour={() => setPendingAction(null)}
            />
          )}

          {pendingAction?.kind === "report" && (
            <>
              <DialogHeader>
                <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100">
                  <CalendarClock className="h-5 w-5 text-slate-600" />
                </div>
                <DialogTitle>Reporter cette échéance</DialogTitle>
                <DialogDescription>
                  {pendingAction.label} — choisissez la nouvelle date. Les étapes suivantes
                  du cycle seront décalées d&apos;autant, sans rien supprimer.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                <Label htmlFor="task-report-date">Nouvelle date</Label>
                <Input
                  id="task-report-date"
                  type="date"
                  autoFocus
                  value={actionValue}
                  onChange={(e) => setActionValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.repeat) reporterTache()
                  }}
                  className="h-11 bg-white text-base"
                />
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button variant="outline" onClick={() => setPendingAction(null)} disabled={actionLoading}>Retour</Button>
                <Button onClick={reporterTache} disabled={actionLoading}>
                  {actionLoading && <RefreshCw className="mr-2 h-4 w-4 animate-spin" />}
                  Reporter
                </Button>
              </div>
            </>
          )}

          {pendingAction?.kind === "annulation-recolte" && (
            <>
              <DialogHeader>
                <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-amber-100">
                  <AlertTriangle className="h-5 w-5 text-amber-700" />
                </div>
                <DialogTitle>Annuler cette récolte ?</DialogTitle>
                <DialogDescription>
                  La récolte de {pendingAction.label} sera marquée à faire et les quantités encore en stock seront retirées.
                </DialogDescription>
              </DialogHeader>
              {/* Ce que l'annulation retire, lu à l'ouverture : la réponse ne vaut que pour ces pesées-là. */}
              {pendingAction.pesees === undefined ? (
                <p className="text-sm text-muted-foreground" role="status">Lecture des pesées…</p>
              ) : pendingAction.pesees === "echec" ? (
                <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                  Les pesées de cette récolte n&apos;ont pas pu être lues : rien ne peut être annulé sans les voir.
                  <Button variant="outline" size="sm" onClick={() => void lirePeseesAnnulees(pendingAction.cultureId)}>Relire</Button>
                </div>
              ) : (
                <p className="text-sm" data-testid="pesees-annulees">
                  {pendingAction.pesees.lots.length === 0
                    ? "Aucun lot n'est enregistré pour cette culture : seule l'étape repassera à faire."
                    : pendingAction.pesees.lots.some(lotRetenu)
                      ? `Un lot déjà vendu, consommé ou perdu empêche cette annulation : ${pendingAction.pesees.lots.filter(lotRetenu).map((l) => `${formatNombre(l.quantite ?? 0, 3)} ${l.unite || "kg"}`).join(", ")}. Elle sera refusée tant qu'il existe, et rien ne sera retiré.`
                      : `${pendingAction.pesees.lots.length > 1 ? `${pendingAction.pesees.lots.length} lots en stock seront retirés` : "Un lot en stock sera retiré"} : ${pendingAction.pesees.lots.map((l) => `${formatNombre(l.quantite ?? 0, 3)} ${l.unite || "kg"}`).join(", ")}.`}
                </p>
              )}
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button variant="outline" onClick={() => setPendingAction(null)} disabled={actionLoading}>Conserver</Button>
                <Button variant="destructive" onClick={() => { const p = pendingAction.pesees; if (p && p !== "echec") void annulerRecolte(pendingAction.cultureId, p.vu) }} disabled={actionLoading || !pendingAction.pesees || pendingAction.pesees === "echec"}>
                  {actionLoading && <RefreshCw className="mr-2 h-4 w-4 animate-spin" />}
                  Annuler la récolte
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default function TachesPage() {
  return (
    <Suspense fallback={<Skeleton className="h-screen w-full" />}>
      <TachesContent />
    </Suspense>
  )
}
