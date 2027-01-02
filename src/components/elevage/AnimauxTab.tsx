"use client"

/**
 * Onglet Animaux - Animaux individuels + Lots en sous-onglets
 */

import { lienCarteElevage } from "@/lib/carte/vue-elevage"
import { estAbattable } from "@/lib/elevage/abattage-regles"
import { ListeRepliable } from "@/components/ui/liste-repliable"
import { versChampNombre } from "@/lib/saisie/nombre"
import * as React from "react"
import { useDerniereDemande } from "@/hooks/use-derniere-demande"
import { ChampsEncaissement } from "@/components/comptabilite/ChampsEncaissement"
import { encaissementVenteInitial } from "@/lib/comptabilite/encaissement-vente"
import { urlApercu } from "@/lib/apercu-document"
import { merePresenteALaNaissance } from "@/lib/elevage/sortie-animal"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { updateDashboardSearchParams } from "@/lib/dashboard-navigation"
import {
  Bird,
  Plus,
  Pencil,
  RefreshCw,
  Search,
  Stethoscope,
  Scissors,
  ShoppingCart,
  Skull,
  Trash2,
  Map as MapIcon,
  FileText,
  Archive,
  CheckCircle2,
  RotateCcw,
  MoreHorizontal,
  UserPlus,
} from "lucide-react"

import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { labelStatutAnimal, labelStatutLot } from "@/lib/elevage/labels"
import { sexeAffichable } from "@/lib/elevage/sexe"
import { confirmDialog } from "@/lib/global-dialog"
import { PlaceDansLot } from "@/components/elevage/PlaceDansLot"
import { ComposerLotDialog, type LotAComposer } from "@/components/elevage/ComposerLotDialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table"
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select"
import { SelectNatif } from "@/components/ui/select-natif"
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { DeleteConfirmDialog } from "@/components/ui/delete-confirm-dialog"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cleFiltreEspece, especeBaseId, libelleEspeceAnimale, listEspecesBasePresentes, peuventSeReproduire } from "@/lib/elevage/espece-base"
import { useFiliereSelection, filiereMatch } from "@/lib/elevage/filiere-context"
import { coerceFiliere, type Filiere } from "@/lib/elevage/filiere"
import { capacites } from "@/lib/elevage/filiere-ui"
import { useElevageModes } from "@/hooks/use-elevage-modes"
import { AnimalCombobox } from "./AnimalCombobox"
import { RaceCombobox } from "./RaceCombobox"
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/components/ui/tooltip"
import { useToast } from "@/hooks/use-toast"
import { envoiIncertain, garderSousPortee, STATUTS_SANS_VERDICT } from "@/lib/creation-cliente"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { lireConflitVersion, refusDansDialogue, useVersionFiche } from "@/hooks/use-version-fiche"
import { CODE_FICHE_CHANGEE, avecEtatVu, vueFicheElevage } from "@/lib/api/etat-vu"
import { formatNombre, demainLocalISO, symboleDevise, todayLocalISO } from '@/lib/format-utils'
import { useDevise } from "@/hooks/use-devise"
import { ImportAnimauxCsv } from './ImportAnimauxCsv'
import {
  isValidIdentifiant,
  placeholderIdentifiant,
  type TypeIdentifiant,
} from '@/lib/identification-animal'
import { ChampNombre } from '@/components/ui/champ-decimal'
import { signalerFromagesEcartes } from '@/lib/elevage/signalement-fromages'
import { exigerReponse, LISTE_NON_CHARGEE } from "@/lib/elevage/liste-non-chargee"
import { jourCivilStocke, jourAffiche } from "@/lib/jour-civil"

// ============================================================
// Types
// ============================================================

interface Animal {
  id: number
  lotsQuittes?: number[]
  /** Version de fiche, renvoyée à la modification. */
  version?: number
  identifiant: string | null
  typeIdentifiant: string | null
  nom: string | null
  race: string | null
  raceAnimaleId: string | null
  raceAnimale: { id: string; nom: string } | null
  orientationProduction: string | null
  sexe: string | null
  dateSortie?: string | null
  causeSortie?: string | null
  nExploitationDestination?: string | null
  dateNaissance: string | null
  dateArrivee: string | null
  statut: string
  poidsActuel: number | null
  provenance: string | null
  nExploitationOrigine: string | null
  statutSanitaire: string[]
  statutsSanitairesStructures: Array<{
    id: string
    statut: "indemne" | "en_cours" | "positif" | "inconnu"
    maladie: { id: string; nom: string }
  }>
  prixAchat: number | null
  prixAchatInclusDansLot: boolean
  notes: string | null
  mereId: number | null
  pereId: number | null
  pereIdentifiant: string | null
  mereIdentifiant: string | null
  especeAnimale: {
    id: string
    nom: string
    type: string
    filiere: string | null
    couleur: string | null
    poidsAdulte: number | null
  }
  lot: { id: number; nom: string } | null
  parcelleGeoId: string | null
  _count: {
    productionsOeufs: number
    soins: number
    enfants: number
  }
}

interface Lot {
  /** Version de fiche, renvoyée à la modification. */
  version?: number
  id: number
  nom: string | null
  dateArrivee: string | null
  quantiteInitiale: number
  quantiteActuelle: number
  provenance: string | null
  prixAchatTotal: number | null
  notes: string | null
  statut: string
  dateReforme?: string | null
  nExploitationDestination?: string | null
  parcelleGeo: { id: string; nom: string } | null
  especeAnimale: { id: string; nom: string; type: string; filiere: string | null; couleur: string | null }
  _count: { animaux: number; productionsOeufs: number; soins: number }
  /** Servis par GET /api/elevage/lots (effectif reconstitué). */
  effectifCalcule?: number
  nominatifsActifs?: number
  /** Têtes anonymes présentes : plafond d'un abattage de lot (même valeur que la route). */
  effectifCollectif?: number
}

/** Part collective servie par la route, repli sur le compteur stocké pour un lot non enrichi. */
const partCollectiveLot = (lot: Lot) => lot.effectifCollectif ?? lot.quantiteActuelle

/** Têtes présentes : un lot réformé ou terminé ne garde que ses fiches encore actives. */
const tetesPresentes = (lot: Lot) =>
  lot.statut === "actif" ? lot.effectifCalcule ?? lot.quantiteActuelle : lot.nominatifsActifs ?? 0

interface Parcelle {
  id: string
  nom: string
}

interface EspeceAnimale {
  id: string
  nom: string
  type: string
  production?: string | null
  filiere?: string | null
}

interface RaceAnimaleOption {
  id: string
  nom: string
  especeAnimaleId: string
  origine?: string | null
  aptitudes?: string[]
}

const GRAVITE_SANITAIRE = { positif: 0, en_cours: 1, inconnu: 2, indemne: 3 }
/** « Positif » se lit d'abord : le troisième statut d'un animal est replié. */
const statutsParGravite = (statuts: Animal["statutsSanitairesStructures"] | undefined) =>
  [...(statuts ?? [])].sort((a, b) => GRAVITE_SANITAIRE[a.statut] - GRAVITE_SANITAIRE[b.statut])

const STATUT_COLORS: Record<string, string> = {
  actif: "bg-green-100 text-green-800",
  vendu: "bg-blue-100 text-blue-800",
  abattu: "bg-red-100 text-red-800",
  mort: "bg-slate-100 text-slate-800",
  reforme: "bg-orange-100 text-orange-800",
  termine: "bg-slate-100 text-slate-800",
}

// Ticket cmv9e1u2r — les boutons-icônes des lignes n'avaient aucun nom
// accessible (le tooltip ne nomme pas le bouton) : chaque action porte un
// aria-label qui nomme le geste ET la ligne, sinon « Vendre » répété sur
// toute la table ne dit pas quel animal.
function nomLigneAnimal(animal: Pick<Animal, "id" | "identifiant" | "nom">): string {
  return [animal.identifiant, animal.nom].filter(Boolean).join(" ") || `animal n° ${animal.id}`
}

function nomLigneLot(lot: Pick<Lot, "id" | "nom">): string {
  return lot.nom || `#${lot.id}`
}

// ============================================================
// Composant principal
// ============================================================

/** `year` : année choisie en tête de page, celle du registre d'élevage (FB-BT79N3). */
export function AnimauxTab({ year = new Date().getFullYear() }: { year?: number } = {}) {
  // QA caprin cms1vps0c / cms1vc12t — sous-onglet Animaux/Lots piloté par
  // l'URL (?sub=lots). Lecture DANS un effet (jamais au render, cf. pattern
  // AlimentationTab), avec useSearchParams en dépendance pour resynchroniser
  // à chaque navigation interne (y compris le clic sur l'onglet déjà actif,
  // qui réécrit une URL propre et doit ramener au sous-onglet par défaut).
  const searchParams = useSearchParams()
  const [activeSub, setActiveSub] = React.useState<string>("animaux")
  React.useEffect(() => {
    const sub = searchParams.get("sub")
    setActiveSub(sub === "lots" ? "lots" : "animaux")
  }, [searchParams])

  const handleSubChange = React.useCallback((sub: string) => {
    const nextSub = sub === "lots" ? "lots" : "animaux"
    setActiveSub(nextSub)
    const params = new URLSearchParams(searchParams.toString())
    params.set("tab", "animaux")
    if (nextSub === "lots") params.set("sub", "lots")
    else params.delete("sub")
    // QA cmv2ec55b — router.replace sur la seule query de la page courante est
    // un no-op en production : l'URL gardait /elevage?tab=animaux et F5
    // ramenait sur Animaux. L'API History met l'URL à jour (Next la suit).
    updateDashboardSearchParams(params, "replace")
  }, [searchParams])

  return (
    <Tabs value={activeSub} onValueChange={handleSubChange} className="space-y-4">
      <TabsList className="h-auto flex-wrap">
        <TabsTrigger value="animaux" className="flex items-center gap-1.5">
          <Bird className="h-4 w-4" />
          Animaux
        </TabsTrigger>
        <TabsTrigger value="lots" className="flex items-center gap-1.5">
          <Bird className="h-4 w-4" />
          Lots
        </TabsTrigger>
      </TabsList>

      <TabsContent value="animaux">
        <AnimauxSubTab year={year} />
      </TabsContent>
      <TabsContent value="lots">
        <LotsSubTab />
      </TabsContent>
    </Tabs>
  )
}

// ============================================================
// Animaux individuels
// ============================================================

function AnimauxSubTab({ year }: { year: number }) {
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const { toast } = useToast()
  const searchInputRef = React.useRef<HTMLInputElement>(null)
  const [isLoading, setIsLoading] = React.useState(true)
  const [animaux, setAnimaux] = React.useState<Animal[]>([])
  const [nonCharge, setNonCharge] = React.useState(false)
  const [choixNonLus, setChoixNonLus] = React.useState<string[]>([])
  // Ticket cmud1e386 — tout le cheptel, sorties comprises, pour les
  // sélecteurs de parents : la liste affichée suit le filtre de statut
  // (« actif » par défaut), et une chèvre morte n'y était plus proposable
  // comme mère de ses petits oubliés.
  const [cheptelComplet, setCheptelComplet] = React.useState<Animal[]>([])
  const [especes, setEspeces] = React.useState<EspeceAnimale[]>([])
  const [search, setSearch] = React.useState("")
  const [filterEspece, setFilterEspece] = React.useState<string>("all")
  const filiereSel = useFiliereSelection()
  const { filieres } = useElevageModes()
  const [filterStatut, setFilterStatut] = React.useState<string>("actif")
  const [isDialogOpen, setIsDialogOpen] = React.useState(false)
  const [isSavingAnimal, setIsSavingAnimal] = React.useState(false)
  const [animalSubmitError, setAnimalSubmitError] = React.useState<string | null>(null)
  // QA 2026-05-15 — édition par ligne pour les animaux
  const [editingAnimalId, setEditingAnimalId] = React.useState<number | null>(null)
  // Version de la fiche ouverte en modification ; adoptée après un refus, pour qu'un second envoi impose la saisie.
  const versionAnimalOuvert = React.useRef<number | null>(null)
  // Statut et date de sortie de l'animal édité : la section « Sortie » du
  // formulaire n'apparaît que pour un animal sorti (ou incohérent).
  const [sortieEnEdition, setSortieEnEdition] = React.useState<{ statut: string; dateSortie: string | null } | null>(null)
  const afficherSortie =
    editingAnimalId !== null
    && sortieEnEdition !== null
    && (sortieEnEdition.statut !== "actif" || Boolean(sortieEnEdition.dateSortie))
  // Ticket cmsoexauc — certains identifiants historiques (ex. FR85001 typé
  // « IPG caprin ») ne passent pas la regex actuelle : la fiche devenait non
  // modifiable (bouton « Mettre à jour » désactivé). On mémorise l'identifiant
  // et son type tels que chargés à l'ouverture de l'édition : s'ils sont
  // INCHANGÉS, leur validité ne bloque pas la soumission (on ne re-valide que
  // ce qui est modifié). La validation pleine reste appliquée en création et
  // dès que l'un des deux champs change.
  const [identifiantCharge, setIdentifiantCharge] = React.useState<{ identifiant: string; typeIdentifiant: string } | null>(null)
  const identifiantInchange = React.useCallback(
    (identifiant: string, typeIdentifiant: string | null | undefined) =>
      identifiantCharge !== null &&
      identifiant.trim() === identifiantCharge.identifiant.trim() &&
      (typeIdentifiant ?? "") === identifiantCharge.typeIdentifiant,
    [identifiantCharge],
  )

  const EMPTY_ANIMAL_FORM = {
    especeAnimaleId: "", identifiant: "", typeIdentifiant: "",
    nom: "", raceAnimaleId: "", raceHistorique: "", orientationProduction: "", sexe: "",
    dateNaissance: "", dateArrivee: todayLocalISO(),
    provenance: "", nExploitationOrigine: "",
    causeSortie: "", nExploitationDestination: "",
    statutSanitaire: "",
    prixAchat: "", prixAchatInclusDansLot: false, poidsActuel: "", notes: "",
    mereId: "", pereId: "", pereIdentifiant: "", mereIdentifiant: "",
    lotId: "", parcelleGeoId: "", enPlusDansLot: false,
  }
  const [formData, setFormData] = React.useState(EMPTY_ANIMAL_FORM)
  // Prix déjà compté dans l'achat d'un lot à l'ouverture : il le reste hors du lot, sauf décision contraire.
  const [achatDejaInclus, setAchatDejaInclus] = React.useState(false)
  const [lotDOrigine, setLotDOrigine] = React.useState("")

  React.useEffect(() => {
    const action = new URLSearchParams(window.location.search).get("action")
    if (action !== "rechercher") return
    searchInputRef.current?.focus()
  }, [])

  const resetAnimalForm = () => {
    setEditingAnimalId(null)
    setSortieEnEdition(null)
    setIdentifiantCharge(null)
    setAnimalSubmitError(null)
    // Quand l'atelier courant ne contient qu'une espèce possible, on la
    // pré-sélectionne pour éviter tout choix ambigu ; sinon on laisse le
    // placeholder (le Select ne propose de toute façon que cet atelier).
    const defautEspece =
      especesPourAtelier.length === 1 ? especesPourAtelier[0].id : ""
    setFormData({ ...EMPTY_ANIMAL_FORM, especeAnimaleId: defautEspece })
    setLotDOrigine("")
  }

  const handleEditAnimal = (a: Animal) => {
    setEditingAnimalId(a.id)
    versionAnimalOuvert.current = typeof a.version === "number" ? a.version : null
    setSortieEnEdition({ statut: a.statut, dateSortie: a.dateSortie ?? null })
    setAchatDejaInclus(a.prixAchatInclusDansLot)
    setIdentifiantCharge({ identifiant: a.identifiant ?? "", typeIdentifiant: a.typeIdentifiant ?? "" })
    setFormData({
      especeAnimaleId: a.especeAnimale.id,
      identifiant: a.identifiant ?? "",
      typeIdentifiant: a.typeIdentifiant ?? "",
      nom: a.nom ?? "",
      raceAnimaleId: a.raceAnimaleId ?? (a.race ? "__legacy__" : ""),
      raceHistorique: a.raceAnimaleId ? "" : (a.race ?? ""),
      orientationProduction: a.orientationProduction ?? "",
      // Une valeur héritée non canonique (`'f'`) ne correspondait à aucune
      // option : le champ paraissait vide et l'enregistrement la réécrivait.
      sexe: sexeAffichable(a.sexe),
      dateNaissance: jourCivilStocke(a.dateNaissance) ?? "",
      // Une date d'arrivée absente reste vide en modification : préremplie avec
      // aujourd'hui, le premier enregistrement (d'une note, d'un poids) écrivait
      // une arrivée ce jour-là, donc une entrée au registre et un achat redaté.
      dateArrivee: jourCivilStocke(a.dateArrivee) ?? "",
      provenance: a.provenance ?? "",
      nExploitationOrigine: a.nExploitationOrigine ?? "",
      causeSortie: a.causeSortie ?? "",
      nExploitationDestination: a.nExploitationDestination ?? "",
      statutSanitaire: a.statutSanitaire.join("\n"),
      // QA cmv3ikt5l — 0 € est un prix enregistré (don, animal cédé), distinct
      // d'un prix inconnu : le test de vérité l'affichait vide, et la mise à
      // jour suivante écrasait 0 par null.
      prixAchat: a.prixAchat != null ? a.prixAchat.toString() : "",
      prixAchatInclusDansLot: a.prixAchatInclusDansLot,
      poidsActuel: versChampNombre(a.poidsActuel),
      notes: a.notes ?? "",
      mereId: a.mereId ? String(a.mereId) : "",
      pereId: a.pereId ? String(a.pereId) : "",
      pereIdentifiant: a.pereIdentifiant ?? "",
      mereIdentifiant: a.mereIdentifiant ?? "",
      lotId: a.lot?.id ? String(a.lot.id) : "",
      parcelleGeoId: a.parcelleGeoId ?? "",
      enPlusDansLot: false,
    })
    setLotDOrigine(a.lot?.id ? String(a.lot.id) : "")
    setIsDialogOpen(true)
  }

  // Deep-link ?edit=<id> — QA #10 : le bouton « Modifier » de la fiche
  // individuelle (/elevage/animaux/[id]) renvoie vers
  // /elevage?tab=animaux&edit=<id>. On ouvre le même formulaire d'édition que
  // le pinceau de la ligne, dès que la liste est chargée. Le ref empêche de
  // rouvrir le dialog à chaque refetch.
  const handledEditParamRef = React.useRef(false)
  React.useEffect(() => {
    if (handledEditParamRef.current || isLoading) return
    const editId = new URLSearchParams(window.location.search).get("edit")
    if (!editId) return
    const numId = Number(editId)
    if (Number.isNaN(numId)) return
    handledEditParamRef.current = true
    // Retire le param pour qu'un reload ne rouvre pas le dialog. Par l'API
    // History, que Next synchronise : router.replace sur la seule query est un
    // no-op en production (QA cmv2ec55b).
    const cleanupUrl = () => updateDashboardSearchParams(new URLSearchParams([["tab", "animaux"]]), "replace")
    const target = animaux.find((a) => a.id === numId)
    if (target) {
      handleEditAnimal(target)
      cleanupUrl()
      return
    }
    // Ticket QA cmrz0glc — depuis la fiche, « Modifier » tombait parfois sur une
    // liste vide sans formulaire : l'animal n'est pas dans la liste chargée (filtre
    // statut « actif » qui masque un animal vendu/mort/réformé, ou liste
    // momentanément vide au chargement). On le récupère alors directement pour que
    // le formulaire s'ouvre toujours.
    ;(async () => {
      try {
        const res = await fetch(`/api/elevage/animaux/${numId}`)
        if (!res.ok) throw new Error(res.status === 404 ? "Cet animal n'existe plus." : "Réessayez depuis sa fiche.")
        const { data } = await res.json()
        handleEditAnimal(data)
      } catch (e) {
        toast({ variant: "destructive", title: "La fiche de l'animal n'a pas pu être ouverte", description: e instanceof TypeError ? "Réessayez depuis sa fiche." : (e as Error).message })
      } finally {
        cleanupUrl()
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, animaux])

  // QA Julien 2026-05-15 — Bug #9 : on ne filtre plus serveur sur
  // l'espece+race exacte (Lacaune, Sussex…) mais sur l'espèce de base
  // (Poule, Brebis…), donc on charge la liste sans ce filtre et on
  // filtre côté client dans `filteredAnimaux`. Le filtre statut reste
  // serveur (volume potentiellement gros).
  // Bug feedback testeur 2026-05-26 (cmpm780qz) — Le filtre "espèces" ne
  // listait que celles des animaux nominatifs : un user qui gère tout son
  // troupeau en LOTS (poules, brebis, lapins) ne voyait que Chèvre et
  // Cochon. On fetch aussi les lots actifs pour agréger leurs espèces.
  const [lotsEspeces, setLotsEspeces] = React.useState<Array<{ especeAnimaleId: string; especeNom: string | null }>>([])
  // Lots actifs, pour rattacher un animal à un lot depuis sa fiche. Feedback
  // éleveur 2026-07-21 : il n'existait aucune passerelle animal → lot
  // dans l'UI (ni sur la fiche animal, ni sur la page du lot).
  const [lotsActifs, setLotsActifs] = React.useState<Array<{ id: number; nom: string | null; especeAnimaleId: string; prixAchatTotal: number | null; effectifCollectif?: number }>>([])
  const lotChoisi = lotsActifs.find((l) => String(l.id) === formData.lotId)
  const demandePlaceDansLot = !!lotChoisi && formData.lotId !== lotDOrigine && (lotChoisi.effectifCollectif ?? 0) > 0
  const [races, setRaces] = React.useState<RaceAnimaleOption[]>([])
  // Parcelles géoréférencées, pour situer un animal sur la carte (cartographie
  // élevage 2026-07-21 : rattachement direct animal → parcelle, hors lot).
  const [parcellesList, setParcellesList] = React.useState<Array<{ id: string; nom: string }>>([])
  const derniereDemande = useDerniereDemande()
  const fetchData = React.useCallback(async () => {
    const actuelle = derniereDemande()
    setIsLoading(true)
    try {
      let url = '/api/elevage/animaux?'
      if (filterStatut !== 'all') url += `statut=${filterStatut}&`

      const [animauxRes, especesRes, lotsRes, parcellesRes, racesRes, cheptelRes] = await Promise.all([
        fetch(url),
        fetch('/api/elevage/especes-animales'),
        fetch('/api/elevage/lots'),
        fetch('/api/carte'),
        fetch('/api/elevage/races'),
        filterStatut !== 'all' ? fetch('/api/elevage/animaux') : Promise.resolve(null),
      ])
      if (!actuelle()) return
      setChoixNonLus([...(especesRes.ok ? [] : ["espèces"]), ...(lotsRes.ok ? [] : ["lots"]), ...(parcellesRes.ok ? [] : ["parcelles"]), ...(racesRes.ok ? [] : ["races"])])

      if (animauxRes.ok) {
        const lu = await animauxRes.json()
        if (lu.porteeVente) garderSousPortee('/api/elevage/ventes', lu.porteeVente)
        const liste: Animal[] = lu.data
        if (!actuelle()) return
        setAnimaux(liste)
        if (!cheptelRes) setCheptelComplet(liste)
      }
      if (cheptelRes?.ok) {
        const lu = await cheptelRes.json()
        if (!actuelle()) return
        setCheptelComplet((lu).data)
      }
      if (especesRes.ok) {
        const lu = await especesRes.json()
        if (!actuelle()) return
        setEspeces((lu).data)
      }
      if (lotsRes.ok) {
        const lotsJson = await lotsRes.json()
        if (!actuelle()) return
        const lots: Array<{ id: number; nom: string | null; especeAnimaleId: string; especeAnimale?: { nom: string } | null; statut: string; prixAchatTotal: number | null }> = lotsJson.data ?? []
        const actifs = lots.filter((l) => l.statut === "actif")
        setLotsEspeces(actifs.map((l) => ({ especeAnimaleId: l.especeAnimaleId, especeNom: l.especeAnimale?.nom ?? null })))
        setLotsActifs(actifs.map((l) => ({ id: l.id, nom: l.nom, especeAnimaleId: l.especeAnimaleId, prixAchatTotal: l.prixAchatTotal })))
      }
      if (parcellesRes.ok) {
        const pj = await parcellesRes.json()
        if (!actuelle()) return
        setParcellesList((Array.isArray(pj) ? pj : []).map((p: { id: string; nom: string }) => ({ id: p.id, nom: p.nom })))
      }
      if (racesRes.ok) {
        const lu = await racesRes.json()
        if (!actuelle()) return
        setRaces((lu).data ?? [])
      }
      exigerReponse(animauxRes)
      setNonCharge(false)
    } catch {
      if (!actuelle()) return
      setAnimaux([])
      setNonCharge(true)
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de charger les données" })
    } finally {
      if (actuelle()) setIsLoading(false)
    }
  }, [filterStatut, toast, derniereDemande])

  React.useEffect(() => { fetchData() }, [fetchData])

  // QA cmv3ik186 — un remplissage programmatique (agent, autofill) pose la
  // date dans le DOM sans que React émette onChange ; le re-render suivant
  // (prix, lot) remettait le champ à vide et le filet FormData du submit ne
  // trouvait plus rien : la date de naissance partait à null. L'événement
  // natif input (onInput) et le blur, eux, arrivent toujours : on y recopie
  // la valeur dans l'état (même motif que QA cmsp5gx9u au verger).
  const resynchroniserDate = (champ: "dateNaissance" | "dateArrivee") =>
    (e: React.SyntheticEvent<HTMLInputElement>) => {
      const valeur = e.currentTarget.value
      if (valeur) setFormData((f) => (f[champ] === valeur ? f : { ...f, [champ]: valeur }))
    }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const submittedForm = e.currentTarget
    const submitted = new FormData(submittedForm)
    setAnimalSubmitError(null)
    const identifiantSoumis =
      typeof submitted.get("identifiant") === "string"
        ? String(submitted.get("identifiant")).trim()
        : formData.identifiant
    const typeIdentifiantSoumis =
      (typeof submitted.get("typeIdentifiant") === "string"
        ? String(submitted.get("typeIdentifiant")) || null
        : formData.typeIdentifiant || null) as TypeIdentifiant | null
    // Ticket cmsogkqpf — les input[type=date] étaient contrôlés sans attribut
    // name : une saisie automatisée qui ne déclenche pas onChange partait vide.
    // Même filet FormData que pour identifiant/typeIdentifiant ci-dessus.
    // QA cmsp5hxl8 — le filet était à sens unique : FormData.get() renvoie
    // toujours une chaîne pour un champ présent (vide comprise), donc le DOM
    // gagnait même vide et l'état React n'était jamais consulté. Une date de
    // naissance saisie puis perdue au re-render partait en NULL.
    const dateNaissanceSoumise =
      String(submitted.get("dateNaissance") || "").trim() || formData.dateNaissance
    const dateArriveeSoumise =
      String(submitted.get("dateArrivee") || "").trim() || formData.dateArrivee
    // Le formulaire est en noValidate : sans ce contrôle, une date illisible
    // pour le navigateur (segments incomplets) est avalée en silence.
    for (const [champName, label] of [
      ["dateNaissance", "de naissance"],
      ["dateArrivee", "d'arrivée"],
    ] as const) {
      const champ = submittedForm.elements.namedItem(champName) as HTMLInputElement | null
      if (champ?.validity?.badInput) {
        setAnimalSubmitError(`Date ${label} incomplète : saisissez jj/mm/aaaa ou utilisez le calendrier.`)
        return
      }
    }
    if (!formData.especeAnimaleId) {
      toast({ title: "Sélectionnez une espèce", variant: "destructive" })
      return
    }
    // Ticket cmsoexauc — un identifiant historique invalide mais INCHANGÉ ne
    // bloque pas la mise à jour de la fiche (voir identifiantInchange).
    if (
      !identifiantInchange(identifiantSoumis, typeIdentifiantSoumis) &&
      !isValidIdentifiant(identifiantSoumis, typeIdentifiantSoumis)
    ) {
      const aideIdentifiantSoumis = placeholderIdentifiant(typeIdentifiantSoumis)
      const description = aideIdentifiantSoumis
        ? `Identifiant invalide. Format attendu : ${aideIdentifiantSoumis}`
        : "Identifiant invalide"
      setAnimalSubmitError(description)
      toast({ title: "Identifiant invalide", description, variant: "destructive" })
      return
    }
    // Bug cmp8sagud (Marc 2026-05-16) — Toast générique "Impossible
    // d'enregistrer" sans détail. On récupère désormais le message
    // d'erreur retourné par l'API (zod flatten ou message custom) pour
    // pointer le champ fautif.
    //
    // Bug feedback testeur 2026-05-26 (cmplohpya) — Sérialisation : les
    // champs numériques (prixAchat, poidsActuel) étaient envoyés en
    // string et rejetés par Zod, et typeIdentifiant="" ne match aucun
    // enum. On nettoie le payload avant envoi.
    setIsSavingAnimal(true)
    setAnimalSubmitError(null)
    try {
      const isEdit = editingAnimalId !== null
      const toNum = (v: string): number | null => {
        if (v === "" || v === null || v === undefined) return null
        const n = parseFloat(v)
        return Number.isNaN(n) ? null : n
      }
      const cleaned = {
        ...formData,
        typeIdentifiant: typeIdentifiantSoumis,
        identifiant: identifiantSoumis || null,
        // Bug testeur 2026-05-31 — on n'envoie plus de chaînes vides : un champ
        // texte vide est explicitement `null` (évite de stocker race='' qui
        // était lue comme « race non renseignée » alors que la saisie pouvait
        // être perdue en amont).
        raceAnimaleId: formData.raceAnimaleId === "__legacy__" ? undefined : (formData.raceAnimaleId || null),
        orientationProduction: formData.orientationProduction || null,
        sexe: formData.sexe || null,
        provenance: formData.provenance || null,
        nExploitationOrigine: formData.nExploitationOrigine || null,
        // Champs de sortie : édités seulement sur un animal sorti (section
        // « Sortie ») ; jamais envoyés à la création.
        causeSortie: afficherSortie ? formData.causeSortie.trim() || null : undefined,
        nExploitationDestination: afficherSortie ? formData.nExploitationDestination.trim() || null : undefined,
        statutSanitaire: formData.statutSanitaire
          .split(/[\n,;]+/)
          .map((value) => value.trim())
          .filter(Boolean),
        prixAchat: toNum(formData.prixAchat as unknown as string),
        // Sans prix, ou sans lot, la case « inclus dans le lot » n'est plus à
        // l'écran : sa valeur cochée partait quand même, et le serveur refusait
        // l'animal sans que rien ne permette de la décocher.
        prixAchatInclusDansLot:
          (formData.lotId || achatDejaInclus) && (toNum(formData.prixAchat as unknown as string) ?? 0) > 0
            ? formData.prixAchatInclusDansLot
            : false,
        poidsActuel: toNum(formData.poidsActuel as unknown as string),
        dateNaissance: dateNaissanceSoumise || null,
        dateArrivee: dateArriveeSoumise,
        lotId: formData.lotId ? parseInt(formData.lotId) : null,
        enPlusDansLot: demandePlaceDansLot ? formData.enPlusDansLot : undefined,
        parcelleGeoId: formData.parcelleGeoId || null,
        mereId: formData.mereId ? parseInt(formData.mereId) : null,
        pereId: formData.pereId ? parseInt(formData.pereId) : null,
        pereIdentifiant: formData.pereIdentifiant || null,
        mereIdentifiant: formData.mereIdentifiant || null,
      }
      // Bug testeur 2026-05-31 — un nouvel animal est TOUJOURS créé actif. On
      // force le statut côté payload de création pour qu'aucune valeur résiduelle
      // ne puisse le faire naître « mort ». L'édition ne touche pas au statut ici
      // (géré par les actions dédiées vente/abattage/décès).
      const body = isEdit
        ? { id: editingAnimalId, ...cleaned, ...(versionAnimalOuvert.current !== null ? { versionLue: versionAnimalOuvert.current } : {}) }
        : { ...cleaned, statut: 'actif' }
      const envoyer = (corps: object) => fetch('/api/elevage/animaux', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corps),
      })
      let response = await envoyer(body)
      // Fiche modifiée ailleurs : la saisie reste ouverte, un second « Enregistrer » l'impose.
      const conflitVersion = isEdit ? await lireConflitVersion(response) : null
      if (conflitVersion) {
        versionAnimalOuvert.current = conflitVersion.versionActuelle
        // La liste est relue : fermer ce dialogue montre bien la fiche à jour.
        fetchData()
        throw new Error(`${conflitVersion.message} Enregistrez de nouveau pour imposer votre saisie, ou fermez pour voir la fiche à jour.`)
      }
      let refusDoublon: { code?: string; error?: string } | null = null
      if (response.status === 409) {
        refusDoublon = await response.clone().json().catch(() => null)
        // Identifiant officiel déjà porté par une autre fiche : on le dit, et
        // l'éleveur confirme s'il s'agit bien d'un second animal.
        if (refusDoublon?.code === 'IDENTIFIANT_DEJA_UTILISE') {
          if (!window.confirm(`${refusDoublon.error} Créer quand même une seconde fiche avec cet identifiant ?`)) {
            setAnimalSubmitError(refusDoublon.error ?? "Identifiant déjà utilisé")
            return
          }
          response = await envoyer({ ...body, confirmerDoublonIdentifiant: true })
        }
      }
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}))
        const fieldErrors = payload?.details?.fieldErrors as Record<string, string[]> | undefined
        const firstField = fieldErrors ? Object.entries(fieldErrors).find(([, v]) => v.length > 0) : null
        // QA cmsw8xwgi — replier aussi sur formErrors (refine zod sans path),
        // sinon le message dégénérait en « Impossible d'enregistrer ».
        const formErrors = payload?.details?.formErrors as string[] | undefined
        const description = firstField
          ? `${firstField[0]} : ${firstField[1][0]}`
          : formErrors?.[0] || payload?.error || "Impossible d'enregistrer"
        throw new Error(description)
      }
      const payload = await response.json().catch(() => ({}))
      // Un seul message tient à l'écran : le second remplaçait « Animal créé ».
      toast(!isEdit && payload?.warning
        ? { variant: "destructive", title: "Animal créé, prérequis réglementaire à compléter", description: payload.warning, duration: 30_000 }
        : { title: isEdit ? "Animal mis à jour" : "Animal créé" })
      setIsDialogOpen(false)
      resetAnimalForm()
      fetchData()
      signalerFromagesEcartes(payload)
    } catch (err) {
      const description = err instanceof Error ? err.message : "Impossible d'enregistrer"
      setAnimalSubmitError(description)
      toast({
        variant: "destructive",
        title: "Erreur",
        description,
      })
    } finally {
      setIsSavingAnimal(false)
    }
  }

  const [animalToDelete, setAnimalToDelete] = React.useState<Animal | null>(null)

  const handleDelete = (animal: Animal) => {
    setAnimalToDelete(animal)
  }

  const confirmDelete = async () => {
    if (!animalToDelete) return
    try {
      // L'état de la fiche affichée part avec la demande : corrigée depuis sur un autre poste, elle reste.
      const res = await fetch(avecEtatVu(`/api/elevage/animaux/${animalToDelete.id}`, vueFicheElevage(animalToDelete)), { method: 'DELETE' })
      if (res.ok) {
        toast({ title: "Animal supprimé" })
        fetchData()
      } else {
        const p = await res.json().catch(() => null)
        const changee = p?.code === CODE_FICHE_CHANGEE
        if (changee) fetchData()
        toast({ variant: "destructive", title: changee ? "Animal modifié ailleurs" : "Erreur", description: p?.error || "Impossible de supprimer l'animal" })
      }
    } catch {
      toast({ variant: "destructive", title: "Erreur" })
    }
  }

  // --- Dialogs abattage / vente / mort ---
  const [abattageDialog, setAbattageDialog] = React.useState<Animal | null>(null)
  // Une sortie déclarée repart toujours d'un formulaire neuf : la saisie annulée
  // sur un animal ne passe jamais sur un autre (revue du 2026-12-27).
  const nouvelAbattage = (animal?: Animal) => ({
    date: todayLocalISO(),
    poidsVif: animal?.poidsActuel?.toString() || "", poidsCarcasse: "", destination: "auto_consommation", prixVente: "", lieu: "", notes: "",
    nEtablissementDestination: "",
  })
  const [abattageForm, setAbattageForm] = React.useState(() => nouvelAbattage())
  const [isSavingAbattage, setIsSavingAbattage] = React.useState(false)

  const [venteDialog, setVenteDialog] = React.useState<Animal | null>(null)
  const nouvelleVente = () => ({
    date: todayLocalISO(),
    prixUnitaire: "", client: "", description: "", notes: "", nExploitationDestination: "",
    ...encaissementVenteInitial(),
  })
  const [venteForm, setVenteForm] = React.useState(nouvelleVente)
  const [isSavingVente, setIsSavingVente] = React.useState(false)

  const [mortDialog, setMortDialog] = React.useState<Animal | null>(null)
  const nouvelleMort = () => ({ date: todayLocalISO(), cause: "", notes: "" })
  const [mortForm, setMortForm] = React.useState(nouvelleMort)
  const [isSavingMort, setIsSavingMort] = React.useState(false)

  const motifRefus = async (res: Response, defaut: string): Promise<string> => {
    const corps = await res.json().catch(() => null) as { error?: string } | null
    return corps?.error || defaut
  }

  const handleAbattageSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSavingAbattage) return
    if (!abattageDialog) return
    setIsSavingAbattage(true)
    try {
      const res = await fetch('/api/elevage/abattages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          animalId: abattageDialog.id,
          date: abattageForm.date,
          quantite: 1,
          poidsVif: abattageForm.poidsVif ? parseFloat(abattageForm.poidsVif) : null,
          poidsCarcasse: abattageForm.poidsCarcasse ? parseFloat(abattageForm.poidsCarcasse) : null,
          destination: abattageForm.destination,
          prixVente: abattageForm.prixVente ? parseFloat(abattageForm.prixVente) : null,
          lieu: abattageForm.lieu || null,
          nEtablissementDestination: abattageForm.nEtablissementDestination.trim() || null,
          notes: abattageForm.notes || null,
        }),
      })
      // Le refus du serveur se lit : un abattage pendant un délai d'attente
      // viande nomme le traitement et la date à attendre.
      if (!res.ok) throw new Error(await motifRefus(res, "Impossible d'enregistrer l'abattage"))
      toast({ title: "Abattage enregistré", description: `${abattageDialog.nom || abattageDialog.identifiant || ''} marqué comme abattu` })
      setAbattageDialog(null)
      fetchData()
    } catch (e) {
      toast({ variant: "destructive", title: "Abattage non enregistré", description: e instanceof Error ? e.message : "Impossible d'enregistrer l'abattage" })
    } finally {
      setIsSavingAbattage(false)
    }
  }

  const handleVenteSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSavingVente) return
    if (!venteDialog) return
    if (!venteForm.prixUnitaire) {
      toast({ title: "Renseignez le prix de vente", variant: "destructive" })
      return
    }
    setIsSavingVente(true)
    try {
      // Créer la vente
      const venteRes = await fetch('/api/elevage/ventes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          animalId: venteDialog.id, // requis par l'API pour type=animal_vivant (sinon 400)
          date: venteForm.date,
          type: "animal_vivant",
          description: venteForm.description || `${venteDialog.nom || venteDialog.identifiant || ''} (${venteDialog.especeAnimale.nom})`,
          quantite: 1,
          unite: "unite",
          prixUnitaire: venteForm.prixUnitaire ? parseFloat(venteForm.prixUnitaire) : 0,
          client: venteForm.client || null,
          paye: venteForm.paye,
          modeReglement: venteForm.modeReglement || null,
          notes: venteForm.notes || null,
          // N° de l'exploitation de l'acheteur, exigé pour déclarer la sortie :
          // la vente l'écrit sur la fiche avec le statut « vendu » et la date de
          // sortie, dans sa transaction. Un second appel le posait après coup,
          // sans lire sa réponse : en cas d'échec le numéro était perdu.
          nExploitationDestination: venteForm.nExploitationDestination.trim() || null,
        }),
      })
      // Une passerelle qui répond à la place du serveur ne dit pas si la vente est enregistrée.
      if (STATUTS_SANS_VERDICT.includes(venteRes.status)) throw new TypeError("Réponse de passerelle")
      if (!venteRes.ok) throw new Error(await motifRefus(venteRes, "Impossible d'enregistrer la vente"))
      toast({ title: "Vente enregistrée", description: `${venteDialog.nom || venteDialog.identifiant || ''} marque comme vendu` })
      setVenteDialog(null)
      setVenteForm(nouvelleVente())
      fetchData()
    } catch (e) {
      // Réponse non reçue : la vente est peut-être enregistrée. La liste se relit derrière la saisie.
      const sansReponse = envoiIncertain(e)
      toast({
        variant: "destructive",
        title: sansReponse ? "Réponse non reçue" : "Vente non enregistrée",
        description: sansReponse
          ? "La vente est peut-être enregistrée : la liste se relit, vérifiez-la avant de recommencer. Un nouvel essai avec les mêmes valeurs ne sera pas compté deux fois sans vous le demander."
          : e instanceof Error ? e.message : "Impossible d'enregistrer la vente",
        ...(sansReponse ? { duration: 30_000 } : {}),
      })
      if (sansReponse) fetchData()
    } finally {
      setIsSavingVente(false)
    }
  }

  const handleMortSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSavingMort) return
    if (!mortDialog) return
    setIsSavingMort(true)
    try {
      // Ticket cmsoggk23 — la note du dialog décès n'était jamais transmise
      // (perdue). Le PATCH écrase le champ notes tel quel (pas de merge côté
      // serveur) : on APPEND donc à la note existante de l'animal, avec un
      // préfixe daté, sans jamais écraser ce qui était déjà saisi.
      // Seule la ligne du décès part : le serveur l'ajoute à la note relue sous
      // verrou, sans réécrire une note modifiée ailleurs entre-temps (D279).
      const noteDeces = mortForm.notes.trim()
      const noteSortie = noteDeces
        ? `Décès ${mortForm.date.split('-').reverse().join('/')} (${mortForm.cause || 'Mort'}) : ${noteDeces}`
        : undefined
      const res = await fetch(`/api/elevage/animaux/${mortDialog.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          statut: 'mort',
          // L'état affiché à l'ouverture : vendu ou mort ailleurs depuis, l'animal garde cette sortie (QA-160).
          statutLu: mortDialog.statut,
          dateSortie: mortForm.date,
          causeSortie: mortForm.cause || 'Mort',
          ...(noteSortie !== undefined ? { noteSortie } : {}),
        }),
      })
      if (!res.ok) {
        // Déjà sorti : la liste se relit derrière la fenêtre, qui garde la saisie.
        if (res.status === 409) fetchData()
        throw new Error(await motifRefus(res, "Impossible d'enregistrer le décès"))
      }
      toast({ title: "Décès enregistré", description: `${mortDialog.nom || mortDialog.identifiant || ''} marqué comme mort` })
      setMortDialog(null)
      setMortForm({ date: todayLocalISO(), cause: "", notes: "" })
      fetchData()
    } catch (e) {
      toast({ variant: "destructive", title: "Décès non enregistré", description: e instanceof Error ? e.message : "Impossible d'enregistrer le décès" })
    } finally {
      setIsSavingMort(false)
    }
  }

  // QA Julien 2026-05-15 — Bug #9 : on dérive l'espèce de base
  // (Poule, Brebis…) depuis l'id de l'espèce animale et on filtre
  // côté client. Liste des espèces présentes calculée sur l'ensemble
  // chargé (avant filtre espèce) → dropdown stable.
  const especesPresentes = React.useMemo(
    () =>
      listEspecesBasePresentes([
        ...animaux.map((a) => ({ especeAnimaleId: a.especeAnimale.id, especeNom: a.especeAnimale.nom })),
        ...lotsEspeces,
      ]),
    [animaux, lotsEspeces]
  )

  // Phase 0 modes d'élevage — le référentiel contient désormais les espèces
  // compagnie/équin/NAC (chien, cheval, pogona…). Un compte de rente qui n'a
  // coché aucun mode ne doit pas les voir dans « Profil animal ». On conserve
  // l'espèce déjà rattachée à l'animal en cours d'édition, sinon le Select
  // s'afficherait vide sur une fiche existante (mode désactivé = masquer, pas
  // casser). cf. docs/elevage-modes-phase0-spec.md §7
  // Espèces proposées dans le formulaire : filières actives ET restreintes à
  // l'atelier sélectionné (Cheptel / Chiens & chats / Équins / NAC). Sans ce
  // second filtre, « Ajouter » depuis l'atelier « Chiens & chats » proposait
  // encore les brebis, donnant l'impression d'ajouter un animal de cheptel
  // (feedback Guillaume 2026-07-25).
  const especesPourAtelier = React.useMemo(
    () =>
      especes.filter(
        (e) =>
          filieres.includes(coerceFiliere(e.filiere) as Filiere) &&
          filiereMatch(filiereSel, e.filiere)
      ),
    [especes, filieres, filiereSel]
  )
  // On garde en plus l'espèce de l'animal en cours d'édition, même hors atelier
  // courant, pour ne pas vider le Select d'une fiche existante.
  const especesProposables = React.useMemo(() => {
    if (
      formData.especeAnimaleId &&
      !especesPourAtelier.some((e) => e.id === formData.especeAnimaleId)
    ) {
      const courante = especes.find((e) => e.id === formData.especeAnimaleId)
      if (courante) return [...especesPourAtelier, courante]
    }
    return especesPourAtelier
  }, [especesPourAtelier, especes, formData.especeAnimaleId])

  const racesDeLEspece = React.useMemo(
    () => races.filter((race) => race.especeAnimaleId === formData.especeAnimaleId),
    [races, formData.especeAnimaleId]
  )

  // Bug feedback testeur 2026-05-26 (cmplpajvb) — la recherche était
  // sensible aux diacritiques : "bergere" sans accent → 0 résultat. On
  // normalise désormais en NFD + retrait des marques diacritiques pour
  // que "bergere"/"BERGÈRE"/"Bergère" matchent indifféremment.
  const normaliseRecherche = (s: string | null | undefined): string =>
    (s ?? "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")

  const filteredAnimaux = animaux.filter(a => {
    if (!filiereMatch(filiereSel, a.especeAnimale.filiere)) return false
    if (filterEspece !== 'all' && cleFiltreEspece(a.especeAnimale.id) !== filterEspece) {
      return false
    }
    if (!search) return true
    const s = normaliseRecherche(search)
    return (
      normaliseRecherche(a.nom).includes(s) ||
      normaliseRecherche(a.identifiant).includes(s) ||
      normaliseRecherche(a.race).includes(s) ||
      normaliseRecherche(a.especeAnimale.nom).includes(s)
    )
  })

  const typeIdentifiant = (formData.typeIdentifiant || null) as TypeIdentifiant | null
  // Ticket cmsoexauc — en édition, un identifiant historique hors format mais
  // inchangé ne doit pas désactiver « Mettre à jour » ni s'afficher en erreur.
  const identifiantValide =
    identifiantInchange(formData.identifiant, formData.typeIdentifiant) ||
    isValidIdentifiant(formData.identifiant, typeIdentifiant)
  const aideIdentifiant = placeholderIdentifiant(typeIdentifiant)

  // Ticket cmsoevxrj — les combobox père/mère proposaient des animaux créant
  // un cycle généalogique (rejetés ensuite en 400 par l'API). On exclut des
  // candidats l'animal édité lui-même et ses descendants connus : tout animal
  // dont pereId/mereId pointe — directement ou transitivement — vers lui,
  // calculé sur la liste déjà chargée côté client.
  const exclusParenteEdition = React.useMemo(() => {
    const exclus = new Set<number>()
    if (editingAnimalId === null) return exclus
    const enfantsParParent = new Map<number, number[]>()
    for (const a of cheptelComplet) {
      for (const parentId of [a.pereId, a.mereId]) {
        if (parentId == null) continue
        const liste = enfantsParParent.get(parentId)
        if (liste) liste.push(a.id)
        else enfantsParParent.set(parentId, [a.id])
      }
    }
    const aVisiter = [editingAnimalId]
    while (aVisiter.length > 0) {
      const courant = aVisiter.pop() as number
      if (exclus.has(courant)) continue
      exclus.add(courant)
      for (const enfant of enfantsParParent.get(courant) ?? []) aVisiter.push(enfant)
    }
    return exclus
  }, [cheptelComplet, editingAnimalId])

  // Filière de l'espèce choisie dans le formulaire (fallback : atelier courant).
  // Pilote le vocabulaire et les champs affichés : un chien/chat n'a ni « N°
  // exploitation », ni « orientation de production », ni boucle IPG (feedback
  // Guillaume 2026-07-25). cf. docs/elevage-modes-phase0-spec.md
  const filiereForm: Filiere | null = React.useMemo(() => {
    const e = especes.find((x) => x.id === formData.especeAnimaleId)
    if (e) return coerceFiliere(e.filiere) as Filiere
    return filiereSel !== "toutes" ? (filiereSel as Filiere) : null
  }, [especes, formData.especeAnimaleId, filiereSel])
  const estRente = filiereForm === null || filiereForm === "rente"
  const estCompagnie = filiereForm === "compagnie"

  return (
    <div className="space-y-4">
      {/* Filtres */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            ref={searchInputRef}
            placeholder="Rechercher..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 w-[200px]"
          />
        </div>
        {/* QA Julien 2026-05-15 — Bug #9 : on liste les espèces de
            base réellement présentes (Poule/Brebis/Chèvre/Cochon/Vache)
            au lieu de tout le référentiel races. */}
        <Select value={filterEspece} onValueChange={setFilterEspece}>
          <SelectTrigger className="w-[180px]">
            <SelectValue placeholder="Espèce" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Toutes les espèces</SelectItem>
            {especesPresentes.map(e => (
              <SelectItem key={e.id} value={e.id}>{e.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filterStatut} onValueChange={setFilterStatut}>
          <SelectTrigger className="w-[150px]">
            <SelectValue placeholder="Statut" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous statuts</SelectItem>
            <SelectItem value="actif">Actifs</SelectItem>
            <SelectItem value="vendu">Vendus</SelectItem>
            <SelectItem value="abattu">Abattus</SelectItem>
            <SelectItem value="mort">Morts</SelectItem>
          </SelectContent>
        </Select>
        <div className="text-sm text-muted-foreground ml-auto">
          {nonCharge ? "Cheptel non lu" : `${filteredAnimaux.length} animal(aux)`}
        </div>
        <Button asChild variant="outline" size="sm"><Link href="/elevage/inventaire"><Archive className="h-4 w-4 mr-1" />Inventaire</Link></Button>
        <a
          href={urlApercu(
            `/api/elevage/registre-elevage?year=${year}`,
            `Registre d'élevage ${year}`,
          )}
          target="_blank"
          rel="noreferrer"
        >
          <Button variant="outline" size="sm" title={`Registre d'élevage ${year} en PDF (arrêté 5 juin 2000)`}>
            <FileText className="h-4 w-4 mr-1" />
            Registre {year}
          </Button>
        </a>
        <Button variant="outline" size="sm" onClick={fetchData} aria-label="Actualiser" title="Actualiser">
          <RefreshCw className="h-4 w-4" />
        </Button>
        <ImportAnimauxCsv
          especes={especes}
          animauxExistants={animaux.map((animal) => ({ id: animal.id, identifiant: animal.identifiant }))}
          onImported={fetchData}
        />
        <Dialog open={isDialogOpen} onOpenChange={(open) => { setIsDialogOpen(open); if (!open) resetAnimalForm() }}>
          <DialogTrigger asChild>
            {/* Cause racine bug « animal créé corrompu » (#54 Étoile) : le bouton
                ne remettait que editingAnimalId à null, PAS formData → un état
                résiduel d'une édition précédente (animal mort, autre espèce,
                identifiant déjà pris) était soumis tel quel à la création. On
                réinitialise désormais TOUT le formulaire à l'ouverture. */}
            <Button size="sm" onClick={() => resetAnimalForm()}>
              <Plus className="h-4 w-4 mr-1" />
              Ajouter
            </Button>
          </DialogTrigger>
          <DialogContent className="w-[calc(100%-2rem)] max-h-[calc(100dvh-2rem)] max-w-md overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editingAnimalId ? "Modifier l'animal" : "Nouvel animal"}</DialogTitle>
              <DialogDescription>{editingAnimalId ? `Édition de l'animal #${editingAnimalId}` : "Ajouter un animal individuel"}</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} noValidate onChange={() => setAnimalSubmitError(null)} className="space-y-4">
              <ListesNonLues listes={{ nonLues: choixNonLus, enCours: isLoading, reessayer: () => void fetchData() }} suite="" />
              <div className="space-y-2">
                <Label>Profil d&apos;élevage *</Label>
                <Select
                  value={formData.especeAnimaleId}
                  onValueChange={(v) => {
                    // Mère, père et lot sont proposés par espèce : d'une autre espèce que le
                    // nouveau profil, ils ne sont plus affichés mais partaient encore.
                    const garder = (id: string, espece?: string) => (espece && especeBaseId(espece) !== especeBaseId(v) ? "" : id)
                    const garderParent = (id: string) => (peuventSeReproduire(especeDe(id), v) ? id : "")
                    const especeDe = (id: string) => cheptelComplet.find((a) => String(a.id) === id)?.especeAnimale.id
                    setFormData(f => ({
                      ...f, especeAnimaleId: v, raceAnimaleId: "",
                      mereId: garderParent(f.mereId),
                      pereId: garderParent(f.pereId),
                      lotId: garder(f.lotId, lotsActifs.find((l) => String(l.id) === f.lotId)?.especeAnimaleId),
                    }))
                  }}
                >
                  <SelectTrigger><SelectValue placeholder="— Sélectionner une espèce —" /></SelectTrigger>
                  <SelectContent>
                    {especesProposables.map(e => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.nom}
                      </SelectItem>
                    ))}
                    {/* QA caprin cms1vdadf — garder visible la sélection courante
                        même si la liste rechargée ne la contient pas/plus (sinon
                        Radix retombe sur le placeholder, state pourtant intact). */}
                    {formData.especeAnimaleId && !especesProposables.some(e => e.id === formData.especeAnimaleId) && (
                      <SelectItem value={formData.especeAnimaleId}>
                        {especes.find(e => e.id === formData.especeAnimaleId)?.nom ?? formData.especeAnimaleId}
                      </SelectItem>
                    )}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Ce profil associe l&apos;espèce biologique et l&apos;orientation de production. La race est renseignée séparément.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-2 sm:col-span-2">
                  <Label>Identifiant principal</Label>
                  <Input
                    name="identifiant"
                    value={formData.identifiant}
                    onChange={(e) => setFormData(f => ({ ...f, identifiant: e.target.value }))}
                    placeholder={aideIdentifiant || (estRente ? "BDNI/IPG/SIRE..." : estCompagnie ? "N° de puce (I-CAD) / tatouage" : "N° de puce / SIRE...")}
                    aria-invalid={!identifiantValide}
                    className={!identifiantValide ? "border-red-500 focus-visible:ring-red-500" : undefined}
                  />
                  {aideIdentifiant && (
                    <p className={`text-xs ${identifiantValide ? "text-muted-foreground" : "text-red-600"}`}>
                      {identifiantValide ? `Format attendu : ${aideIdentifiant}` : `Format invalide. Attendu : ${aideIdentifiant}`}
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label>Type</Label>
                  <select name="typeIdentifiant" className="w-full h-10 rounded-md border border-slate-300 px-2 bg-white text-sm" value={formData.typeIdentifiant} onChange={(e) => setFormData(f => ({ ...f, typeIdentifiant: e.target.value }))}>
                    <option value="">— Non typé —</option>
                    <option value="BDNI bovin">BDNI bovin</option>
                    <option value="IPG ovin">IPG ovin</option>
                    <option value="IPG caprin">IPG caprin</option>
                    <option value="IPG porcin">IPG porcin</option>
                    <option value="SIRE équin">SIRE équin</option>
                    <option value="Bague volière">Bague volière</option>
                    <option value="Boucle aux.">Boucle aux.</option>
                    <option value="Puce RFID">Puce RFID</option>
                    <option value="Auxiliaire éleveur">Auxiliaire éleveur</option>
                  </select>
                </div>
              </div>
              <div className={`grid gap-4 ${estRente ? "grid-cols-2" : "grid-cols-1"}`}>
                <div className="space-y-2">
                  <Label>Nom (usuel)</Label>
                  <Input value={formData.nom} onChange={(e) => setFormData(f => ({ ...f, nom: e.target.value }))} />
                </div>
                {estRente && (
                  <div className="space-y-2">
                    <Label>N° exploitation origine</Label>
                    <Input value={formData.nExploitationOrigine} onChange={(e) => setFormData(f => ({ ...f, nExploitationOrigine: e.target.value }))} placeholder="(optionnel)" />
                  </div>
                )}
              </div>
              <div className={`grid gap-4 ${estRente ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"}`}>
                {estRente && (
                  <div className="space-y-2">
                    <Label>Orientation de production</Label>
                    <Select value={formData.orientationProduction || "__none__"} onValueChange={(v) => setFormData(f => ({ ...f, orientationProduction: v === "__none__" ? "" : v }))}>
                      <SelectTrigger><SelectValue placeholder="À renseigner" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">À ressaisir / non renseignée</SelectItem>
                        <SelectItem value="lait">Lait</SelectItem><SelectItem value="viande">Viande</SelectItem>
                        <SelectItem value="laine">Laine</SelectItem><SelectItem value="mixte">Mixte</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <div className="space-y-2">
                  <Label>Race</Label>
                  {/* Référentiel enrichi (92 races canines, 52 félines…) : sélecteur
                      recherchable plutôt qu'une liste déroulante à faire défiler. */}
                  <RaceCombobox
                    races={racesDeLEspece}
                    value={formData.raceAnimaleId}
                    onChange={(id) => setFormData(f => ({ ...f, raceAnimaleId: id }))}
                    raceHistorique={formData.raceHistorique}
                    disabled={!formData.especeAnimaleId}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Sexe</Label>
                  <Select value={formData.sexe} onValueChange={(v) => setFormData(f => ({ ...f, sexe: v }))}>
                    <SelectTrigger><SelectValue placeholder="..." /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="femelle">Femelle</SelectItem>
                      <SelectItem value="male">Mâle</SelectItem>
                      <SelectItem value="inconnu">Inconnu</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Date de naissance</Label>
                  {/* Ticket cmsogkqpf — name requis pour la relecture FormData de
                      secours au submit (saisie automatisée sans onChange).
                      QA cmv3ik186 — onInput/onBlur : voir resynchroniserDate. */}
                  <Input type="date" name="dateNaissance" min="1990-01-01" max={todayLocalISO()} value={formData.dateNaissance} onChange={(e) => setFormData(f => ({ ...f, dateNaissance: e.target.value }))} onInput={resynchroniserDate("dateNaissance")} onBlur={resynchroniserDate("dateNaissance")} />
                </div>
                <div className="space-y-2">
                  <Label>Date d&apos;arrivée</Label>
                  <Input type="date" name="dateArrivee" required={editingAnimalId === null} min="1990-01-01" max={todayLocalISO()} value={formData.dateArrivee} onChange={(e) => setFormData(f => ({ ...f, dateArrivee: e.target.value }))} onInput={resynchroniserDate("dateArrivee")} onBlur={resynchroniserDate("dateArrivee")} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="animal-prix-achat">Prix achat</Label>
                  <ChampNombre
                    id="animal-prix-achat"
                    min="0"
                    step="0.01"
                    value={formData.prixAchat}
                    onChange={(e) => {
                      const v = e.target.value
                      // Prix remis à 0/vide ⇒ « inclus dans le lot » n'a plus de sens
                      // et sa case disparaît : on le décoche pour ne pas envoyer une
                      // valeur résiduelle que l'API refuse (400 insoluble).
                      // QA cmsw8xwgi — prix saisi alors qu'un lot porteur d'un
                      // prix est déjà sélectionné : pré-cocher la ventilation.
                      const prixPositif = parseFloat(v) > 0
                      const lotSelectionne = lotsActifs.find((l) => String(l.id) === formData.lotId)
                      const lotPorteAchat = Number(lotSelectionne?.prixAchatTotal || 0) > 0
                      setFormData(f => ({
                        ...f,
                        prixAchat: v,
                        prixAchatInclusDansLot: prixPositif
                          ? (lotPorteAchat ? true : f.prixAchatInclusDansLot)
                          : false,
                      }))
                    }}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="animal-poids">Poids (kg)</Label>
                  <ChampNombre id="animal-poids" step="0.1" value={formData.poidsActuel} onChange={(e) => setFormData(f => ({ ...f, poidsActuel: e.target.value }))} />
                </div>
              </div>
              <div className="space-y-3 rounded-md border p-3">
                <div>
                  <Label>Génétique / filiation</Label>
                  <p className="text-xs text-muted-foreground">À renseigner aussi lors d’un achat si les parents sont connus.</p>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>{estRente ? "Mère dans le cheptel" : "Mère (dans l’élevage)"}</Label>
                    {/* QA cmsqmp5ep — comparer l'ESPÈCE DE BASE, comme le
                        sélecteur de lot ci-dessous : l'égalité stricte d'id de
                        PROFIL (brebis_lacaune ≠ brebis) vidait la liste et
                        rendait toute généalogie impossible, alors que le
                        formulaire de naissance, sans ce filtre, listait bien
                        les mêmes animaux. */}
                    <AnimalCombobox
                      animaux={cheptelComplet.filter(a => !exclusParenteEdition.has(a.id) && a.sexe === "femelle" && peuventSeReproduire(a.especeAnimale.id, formData.especeAnimaleId) && (String(a.id) === formData.mereId || merePresenteALaNaissance(a, formData.dateNaissance || null)))}
                      value={formData.mereId}
                      onChange={(v) => setFormData(f => ({ ...f, mereId: v }))}
                      emptyLabel="Non renseignée"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>{estRente ? "Père dans le cheptel" : "Père (dans l’élevage)"}</Label>
                    <AnimalCombobox
                      animaux={cheptelComplet.filter(a => !exclusParenteEdition.has(a.id) && a.sexe === "male" && peuventSeReproduire(a.especeAnimale.id, formData.especeAnimaleId))}
                      value={formData.pereId}
                      onChange={(v) => setFormData(f => ({ ...f, pereId: v }))}
                      emptyLabel="Non renseigné"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2"><Label>Mère externe</Label><Input value={formData.mereIdentifiant} onChange={(e) => setFormData(f => ({ ...f, mereIdentifiant: e.target.value }))} placeholder={estRente ? "N° de boucle (mère décédée, autre élevage…)" : "N° LOF / puce, nom (autre élevage…)"} /></div>
                  <div className="space-y-2"><Label>Père externe / référence génétique</Label><Input value={formData.pereIdentifiant} onChange={(e) => setFormData(f => ({ ...f, pereIdentifiant: e.target.value }))} placeholder={estRente ? "N° de boucle, nom, centre d’insémination…" : estCompagnie ? "N° LOF, nom de l’étalon…" : "N° de puce, nom, saillie externe…"} /></div>
                </div>
              </div>
              {/* Feedback éleveur 2026-07-21 — rattachement de l'animal à un lot
                  directement depuis sa fiche (il n'y avait aucun moyen de le faire). */}
              <div className="space-y-2">
                <Label>Lot (optionnel)</Label>
                <Select
                  value={formData.lotId || "__none__"}
                  onValueChange={(v) => {
                    const lotId = v === "__none__" ? "" : v
                    // QA cmsw8xwgi — lot porteur d'un prix + prix individuel
                    // saisi : pré-cocher la ventilation informative, sinon la
                    // case (rendue plus bas) passait inaperçue et l'API
                    // refusait la création en 400.
                    const lot = lotsActifs.find((l) => String(l.id) === lotId)
                    setFormData(f => ({
                      ...f,
                      lotId,
                      // Venu d'un autre lot, il s'ajoute ; sinon sa fiche nomme une tête déjà comptée.
                      // Remis dans un lot qu'il a quitté, il rend la tête que son départ avait retirée.
                      enPlusDansLot: lotId !== lotDOrigine && (lotDOrigine !== "" || !!animaux.find((a) => a.id === editingAnimalId)?.lotsQuittes?.includes(Number(lotId))),
                      prixAchatInclusDansLot:
                        Number(lot?.prixAchatTotal || 0) > 0 && Number(f.prixAchat || 0) > 0
                          ? true
                          : f.prixAchatInclusDansLot,
                    }))
                  }}
                >
                  <SelectTrigger><SelectValue placeholder="Aucun lot" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Aucun lot</SelectItem>
                    {/* QA caprin cms1viq3c — comparer l'ESPÈCE DE BASE (cf. Bug #9) :
                        chevre_laitiere et chevre_alpine_chamoisee sont la même
                        espèce, l'égalité stricte d'id profil masquait le lot. */}
                    {lotsActifs
                      .filter((l) => !formData.especeAnimaleId || especeBaseId(l.especeAnimaleId) === especeBaseId(formData.especeAnimaleId))
                      .map((l) => (
                        <SelectItem key={l.id} value={String(l.id)}>
                          {l.nom || `Lot #${l.id}`}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                {demandePlaceDansLot && (
                  <PlaceDansLot nombre={1} sansFiche={lotChoisi?.effectifCollectif ?? 0} enPlus={formData.enPlusDansLot} onChange={(enPlusDansLot) => setFormData((f) => ({ ...f, enPlusDansLot }))} />
                )}
              </div>
              {(formData.lotId || achatDejaInclus) && Number(formData.prixAchat || 0) > 0 && (
                <label className="flex items-start gap-2 rounded-md border p-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={formData.prixAchatInclusDansLot}
                    onChange={(e) => setFormData((f) => ({ ...f, prixAchatInclusDansLot: e.target.checked }))}
                  />
                  <span>
                    {formData.lotId ? "Prix individuel inclus dans le prix total du lot" : "Prix déjà compté dans l’achat de son ancien lot"}
                    <span className="block text-xs text-muted-foreground">
                      {formData.lotId
                        ? "Cochez cette case si ce montant est une ventilation informative : il ne sera pas compté une seconde fois."
                        : "Changer de lot n’est pas un nouvel achat. Décochez seulement si cet animal a été payé à part : une dépense sera créée."}
                    </span>
                  </span>
                </label>
              )}
              {/* Signalement 2026-09-25 — la déclaration d'une vente ou d'un
                  abattage exige le n° de l'exploitation qui reçoit l'animal, et
                  aucun écran ne permettait de le saisir : « Corriger la source »
                  ouvrait ce formulaire sans le champ. */}
              {afficherSortie && sortieEnEdition && (
                <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-sm font-medium">
                    Sortie
                    <span className="ml-2 font-normal text-muted-foreground">
                      {sortieEnEdition.statut === "actif" ? "fiche active" : sortieEnEdition.statut}
                      {sortieEnEdition.dateSortie
                        ? ` le ${jourAffiche(sortieEnEdition.dateSortie)}`
                        : ""}
                    </span>
                  </div>
                  {sortieEnEdition.statut === "actif" && (
                    <p className="text-xs text-amber-800">
                      Cette fiche est active mais porte une date de sortie. Si l’animal est mort, vendu ou
                      abattu, enregistrez-le avec l’action correspondante de la liste ; sinon, la date
                      disparaîtra à sa prochaine remise en activité.
                    </p>
                  )}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label>Cause de sortie</Label>
                      <Input
                        value={formData.causeSortie}
                        onChange={(e) => setFormData(f => ({ ...f, causeSortie: e.target.value }))}
                        placeholder="Vente, abattage, maladie…"
                      />
                    </div>
                    {estRente && (
                      <div className="space-y-2">
                        <Label>N° d’exploitation de destination</Label>
                        <Input
                          value={formData.nExploitationDestination}
                          onChange={(e) => setFormData(f => ({ ...f, nExploitationDestination: e.target.value }))}
                          placeholder="Acheteur, abattoir…"
                        />
                        <p className="text-xs text-muted-foreground">
                          Exigé pour déclarer une vente ou un abattage.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
              {/* Le modèle possédait déjà `statutSanitaire`, mais aucun écran ne
                  permettait de le renseigner ni de le relire (cms1v8am6). Une
                  ligne par qualification garde la saisie simple tout en
                  permettant plusieurs statuts : CAEV, Visna-Maedi, tremblante,
                  brucellose, paratuberculose, etc. */}
              <div className="space-y-2">
                <Label>Statuts sanitaires</Label>
                <Textarea
                  value={formData.statutSanitaire}
                  onChange={(event) => setFormData((current) => ({
                    ...current,
                    statutSanitaire: event.target.value,
                  }))}
                  rows={3}
                  placeholder={"Un statut par ligne, par ex. :\nCAEV : indemne (analyse 2026-07-20)\nTremblante : génotype ARR/ARR"}
                />
                <p className="text-xs text-muted-foreground">
                  Indiquez la maladie, le résultat et la date ou référence du contrôle. Laissez vide si le statut est inconnu.
                </p>
              </div>
              {/* Cartographie élevage 2026-07-21 — situer l'animal sur une parcelle
                  (visible ensuite dans « Bétail présent » sur la carte). Sans objet
                  pour un chien/chat : masqué en filière compagnie. */}
              {!estCompagnie && (
                <div className="space-y-2">
                  <Label>Parcelle (optionnel)</Label>
                  <Select
                    value={formData.parcelleGeoId || "__none__"}
                    onValueChange={(v) => setFormData(f => ({ ...f, parcelleGeoId: v === "__none__" ? "" : v }))}
                  >
                    <SelectTrigger><SelectValue placeholder="Aucune parcelle" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Aucune parcelle</SelectItem>
                      {parcellesList.map((p) => (
                        <SelectItem key={p.id} value={p.id}>{p.nom}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-4">
                {animalSubmitError && (
                  <p role="alert" className="mr-auto text-sm text-red-600">{animalSubmitError}</p>
                )}
                <Button type="button" variant="outline" onClick={() => { setIsDialogOpen(false); resetAnimalForm() }} disabled={isSavingAnimal}>Annuler</Button>
                {/* QA cmsw8xwgi — le bouton n'est plus désactivé sur un
                    formulaire incomplet : un clic sur un bouton disabled est
                    totalement muet (le title n'est pas restitué). handleSubmit
                    valide déjà espèce et identifiant avec un message visible. */}
                <Button type="submit" disabled={isSavingAnimal}>
                  {isSavingAnimal ? "Enregistrement…" : editingAnimalId ? "Mettre à jour" : "Créer"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-8 space-y-4">
              {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : (
            <>
            <div className="space-y-3 p-3 lg:hidden">
              {filteredAnimaux.map((animal) => (
                <article key={animal.id} className="rounded-lg border bg-white p-3 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      {/* QA cmv3ivtzp — le nom de la carte n'était pas un lien,
                          contrairement à celui du tableau : cette copie, première
                          dans le DOM (masquée sur grand écran), ne menait nulle part. */}
                      <h3 className="truncate font-semibold">
                        <Link href={`/elevage/animaux/${animal.id}`} className="hover:underline">
                          {animal.nom || animal.identifiant || `Animal #${animal.id}`}
                        </Link>
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        {animal.identifiant || "Identifiant non renseigné"} · {libelleEspeceAnimale(animal.especeAnimale)}
                        {animal.race ? ` · ${animal.race}` : ""}
                      </p>
                    </div>
                    <Badge className={STATUT_COLORS[animal.statut] || ""}>{labelStatutAnimal(animal.statut)}</Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    <ListeRepliable elements={statutsParGravite(animal.statutsSanitairesStructures)} limite={2} nom="statuts sanitaires">{(statut) => (
                      <Badge
                        key={statut.id}
                        variant="outline"
                        className={statut.statut === "positif" ? "border-red-200 bg-red-50 text-red-800" : statut.statut === "indemne" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}
                      >
                        {statut.maladie.nom} · {statut.statut === "en_cours" ? "en cours" : statut.statut}
                      </Badge>
                    )}</ListeRepliable>
                    {!animal.statutsSanitairesStructures?.length && (
                      <ListeRepliable elements={animal.statutSanitaire} limite={2} nom="statuts sanitaires">{(statut) => (
                        <Badge key={statut} variant="outline">{statut}</Badge>
                      )}</ListeRepliable>
                    )}
                    {!animal.statutsSanitairesStructures?.length && !animal.statutSanitaire.length && (
                      <Badge variant="outline" className="text-muted-foreground">Sanitaire inconnu</Badge>
                    )}
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 rounded-md bg-slate-50 p-2 text-sm">
                    <div>
                      <dt className="text-xs text-muted-foreground">Lot</dt>
                      <dd className="truncate font-medium">{animal.lot?.nom || "Aucun lot"}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Poids</dt>
                      <dd className="font-medium">
                        {animal.poidsActuel
                          ? `${formatNombre(animal.poidsActuel, 3)} kg`
                          : animal.especeAnimale.poidsAdulte
                            ? `≈ ${formatNombre(animal.especeAnimale.poidsAdulte, 3)} kg (adulte)`
                            : "Non renseigné"}
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <Link
                      href={`/elevage/animaux/${animal.id}#soins`}
                      className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
                    >
                      <Stethoscope className="mr-2 h-4 w-4" />
                      Soins
                    </Link>
                    <Button className="min-h-11" variant="outline" onClick={() => handleEditAnimal(animal)}>
                      <Pencil className="mr-1 h-4 w-4" />
                      Modifier
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button className="min-h-11" variant="outline">
                          <MoreHorizontal className="mr-1 h-4 w-4" />
                          Plus
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem asChild>
                          <Link href={`/elevage/animaux/${animal.id}`}>Voir la fiche complète</Link>
                        </DropdownMenuItem>
                        {animal.statut === "actif" ? (
                          <>
                            <DropdownMenuItem onClick={() => {
                              setVenteForm(nouvelleVente())
                              setVenteDialog(animal)
                            }}>
                              Vendre
                            </DropdownMenuItem>
                            {capacites(coerceFiliere(animal.especeAnimale.filiere)).abattage && estAbattable(animal) && (
                              <DropdownMenuItem onClick={() => {
                                setAbattageForm(nouvelAbattage(animal))
                                setAbattageDialog(animal)
                              }}>
                                Enregistrer un abattage
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem onClick={() => {
                              setMortForm(nouvelleMort())
                              setMortDialog(animal)
                            }}>
                              Enregistrer un décès
                            </DropdownMenuItem>
                            {/* Fiche saisie par erreur : elle se supprime sans passer par un
                                décès fictif. Le serveur refuse toute fiche qui porte des saisies (D150). */}
                            <DropdownMenuItem className="text-red-600" onClick={() => handleDelete(animal)}>
                              Supprimer la fiche (saisie par erreur)
                            </DropdownMenuItem>
                          </>
                        ) : (
                          <DropdownMenuItem className="text-red-600" onClick={() => handleDelete(animal)}>
                            Supprimer
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </article>
              ))}
              {filteredAnimaux.length === 0 && (
                <p className="py-8 text-center text-muted-foreground">{nonCharge ? LISTE_NON_CHARGEE : "Aucun animal trouvé"}</p>
              )}
            </div>
            <div className="hidden overflow-x-auto lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Identifiant</TableHead>
                  <TableHead>Nom</TableHead>
                  <TableHead>Espèce</TableHead>
                  <TableHead>Race</TableHead>
                  <TableHead>Sexe</TableHead>
                  <TableHead>Statut</TableHead>
                  <TableHead>Sanitaire</TableHead>
                  <TableHead>Lot</TableHead>
                  <TableHead className="text-right">Poids</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredAnimaux.map((animal) => (
                  // QA cmv3ivtzp — la ligne s'affichait cliquable (curseur main)
                  // sans aucun gestionnaire : elle ouvre désormais la fiche,
                  // comme la ligne d'un lot (Bug #11). Au clavier, le nom
                  // reste le lien vers la fiche.
                  <TableRow
                    key={animal.id}
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={(e) => {
                      // Le nom, la fiche & soins et les actions gardent leur
                      // propre comportement ; une sélection de texte (copier
                      // un identifiant) n'ouvre rien ; Ctrl/⌘ ouvre un onglet.
                      if ((e.target as HTMLElement).closest('a, button, input, select, label')) return
                      if (window.getSelection()?.toString()) return
                      const url = `/elevage/animaux/${animal.id}`
                      if (e.ctrlKey || e.metaKey) window.open(url, '_blank')
                      else window.location.href = url
                    }}
                  >
                    <TableCell className="font-medium">
                      {/* Bug feedback testeur 2026-05-25 (cmplkdjtx/cmplk8k2h)
                          — la colonne montrait "-" sans signaler que le
                          champ pouvait être renseigné. On affiche "non
                          renseigné" en italique pour clarifier. */}
                      {animal.identifiant
                        ? animal.identifiant
                        : <span className="text-xs italic text-muted-foreground">non renseigné</span>}
                    </TableCell>
                    <TableCell>
                      {/* Bug #19 — Le nom n'était pas cliquable malgré
                          l'attente utilisateur (l'identifiant en fil
                          d'ariane est déjà un lien). */}
                      {animal.nom ? (
                        <Link href={`/elevage/animaux/${animal.id}`} className="hover:underline text-blue-700">
                          {animal.nom}
                        </Link>
                      ) : '-'}
                    </TableCell>
                    {/* QA Julien 2026-05-15 — Bug #10 : colonne Espèce
                        toujours visible et stable, affichage du libellé
                        de base (Poule / Brebis…) — la race est dans la
                        colonne suivante, plus de duplication "Poule
                        Marans · Marans". */}
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {animal.especeAnimale.couleur && (
                          <div className="w-3 h-3 rounded-full" style={{ backgroundColor: animal.especeAnimale.couleur }} />
                        )}
                        {libelleEspeceAnimale(animal.especeAnimale)}
                      </div>
                    </TableCell>
                    <TableCell>{animal.race || '-'}</TableCell>
                    <TableCell>
                      {animal.sexe === 'femelle' ? '\u2640' : animal.sexe === 'male' ? '\u2642' : '-'}
                    </TableCell>
                    <TableCell>
                      <Badge className={STATUT_COLORS[animal.statut] || ''}>{labelStatutAnimal(animal.statut)}</Badge>
                    </TableCell>
                    <TableCell className="max-w-[180px]">
                      {animal.statutsSanitairesStructures?.length ? (
                        <div className="flex flex-wrap gap-1">
                          <ListeRepliable elements={animal.statutsSanitairesStructures} limite={2} nom="statuts sanitaires">
                            {(statut) => (
                            <Badge
                              key={statut.id}
                              variant="outline"
                              className={`max-w-[170px] truncate text-[10px] ${
                                statut.statut === "positif"
                                  ? "border-red-200 bg-red-50 text-red-800"
                                  : statut.statut === "indemne"
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                    : "border-amber-200 bg-amber-50 text-amber-800"
                              }`}
                            >
                              {statut.maladie.nom} · {statut.statut === "en_cours" ? "en cours" : statut.statut}
                            </Badge>
                          )}
                          </ListeRepliable>
                        </div>
                      ) : animal.statutSanitaire.length ? (
                        <div className="flex flex-wrap gap-1">
                          <ListeRepliable elements={animal.statutSanitaire} limite={2} nom="statuts sanitaires">
                            {(statut) => (
                              <Badge key={statut} variant="outline" className="max-w-[170px] truncate text-[10px]">
                                {statut}
                              </Badge>
                            )}
                          </ListeRepliable>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">Inconnu</span>
                      )}
                    </TableCell>
                    <TableCell>{animal.lot?.nom || '-'}</TableCell>
                    <TableCell className="text-right">
                      {/* Bug cmp8sf92p (Marc 2026-05-16) — la colonne Poids
                          affichait "-" alors que la fiche montrait "Adulte:65kg".
                          On affiche le poids actuel s'il existe, sinon le poids
                          adulte de l'espèce comme référence avec une mise en
                          forme atténuée. */}
                      {animal.poidsActuel
                        ? `${formatNombre(animal.poidsActuel, 3)} kg`
                        : animal.especeAnimale.poidsAdulte
                          ? <span className="text-muted-foreground italic">≈{formatNombre(animal.especeAnimale.poidsAdulte, 3)} kg</span>
                          : '-'}
                    </TableCell>
                    <TableCell>
                      {animal.statut === 'actif' && (
                        <TooltipProvider delayDuration={100}>
                          <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                {/* Bug #19 — Le tooltip "Fiche animal"
                                    sur un stéthoscope laissait croire à
                                    une saisie de soin. On clarifie + on
                                    ancre la fiche sur la section soins
                                    pour limiter le détour. */}
                                <Link
                                  href={`/elevage/animaux/${animal.id}#soins`}
                                  aria-label={`Fiche et soins de ${nomLigneAnimal(animal)}`}
                                  className="p-1.5 rounded-md transition-colors bg-slate-100 text-slate-500 hover:bg-blue-100 hover:text-blue-600 inline-flex"
                                >
                                  <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
                                </Link>
                              </TooltipTrigger>
                              <TooltipContent>Fiche &amp; soins</TooltipContent>
                            </Tooltip>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  aria-label={`Modifier ${nomLigneAnimal(animal)}`}
                                  onClick={() => handleEditAnimal(animal)}
                                  className="p-1.5 rounded-md transition-colors bg-slate-100 text-slate-400 hover:bg-amber-100 hover:text-amber-700"
                                >
                                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>Modifier la saisie</TooltipContent>
                            </Tooltip>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  aria-label={`Vendre ${nomLigneAnimal(animal)}`}
                                  onClick={() => { setVenteForm(nouvelleVente()); setVenteDialog(animal) }}
                                  className="p-1.5 rounded-md transition-colors bg-slate-100 text-slate-400 hover:bg-blue-100 hover:text-blue-600"
                                >
                                  <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>Vendre</TooltipContent>
                            </Tooltip>
                            {/* Abattage réservé aux filières de rente (viande) :
                                sans objet — et illégal — pour un chien/chat de
                                compagnie (feedback Guillaume 2026-07-25). */}
                            {capacites(coerceFiliere(animal.especeAnimale.filiere)).abattage && estAbattable(animal) && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                    type="button"
                                    aria-label={`Enregistrer l'abattage de ${nomLigneAnimal(animal)}`}
                                    onClick={() => { setAbattageForm(nouvelAbattage(animal)); setAbattageDialog(animal) }}
                                    className="p-1.5 rounded-md transition-colors bg-slate-100 text-slate-400 hover:bg-red-100 hover:text-red-600"
                                  >
                                    <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent>Abattage</TooltipContent>
                              </Tooltip>
                            )}
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  aria-label={`Déclarer le décès de ${nomLigneAnimal(animal)}`}
                                  onClick={() => { setMortForm(nouvelleMort()); setMortDialog(animal) }}
                                  className="p-1.5 rounded-md transition-colors bg-slate-100 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
                                >
                                  <Skull className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>Décès</TooltipContent>
                            </Tooltip>
                          </div>
                        </TooltipProvider>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDelete(animal)}
                        className="text-red-600 hover:text-red-700"
                        aria-label={`Supprimer ${nomLigneAnimal(animal)}`}
                        title={animal.statut === 'actif' ? "Supprimer la fiche (saisie par erreur)" : "Supprimer"}
                      >
                        <span aria-hidden="true">&times;</span>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {filteredAnimaux.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={10} className="text-center py-8 text-muted-foreground">
                      {nonCharge ? LISTE_NON_CHARGEE : "Aucun animal trouvé"}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
            </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Dialog Abattage */}
      <Dialog open={!!abattageDialog} onOpenChange={(open) => { if (!open) setAbattageDialog(null) }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Scissors className="h-5 w-5 text-red-500" />
              Enregistrer un abattage
            </DialogTitle>
            <DialogDescription>
              {abattageDialog?.nom || abattageDialog?.identifiant || ''} — {abattageDialog?.especeAnimale.nom} {abattageDialog?.race ? `(${abattageDialog.race})` : ''}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAbattageSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Date</Label>
                <Input type="date" required max={todayLocalISO()} value={abattageForm.date} onChange={(e) => setAbattageForm(f => ({ ...f, date: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Destination *</Label>
                <Select value={abattageForm.destination} onValueChange={(v) => setAbattageForm(f => ({ ...f, destination: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto_consommation">Auto-consommation</SelectItem>
                    <SelectItem value="vente">Vente</SelectItem>
                    <SelectItem value="don">Don</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Poids vif (kg)</Label>
                <ChampNombre step="0.1" value={abattageForm.poidsVif} onChange={(e) => setAbattageForm(f => ({ ...f, poidsVif: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Poids carcasse (kg)</Label>
                <ChampNombre step="0.1" value={abattageForm.poidsCarcasse} onChange={(e) => setAbattageForm(f => ({ ...f, poidsCarcasse: e.target.value }))} />
              </div>
            </div>
            {abattageForm.poidsVif && abattageForm.poidsCarcasse && (
              <div className="text-center py-1 bg-slate-50 rounded text-sm text-muted-foreground">
                Rendement : {formatNombre((parseFloat(abattageForm.poidsCarcasse) / parseFloat(abattageForm.poidsVif)) * 100, 1)} %
              </div>
            )}
            {abattageForm.destination === 'vente' && (
              <div className="space-y-2">
                <Label>Prix de vente ({symbole})</Label>
                <ChampNombre step="0.01" value={abattageForm.prixVente} onChange={(e) => setAbattageForm(f => ({ ...f, prixVente: e.target.value }))} placeholder="Prix total" />
              </div>
            )}
            <div className="space-y-2">
              <Label>Lieu</Label>
              <Input value={abattageForm.lieu} onChange={(e) => setAbattageForm(f => ({ ...f, lieu: e.target.value }))} placeholder="Lieu d'abattage" />
            </div>
            <div className="space-y-2">
              <Label>N° de l’abattoir (établissement)</Label>
              <Input
                value={abattageForm.nEtablissementDestination}
                onChange={(e) => setAbattageForm(f => ({ ...f, nEtablissementDestination: e.target.value }))}
                placeholder="(optionnel) exigé pour déclarer la sortie"
              />
            </div>
            <div className="space-y-2">
              <Label>Notes</Label>
              <Textarea value={abattageForm.notes} onChange={(e) => setAbattageForm(f => ({ ...f, notes: e.target.value }))} rows={2} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setAbattageDialog(null)}>Annuler</Button>
              <Button type="submit" className="bg-red-600 hover:bg-red-700" disabled={isSavingAbattage}>{isSavingAbattage ? "Enregistrement..." : "Enregistrer l'abattage"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Vente */}
      <Dialog open={!!venteDialog} onOpenChange={(open) => { if (!open) setVenteDialog(null) }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShoppingCart className="h-5 w-5 text-blue-500" />
              Enregistrer une vente
            </DialogTitle>
            <DialogDescription>
              {venteDialog?.nom || venteDialog?.identifiant || ''} — {venteDialog?.especeAnimale.nom} {venteDialog?.race ? `(${venteDialog.race})` : ''}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleVenteSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Date</Label>
                <Input type="date" required max={demainLocalISO()} value={venteForm.date} onChange={(e) => setVenteForm(f => ({ ...f, date: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Prix de vente ({symbole}) *</Label>
                <ChampNombre step="0.01" value={venteForm.prixUnitaire} onChange={(e) => setVenteForm(f => ({ ...f, prixUnitaire: e.target.value }))} placeholder="0.00" />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Client</Label>
              <Input value={venteForm.client} onChange={(e) => setVenteForm(f => ({ ...f, client: e.target.value }))} placeholder="Nom du client" />
            </div>
            {(venteDialog?.especeAnimale.filiere ?? "rente") === "rente" && (
              <div className="space-y-2">
                <Label>N° d’exploitation de l’acheteur</Label>
                <Input
                  value={venteForm.nExploitationDestination}
                  onChange={(e) => setVenteForm(f => ({ ...f, nExploitationDestination: e.target.value }))}
                  placeholder="(optionnel) exigé pour déclarer la sortie"
                />
              </div>
            )}
            <div className="space-y-2">
              <Label>Description</Label>
              <Input value={venteForm.description} onChange={(e) => setVenteForm(f => ({ ...f, description: e.target.value }))} placeholder="Ex: Poulet fermier plein air" />
            </div>
            <div className="space-y-2">
              <Label>Notes</Label>
              <Textarea value={venteForm.notes} onChange={(e) => setVenteForm(f => ({ ...f, notes: e.target.value }))} rows={2} />
            </div>
            <ChampsEncaissement
              idPrefix="animal-vente"
              value={venteForm}
              onChange={(changement) => setVenteForm(f => ({ ...f, ...changement }))}
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setVenteDialog(null)}>Annuler</Button>
              <Button type="submit" disabled={isSavingVente}>{isSavingVente ? "Enregistrement..." : "Enregistrer la vente"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Mort */}
      <Dialog open={!!mortDialog} onOpenChange={(open) => { if (!open) setMortDialog(null) }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Skull className="h-5 w-5 text-slate-500" />
              Enregistrer un décès
            </DialogTitle>
            <DialogDescription>
              {mortDialog?.nom || mortDialog?.identifiant || ''} — {mortDialog?.especeAnimale.nom}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleMortSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label>Date</Label>
              <Input type="date" required max={todayLocalISO()} value={mortForm.date} onChange={(e) => setMortForm(f => ({ ...f, date: e.target.value }))} />
            </div>
            <div className="space-y-2">
              <Label>Cause du décès</Label>
              <Select value={mortForm.cause} onValueChange={(v) => setMortForm(f => ({ ...f, cause: v }))}>
                <SelectTrigger><SelectValue placeholder="Sélectionner..." /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Maladie">Maladie</SelectItem>
                  <SelectItem value="Predateur">Prédateur</SelectItem>
                  <SelectItem value="Accident">Accident</SelectItem>
                  <SelectItem value="Vieillesse">Vieillesse</SelectItem>
                  <SelectItem value="Cause inconnue">Cause inconnue</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Notes</Label>
              <Textarea value={mortForm.notes} onChange={(e) => setMortForm(f => ({ ...f, notes: e.target.value }))} rows={2} placeholder="Détails supplémentaires..." />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setMortDialog(null)}>Annuler</Button>
              <Button type="submit" variant="destructive" disabled={isSavingMort}>{isSavingMort ? "Enregistrement..." : "Confirmer le décès"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <DeleteConfirmDialog
        open={animalToDelete !== null}
        onOpenChange={(open) => !open && setAnimalToDelete(null)}
        entityLabel={
          animalToDelete
            ? `l'animal ${animalToDelete.nom || animalToDelete.identifiant || `#${animalToDelete.id}`}`
            : ""
        }
        // Un animal qui porte des saisies ne se supprime plus (route : 409 qui
        // nomme ce qui le retient, `traces-animal.ts`) : rien n'est donc
        // « supprimé avec lui », on prévient seulement du refus probable.
        warning={
          animalToDelete?._count &&
          (animalToDelete._count.soins + animalToDelete._count.productionsOeufs + animalToDelete._count.enfants) > 0
            ? "Cet animal porte des soins, des productions ou des descendants : ils restent au registre d'élevage et la suppression sera refusée. S'il a quitté l'exploitation, déclarez plutôt sa sortie (Vendre, Abattage ou Décès)."
            : "Seule une fiche sans aucune saisie (soin, mouvement, production, pesée…) peut être supprimée. Pour un animal qui a quitté l'exploitation, déclarez plutôt sa sortie."
        }
        onConfirm={confirmDelete}
      />
    </div>
  )
}

// ============================================================
// Lots
// ============================================================

function LotsSubTab() {
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const [isLoading, setIsLoading] = React.useState(true)
  const [lots, setLots] = React.useState<Lot[]>([])
  const [nonCharge, setNonCharge] = React.useState(false)
  const filiereSel = useFiliereSelection()
  const { filieres } = useElevageModes()
  const [especes, setEspeces] = React.useState<EspeceAnimale[]>([])
  const [parcelles, setParcelles] = React.useState<Parcelle[]>([])
  const [isDialogOpen, setIsDialogOpen] = React.useState(false)
  const [isSavingLot, setIsSavingLot] = React.useState(false)
  // QA 2026-05-15 — édition par ligne
  const [editingLotId, setEditingLotId] = React.useState<number | null>(null)
  const versionLot = useVersionFiche()
  // Composition groupée d'un lot (signalement 2026-09-25).
  const [lotAComposer, setLotAComposer] = React.useState<LotAComposer | null>(null)
  const ouvrirComposition = (lot: Lot) =>
    setLotAComposer({ id: lot.id, nom: lot.nom, especeAnimaleId: lot.especeAnimale.id, sansFiche: partCollectiveLot(lot) })

  const EMPTY_LOT_FORM = {
    especeAnimaleId: "", nom: "",
    dateArrivee: todayLocalISO(),
    quantiteInitiale: "", provenance: "", prixAchatTotal: "", notes: "",
    parcelleGeoId: "", nExploitationDestination: "",
  }
  const [formData, setFormData] = React.useState(EMPTY_LOT_FORM)
  // Statut du lot édité : le n° de destination ne concerne qu'un lot sorti.
  const [statutLotEdite, setStatutLotEdite] = React.useState<string | null>(null)

  const resetLotForm = () => {
    setEditingLotId(null)
    versionLot.oublier()
    setStatutLotEdite(null)
    const defautEspece =
      especesPourAtelier.length === 1 ? especesPourAtelier[0].id : ""
    setFormData({ ...EMPTY_LOT_FORM, especeAnimaleId: defautEspece })
  }

  // Prix tel que le formulaire l'a prérempli : en modification, un prix non
  // touché ne part pas, la route le laisse intact (un prix de 0 € ne peut plus
  // être effacé par la correction d'un autre champ, équipe debug D58).
  const prixLotLuRef = React.useRef<string | null>(null)
  // Un lot daté le reste : sa date d'arrivée l'inscrit au registre d'élevage.
  const [lotDate, setLotDate] = React.useState(false)

  const handleEditLot = (lot: Lot) => {
    prixLotLuRef.current = versChampNombre(lot.prixAchatTotal)
    setEditingLotId(lot.id)
    setLotDate(lot.dateArrivee != null)
    versionLot.retenir(lot)
    setStatutLotEdite(lot.statut)
    setFormData({
      especeAnimaleId: lot.especeAnimale.id,
      nom: lot.nom ?? "",
      dateArrivee: jourCivilStocke(lot.dateArrivee) ?? "",
      quantiteInitiale: lot.quantiteInitiale.toString(),
      provenance: lot.provenance ?? "",
      prixAchatTotal: versChampNombre(lot.prixAchatTotal),
      notes: lot.notes ?? "",
      parcelleGeoId: lot.parcelleGeo?.id ?? "",
      nExploitationDestination: lot.nExploitationDestination ?? "",
    })
    setIsDialogOpen(true)
  }

  // Dialog abattage lot
  const [abatLotDialog, setAbatLotDialog] = React.useState<Lot | null>(null)
  const nouvelAbattageLot = () => ({
    date: todayLocalISO(),
    quantite: "1", poidsVif: "", poidsCarcasse: "",
    destination: "auto_consommation", prixVente: "", lieu: "", notes: "",
    nEtablissementDestination: "",
  })
  const [abatLotForm, setAbatLotForm] = React.useState(nouvelAbattageLot)
  const [isSavingAbatLot, setIsSavingAbatLot] = React.useState(false)

  const handleAbatLotSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSavingAbatLot) return
    if (!abatLotDialog) return
    setIsSavingAbatLot(true)
    try {
      const res = await fetch('/api/elevage/abattages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lotId: abatLotDialog.id,
          date: abatLotForm.date,
          quantite: parseInt(abatLotForm.quantite) || 1,
          poidsVif: abatLotForm.poidsVif ? parseFloat(abatLotForm.poidsVif) : null,
          poidsCarcasse: abatLotForm.poidsCarcasse ? parseFloat(abatLotForm.poidsCarcasse) : null,
          destination: abatLotForm.destination,
          prixVente: abatLotForm.prixVente ? parseFloat(abatLotForm.prixVente) : null,
          lieu: abatLotForm.lieu || null,
          nEtablissementDestination: abatLotForm.nEtablissementDestination.trim() || null,
          notes: abatLotForm.notes || null,
        }),
      })
      if (!res.ok) {
        // Revue 2026-10-20 — le refus de la route (plafond des têtes
        // collectives, temps d'attente…) se lit tel quel au lieu d'un
        // « Impossible d'enregistrer » muet.
        const p = await res.json().catch(() => null)
        const detail = p?.details?.message ?? (typeof p?.details === 'string' ? p.details : null) ?? p?.error
        toast({ variant: "destructive", title: "Abattage refusé", description: detail || "Impossible d'enregistrer l'abattage" })
        return
      }
      toast({ title: "Abattage enregistré", description: `${abatLotForm.quantite} animal(aux) du lot ${abatLotDialog.nom || `#${abatLotDialog.id}`}` })
      setAbatLotDialog(null)
      fetchData()
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "Impossible d'enregistrer l'abattage" })
    } finally {
      setIsSavingAbatLot(false)
    }
  }

  // Réforme et clôture. La route refuse un lot qui compte encore des têtes : des
  // têtes sans fiche, mortes ou vendues vivantes, n'ont pas de sortie à saisir.
  // Le lot se ferme alors sur confirmation, daté : le registre porte leur sortie.
  const fermerLot = async (
    lot: Lot,
    corps: { statut: 'reforme' | 'termine'; dateReforme?: string; forcerCloture?: true; effectifConfirme?: number },
    textes: { fait: string; echec: string; bouton: string },
  ) => {
    try {
      const res = await fetch('/api/elevage/lots', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: lot.id, ...corps }),
      })
      if (res.ok) {
        toast({ title: textes.fait })
        fetchData()
        return
      }
      const p = await res.json().catch(() => null)
      if (p?.code === 'LOT_NON_SOLDE' && !(p.nominatifsActifs ?? lot.nominatifsActifs)) {
        const n = Number(p.effectifRestant), avant = corps.effectifConfirme
        // Le lot a été corrigé ailleurs pendant la question : l'accord valait pour l'autre nombre.
        if (avant !== undefined) fetchData()
        const accord = await confirmDialog(
          `${avant !== undefined ? `L’effectif a changé pendant votre réponse : vous aviez confirmé pour ${avant} tête${avant > 1 ? 's' : ''}. ` : ''}Le lot ${lot.nom || `#${lot.id}`} compte encore ${n} tête${n > 1 ? 's' : ''} sans sortie enregistrée (perte, vente…). Si vous continuez, ${n > 1 ? 'elles sortent' : 'elle sort'} du registre avec le lot, à la date d’aujourd’hui.`,
          { title: "Il reste des animaux dans ce lot", confirmLabel: textes.bouton, variant: "warning" },
        )
        if (accord) await fermerLot(lot, { ...corps, dateReforme: todayLocalISO(), forcerCloture: true, effectifConfirme: n }, textes)
        return
      }
      toast({ variant: "destructive", title: "Erreur", description: p?.error || textes.echec })
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "Erreur réseau" })
    }
  }

  // Réforme : sortie du cycle productif (ex. pondeuses en fin de ponte conservées).
  const handleReformerLot = async (lot: Lot) => {
    if (!(await confirmDialog(`Réformer le lot ${lot.nom || `#${lot.id}`} ? Il sortira du cycle productif.`))) return
    await fermerLot(lot, { statut: 'reforme', dateReforme: todayLocalISO() }, {
      fait: "Lot réformé", echec: "Impossible de réformer le lot", bouton: "Réformer quand même",
    })
  }

  // Réactivation : annule une réforme/clôture (ex. lots créés par erreur puis
  // réformés « pour les cacher »). Repasse le statut à 'actif'. Feedback éleveur 2026-07-24.
  const handleReactiverLot = async (lot: Lot) => {
    // Clos avec des têtes restantes : les inventaires d'entre-temps les recomptent.
    const restantes = lot.effectifCalcule ?? lot.quantiteActuelle
    if (lot.dateReforme && restantes > 0 && !(await confirmDialog(
      `${restantes > 1 ? `Ses ${restantes} têtes seront comptées` : "Sa tête sera comptée"} de nouveau depuis le ${jourAffiche(lot.dateReforme)}, comme si le lot n’avait jamais été clos.`,
      { title: `Réactiver le lot ${lot.nom || `#${lot.id}`} ?`, confirmLabel: "Réactiver" },
    ))) return
    try {
      const res = await fetch('/api/elevage/lots', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: lot.id, statut: 'actif', dateReforme: null }),
      })
      if (res.ok) {
        toast({ title: "Lot réactivé" })
        fetchData()
      } else {
        const p = await res.json().catch(() => null)
        toast({ variant: "destructive", title: "Erreur", description: p?.error || "Impossible de réactiver le lot" })
      }
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "Erreur réseau" })
    }
  }

  // Suppression définitive d'un lot (ex. lot créé par erreur, sans animaux).
  // L'API refuse (409) si le lot porte des animaux/abattages/productions et
  // renvoie un message explicite. Feedback éleveur 2026-07-24.
  const handleSupprimerLot = async (lot: Lot) => {
    if (!(await confirmDialog(
      `Supprimer définitivement le lot ${lot.nom || `#${lot.id}`} ? Les animaux déjà sortis (vendus, abattus, morts) restent dans votre registre, sans rattachement à ce lot. Cette action est irréversible.`,
    ))) return
    try {
      const res = await fetch(avecEtatVu(`/api/elevage/lots?id=${lot.id}`, vueFicheElevage(lot)), { method: 'DELETE' })
      if (res.ok) {
        toast({ title: "Lot supprimé" })
        fetchData()
      } else {
        const p = await res.json().catch(() => null)
        // Modifié depuis la question : la liste relue montre le lot du moment, la décision se reprend dessus.
        const changee = p?.code === CODE_FICHE_CHANGEE
        if (changee) fetchData()
        toast({ variant: "destructive", title: changee ? "Lot modifié ailleurs" : "Suppression impossible", description: p?.error || "Le lot est lié à des données." })
      }
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "Erreur réseau" })
    }
  }

  // Clôture d'un lot : marqué « terminé » (lot vendu en bloc, fusionné, vidé…).
  const handleCloturerLot = async (lot: Lot) => {
    if (!(await confirmDialog(`Clôturer le lot ${lot.nom || `#${lot.id}`} ? Il sera marqué terminé.`))) return
    await fermerLot(lot, { statut: 'termine' }, {
      fait: "Lot clôturé", echec: "Impossible de clôturer le lot", bouton: "Clôturer quand même",
    })
  }

  const fetchData = React.useCallback(async () => {
    setIsLoading(true)
    try {
      const [lotsRes, especesRes, parcellesRes] = await Promise.all([
        fetch('/api/elevage/lots'),
        fetch('/api/elevage/especes-animales'),
        fetch('/api/carte'),
      ])
      if (lotsRes.ok) setLots((await lotsRes.json()).data)
      if (especesRes.ok) setEspeces((await especesRes.json()).data)
      if (parcellesRes.ok) setParcelles(await parcellesRes.json())
      exigerReponse(lotsRes)
      setNonCharge(false)
    } catch {
      setLots([])
      setNonCharge(true)
      toast({ variant: "destructive", title: "Erreur", description: "Impossible de charger les données" })
    } finally {
      setIsLoading(false)
    }
  }, [toast])

  React.useEffect(() => { fetchData() }, [fetchData])

  // Lien « Corriger la source » d'une déclaration de sortie de lot :
  // /elevage?tab=animaux&sub=lots&editLot=<id> ouvre la fiche du lot.
  const editLotTraiteRef = React.useRef(false)
  React.useEffect(() => {
    if (editLotTraiteRef.current || isLoading) return
    const editLot = Number(new URLSearchParams(window.location.search).get("editLot"))
    if (!Number.isInteger(editLot) || editLot <= 0) return
    editLotTraiteRef.current = true
    const cible = lots.find((lot) => lot.id === editLot)
    if (cible) handleEditLot(cible)
    updateDashboardSearchParams(new URLSearchParams([["tab", "animaux"], ["sub", "lots"]]), "replace")
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, lots])

  // Même règle que pour les animaux : filières actives ET restreintes à
  // l'atelier sélectionné, en gardant l'espèce du lot édité (cf. §7 de la spec).
  const especesPourAtelier = React.useMemo(
    () =>
      especes.filter(
        (e) =>
          filieres.includes(coerceFiliere(e.filiere) as Filiere) &&
          filiereMatch(filiereSel, e.filiere)
      ),
    [especes, filieres, filiereSel]
  )
  const especesProposables = React.useMemo(() => {
    if (
      formData.especeAnimaleId &&
      !especesPourAtelier.some((e) => e.id === formData.especeAnimaleId)
    ) {
      const courante = especes.find((e) => e.id === formData.especeAnimaleId)
      if (courante) return [...especesPourAtelier, courante]
    }
    return especesPourAtelier
  }, [especesPourAtelier, especes, formData.especeAnimaleId])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSavingLot) return
    if (!formData.especeAnimaleId) {
      toast({ title: "Sélectionnez une espèce", variant: "destructive" })
      return
    }
    if (!formData.quantiteInitiale) {
      toast({ title: "Renseignez la quantité", variant: "destructive" })
      return
    }
    setIsSavingLot(true)
    try {
      const isEdit = editingLotId !== null
      // Bug R17 : le schéma attend des nombres ; les Input renvoient des strings.
      // On convertit explicitement (sinon POST 400 « expected number »).
      const payload = {
        especeAnimaleId: formData.especeAnimaleId,
        nom: formData.nom || null,
        // En modification, une date vidée est un effacement voulu : omise, l'ancienne revenait.
        // Le serveur la refuse si le lot en avait une : sans elle, l'entrée sort des registres.
        dateArrivee: formData.dateArrivee || (isEdit ? null : undefined),
        quantiteInitiale: formData.quantiteInitiale ? parseInt(formData.quantiteInitiale, 10) : undefined,
        provenance: formData.provenance || null,
        prixAchatTotal: isEdit && formData.prixAchatTotal === prixLotLuRef.current
          ? undefined
          : formData.prixAchatTotal ? parseFloat(formData.prixAchatTotal) : null,
        parcelleGeoId: formData.parcelleGeoId || null,
        notes: formData.notes || null,
      }
      const body = isEdit
        ? {
            id: editingLotId,
            ...payload,
            ...(statutLotEdite && statutLotEdite !== "actif"
              ? { nExploitationDestination: formData.nExploitationDestination.trim() || null }
              : {}),
          }
        : payload
      const response = await fetch('/api/elevage/lots', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isEdit ? versionLot.joindre(body) : body),
      })
      const refusVersion = isEdit ? await refusDansDialogue(response, versionLot) : null
      if (refusVersion) throw new Error(refusVersion)
      if (!response.ok) {
        // QA caprin cms1vdadf — même pattern que le formulaire animal : on lit
        // le corps de la 400 (zod flatten → details.fieldErrors, ou message
        // custom) pour pointer le champ fautif au lieu d'un « Erreur » muet.
        const errPayload = await response.json().catch(() => ({}))
        const fieldErrors = errPayload?.details?.fieldErrors as Record<string, string[]> | undefined
        const firstField = fieldErrors ? Object.entries(fieldErrors).find(([, v]) => v.length > 0) : null
        const description = firstField
          ? `${firstField[0]} : ${firstField[1][0]}`
          : errPayload?.error || "Impossible d'enregistrer"
        throw new Error(description)
      }
      toast({
        title: isEdit ? "Lot mis à jour" : "Lot créé",
        description: isEdit ? undefined : `${formData.quantiteInitiale} animaux ajoutés`,
      })
      setIsDialogOpen(false)
      resetLotForm()
      fetchData()
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: err instanceof Error ? err.message : "Impossible d'enregistrer",
      })
    } finally {
      setIsSavingLot(false)
    }
  }

  return (
    <div className="space-y-4">
      <ComposerLotDialog
        lot={lotAComposer}
        open={lotAComposer !== null}
        onOpenChange={(open) => { if (!open) setLotAComposer(null) }}
        onComposed={fetchData}
      />
      <div className="flex items-center justify-between">
        <div className="text-sm text-muted-foreground">
          {lots.length} lot(s) &bull; {lots.reduce((sum, l) => sum + tetesPresentes(l), 0)} animaux présents
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchData} aria-label="Actualiser" title="Actualiser">
            <RefreshCw className="h-4 w-4" />
          </Button>
          <Dialog open={isDialogOpen} onOpenChange={(open) => { setIsDialogOpen(open); if (!open) resetLotForm() }}>
            <DialogTrigger asChild>
              {/* Même cause racine que « + Ajouter » animal : réinitialiser TOUT
                  le formulaire (pas seulement l'editingLotId) pour ne pas hériter
                  d'un état résiduel d'édition lors d'une création. */}
              <Button size="sm" onClick={() => resetLotForm()}><Plus className="h-4 w-4 mr-1" />Nouveau lot</Button>
            </DialogTrigger>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>{editingLotId ? "Modifier le lot" : "Créer un lot"}</DialogTitle>
                <DialogDescription>
                  {editingLotId
                    ? `Édition du lot #${editingLotId}`
                    : filiereSel === "rente"
                      ? "Lot de chèvres / cabris ou autres animaux d’élevage"
                      : "Lot / groupe d’animaux"}
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="lot-espece">Profil d&apos;élevage *</Label>
                  {/* QA 2026-09-28 (FB-II3HFZ et complément) — <select> natif : voir SelectNatif. */}
                  <SelectNatif
                    id="lot-espece"
                    name="especeAnimaleId"
                    value={formData.especeAnimaleId}
                    onChange={(e) => setFormData(f => ({ ...f, especeAnimaleId: e.target.value }))}
                  >
                    <option value="">— Sélectionner une espèce —</option>
                    {especesProposables.map(e => <option key={e.id} value={e.id}>{e.nom}</option>)}
                    {/* QA caprin cms1vdadf — si la liste (rechargée en async) ne
                        contient plus la valeur du state, on garde une option pour
                        la valeur courante. */}
                    {formData.especeAnimaleId && !especesProposables.some(e => e.id === formData.especeAnimaleId) && (
                      <option value={formData.especeAnimaleId}>
                        {especes.find(e => e.id === formData.especeAnimaleId)?.nom ?? formData.especeAnimaleId}
                      </option>
                    )}
                  </SelectNatif>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>Nom du lot</Label>
                    <Input value={formData.nom} onChange={(e) => setFormData(f => ({ ...f, nom: e.target.value }))} placeholder="Lot pondeuses 2024" />
                  </div>
                  <div className="space-y-2">
                    <Label>{editingLotId !== null ? "Quantité à l'arrivée *" : "Quantité *"}</Label>
                    <ChampNombre entier min={0} value={formData.quantiteInitiale} onChange={(e) => setFormData(f => ({ ...f, quantiteInitiale: e.target.value }))} />
                    {editingLotId !== null && (
                      <p className="text-xs text-muted-foreground">
                        Nombre de têtes entrées à la mise en place. Le corriger déplace l’effectif du même écart, sauf si un comptage a été noté depuis : c’est lui qui fait foi. Une perte ou une vente se note sur la fiche du lot, « Entrée, sortie ou comptage ».
                      </p>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="lot-date-arrivee">Date d&apos;arrivée</Label>
                    <Input id="lot-date-arrivee" type="date" required={editingLotId === null || lotDate} max={editingLotId === null ? todayLocalISO() : undefined} value={formData.dateArrivee} onChange={(e) => setFormData(f => ({ ...f, dateArrivee: e.target.value }))} />
                  </div>
                  <div className="space-y-2">
                    <Label>Prix total</Label>
                    <ChampNombre min="0" step="0.01" value={formData.prixAchatTotal} onChange={(e) => setFormData(f => ({ ...f, prixAchatTotal: e.target.value }))} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>Provenance</Label>
                    <Input value={formData.provenance} onChange={(e) => setFormData(f => ({ ...f, provenance: e.target.value }))} placeholder="Couvoir, éleveur..." />
                  </div>
                  <div className="space-y-2">
                    <Label>Parcelle</Label>
                    <Select value={formData.parcelleGeoId} onValueChange={(v) => setFormData(f => ({ ...f, parcelleGeoId: v === "__none__" ? "" : v }))}>
                      <SelectTrigger><SelectValue placeholder="Aucune" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Aucune</SelectItem>
                        {parcelles.map(p => <SelectItem key={p.id} value={p.id}>{p.nom}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {/* Signalement 2026-09-25 — la déclaration de sortie d'un lot
                    réclamait ce numéro sans qu'aucun écran permette de le saisir. */}
                {editingLotId !== null && statutLotEdite && statutLotEdite !== "actif" && (
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <Label>N° d’exploitation ou d’établissement de destination</Label>
                    <Input
                      value={formData.nExploitationDestination}
                      onChange={(e) => setFormData(f => ({ ...f, nExploitationDestination: e.target.value }))}
                      placeholder="Acheteur, abattoir…"
                    />
                    <p className="text-xs text-muted-foreground">
                      Où sont partis les animaux du lot à sa sortie : exigé pour déclarer cette sortie.
                    </p>
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-4">
                  <Button type="button" variant="outline" onClick={() => { setIsDialogOpen(false); resetLotForm() }}>Annuler</Button>
                  <Button type="submit" disabled={isSavingLot}>
                    {isSavingLot ? "Enregistrement..." : editingLotId ? "Mettre à jour" : "Créer"}
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-8 space-y-4">{[...Array(3)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
          ) : (
            <>
            <div className="space-y-3 p-3 sm:hidden">
              {lots.filter((lot) => filiereMatch(filiereSel, lot.especeAnimale.filiere)).map((lot) => {
                const effectif = tetesPresentes(lot)
                return (
                  <article key={lot.id} className="rounded-lg border bg-white p-3 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold">{lot.nom || `Lot #${lot.id}`}</h3>
                        <p className="text-sm text-muted-foreground">
                          {libelleEspeceAnimale(lot.especeAnimale)} · {effectif} tête{effectif > 1 ? "s" : ""}
                        </p>
                      </div>
                      <Badge className={STATUT_COLORS[lot.statut] || ""}>{labelStatutLot(lot.statut)}</Badge>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <Link
                        href={`/elevage/lots/${lot.id}`}
                        className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
                      >
                        Ouvrir le lot
                      </Link>
                      <Button className="min-h-11" variant="outline" onClick={() => handleEditLot(lot)}>
                        <Pencil className="mr-2 h-4 w-4" />
                        Modifier
                      </Button>
                      {lot.statut === "actif" && (
                        <Button className="col-span-2 min-h-11" variant="outline" onClick={() => ouvrirComposition(lot)}>
                          <UserPlus className="mr-2 h-4 w-4" />
                          Ajouter / retirer des animaux
                        </Button>
                      )}
                      {/* Réformer, clôturer et réactiver n'existaient que dans le
                          tableau, masqué sur téléphone : un lot vide ne pouvait
                          pas y être clôturé (équipe debug, D301). */}
                      {lot.statut === "actif" ? (
                        <>
                          <Button className="min-h-11" variant="outline" disabled={!peutEcrire} onClick={() => handleReformerLot(lot)}>
                            <Archive className="mr-2 h-4 w-4" aria-hidden="true" />
                            Réformer
                          </Button>
                          <Button className="min-h-11" variant="outline" disabled={!peutEcrire} onClick={() => handleCloturerLot(lot)}>
                            <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" />
                            Clôturer
                          </Button>
                        </>
                      ) : (
                        <Button className="col-span-2 min-h-11" variant="outline" disabled={!peutEcrire} onClick={() => handleReactiverLot(lot)}>
                          <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />
                          Réactiver le lot
                        </Button>
                      )}
                      {/* La suppression n'existait que dans le tableau, masqué sur téléphone (D176). */}
                      <Button className="col-span-2 min-h-11 text-red-700" variant="outline" disabled={!peutEcrire} onClick={() => handleSupprimerLot(lot)}>
                        <Trash2 className="mr-2 h-4 w-4" />
                        Supprimer le lot
                      </Button>
                    </div>
                  </article>
                )
              })}
              {lots.length === 0 && (
                <p className="py-8 text-center text-muted-foreground">{nonCharge ? LISTE_NON_CHARGEE : "Aucun lot enregistré"}</p>
              )}
            </div>
            <div className="hidden overflow-x-auto sm:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nom</TableHead>
                  <TableHead>Espèce</TableHead>
                  <TableHead className="text-right">Initial</TableHead>
                  <TableHead className="text-right">Actuel</TableHead>
                  <TableHead>Arrivée</TableHead>
                  <TableHead>Parcelle</TableHead>
                  <TableHead className="text-right">Prix</TableHead>
                  <TableHead>Statut</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {/* QA Julien 2026-05-15 — Bug #11 : ligne lot cliquable
                    vers la fiche dédiée /elevage/lots/[id]. */}
                {lots.filter((lot) => filiereMatch(filiereSel, lot.especeAnimale.filiere)).map((lot) => (
                  <TableRow
                    key={lot.id}
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={(e) => {
                      // Ne pas naviguer si l'utilisateur clique sur un
                      // lien interne ou un bouton (ex: parcelle, sortir)
                      if ((e.target as HTMLElement).closest('a, button')) return
                      window.location.href = `/elevage/lots/${lot.id}`
                    }}
                  >
                    <TableCell className="font-medium">
                      <Link href={`/elevage/lots/${lot.id}`} className="hover:underline">
                        {lot.nom || `Lot #${lot.id}`}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {lot.especeAnimale.couleur && <div className="w-3 h-3 rounded-full" style={{ backgroundColor: lot.especeAnimale.couleur }} />}
                        {libelleEspeceAnimale(lot.especeAnimale)}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">{lot.quantiteInitiale}</TableCell>
                    <TableCell className="text-right font-bold">
                      {(() => {
                        // Bug feedback testeur 2026-05-26 (cmpmr3837, cmpm7cssg)
                        // — on affiche l'effectif RECONSTITUÉ à partir des
                        // mouvements (initial + naissances − abattages), avec
                        // le détail en infobulle, au lieu du compteur stocké
                        // qui ne se décrémentait pas des abattages.
                        const l = lot as typeof lot & {
                          naissancesVivantes?: number
                          abattagesTotal?: number
                          mouvementsEffectif?: number
                        }
                        const naissances = l.naissancesVivantes ?? 0
                        const abattages = l.abattagesTotal ?? 0
                        const notes = l.mouvementsEffectif ?? 0
                        const effectif = tetesPresentes(lot)
                        const parts = [`${lot.quantiteInitiale} initial`]
                        if (naissances > 0) parts.push(`+${naissances} naissance(s)`)
                        if (abattages > 0) parts.push(`−${abattages} abattage(s)`)
                        if (notes !== 0) parts.push(`${notes > 0 ? "+" : "−"}${Math.abs(notes)} noté(s) sur la fiche du lot`)
                        // QA cmsjhki8e — quand le compteur stocké est plus bas
                        // que initial + naissances − abattages (ventes/pertes
                        // saisies sans événement tracé), l'équation du détail
                        // ne bouclait pas : « 7 initial +32 naissances →
                        // effectif 19 ». On affiche l'écart comme sorties non
                        // détaillées pour que le total colle à l'effectif.
                        const sortiesImplicites = lot.quantiteInitiale + naissances - abattages + notes - effectif
                        if (sortiesImplicites < 0) parts.push(`+${-sortiesImplicites} avec leur fiche`)
                        if (sortiesImplicites > 0) parts.push(`−${sortiesImplicites} sortie(s) non détaillée(s) (ventes, pertes…)`)
                        const title = parts.length > 1
                          ? `Mouvements : ${parts.join("  ")}  →  effectif ${effectif}`
                          : `Effectif ${effectif} (aucun mouvement enregistré)`
                        return (
                          <span title={title} className="inline-flex items-center gap-1 cursor-help">
                            {effectif}
                            {(naissances > 0 || abattages > 0 || notes !== 0) && (
                              <span className="text-muted-foreground text-[10px] font-normal">ⓘ</span>
                            )}
                          </span>
                        )
                      })()}
                    </TableCell>
                    <TableCell>{lot.dateArrivee ? jourAffiche(lot.dateArrivee) : '-'}</TableCell>
                    <TableCell>
                      {lot.parcelleGeo ? (
                        <Link href={lienCarteElevage(lot.parcelleGeo.id)} className="inline-flex items-center gap-1 text-amber-700 hover:text-amber-900 hover:underline">
                          <MapIcon className="h-3 w-3" />
                          {lot.parcelleGeo.nom}
                        </Link>
                      ) : (
                        <ParcelleAssignButton lotId={lot.id} parcelles={parcelles} onAssigned={fetchData} />
                      )}
                    </TableCell>
                    <TableCell className="text-right">{lot.prixAchatTotal != null ? `${formatNombre(lot.prixAchatTotal, 2)} ${symbole}` : '-'}</TableCell>
                    <TableCell><Badge className={STATUT_COLORS[lot.statut] || ''}>{labelStatutLot(lot.statut)}</Badge></TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        <TooltipProvider delayDuration={100}>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                aria-label={`Modifier le lot ${nomLigneLot(lot)}`}
                                onClick={() => handleEditLot(lot)}
                                className="p-1.5 rounded-md transition-colors bg-slate-100 text-slate-400 hover:bg-amber-100 hover:text-amber-700"
                              >
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent>Modifier le lot</TooltipContent>
                          </Tooltip>
                          {lot.statut === 'actif' && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  onClick={() => ouvrirComposition(lot)}
                                  className="p-1.5 rounded-md transition-colors bg-slate-100 text-slate-400 hover:bg-emerald-100 hover:text-emerald-700"
                                  aria-label={`Ajouter ou retirer des animaux du lot ${nomLigneLot(lot)}`}
                                >
                                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>Ajouter / retirer des animaux</TooltipContent>
                            </Tooltip>
                          )}
                          {lot.statut === 'actif' && partCollectiveLot(lot) > 0 && capacites(coerceFiliere(lot.especeAnimale.filiere)).abattage && estAbattable(lot) && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  aria-label={`Enregistrer un abattage depuis le lot ${nomLigneLot(lot)}`}
                                  onClick={() => { setAbatLotForm(nouvelAbattageLot()); setAbatLotDialog(lot) }}
                                  className="p-1.5 rounded-md transition-colors bg-slate-100 text-slate-400 hover:bg-red-100 hover:text-red-600"
                                >
                                  <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>Abattage</TooltipContent>
                            </Tooltip>
                          )}
                          {lot.statut === 'actif' && (
                            <>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                    type="button"
                                    aria-label={`Réformer le lot ${nomLigneLot(lot)}`}
                                    disabled={!peutEcrire}
                                    onClick={() => handleReformerLot(lot)}
                                    className="p-1.5 rounded-md transition-colors bg-slate-100 text-slate-400 hover:bg-orange-100 hover:text-orange-700"
                                  >
                                    <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent>Réformer le lot</TooltipContent>
                              </Tooltip>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                    type="button"
                                    aria-label={`Clôturer le lot ${nomLigneLot(lot)}`}
                                    disabled={!peutEcrire}
                                    onClick={() => handleCloturerLot(lot)}
                                    className="p-1.5 rounded-md transition-colors bg-slate-100 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent>Clôturer (terminé)</TooltipContent>
                              </Tooltip>
                            </>
                          )}
                          {lot.statut !== 'actif' && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  aria-label={`Réactiver le lot ${nomLigneLot(lot)}`}
                                  disabled={!peutEcrire}
                                  onClick={() => handleReactiverLot(lot)}
                                  className="p-1.5 rounded-md transition-colors bg-slate-100 text-slate-400 hover:bg-green-100 hover:text-green-700"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>Réactiver (repasser en actif)</TooltipContent>
                            </Tooltip>
                          )}
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                aria-label={`Supprimer le lot ${nomLigneLot(lot)}`}
                                disabled={!peutEcrire}
                                onClick={() => handleSupprimerLot(lot)}
                                className="p-1.5 rounded-md transition-colors bg-slate-100 text-slate-400 hover:bg-red-100 hover:text-red-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent>Supprimer le lot</TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {lots.length === 0 && (
                  <TableRow><TableCell colSpan={9} className="text-center py-8 text-muted-foreground">{nonCharge ? LISTE_NON_CHARGEE : "Aucun lot enregistré"}</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
            </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Dialog abattage lot */}
      <Dialog open={!!abatLotDialog} onOpenChange={(open) => { if (!open) setAbatLotDialog(null) }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Scissors className="h-5 w-5 text-red-500" />
              Abattage depuis un lot
            </DialogTitle>
            <DialogDescription>
              {abatLotDialog?.nom || `Lot #${abatLotDialog?.id}`} — {abatLotDialog?.especeAnimale.nom}
              {abatLotDialog && (() => {
                const collectif = partCollectiveLot(abatLotDialog)
                const fiches = abatLotDialog.nominatifsActifs ?? 0
                return (
                  <>
                    {` (${collectif} tête${collectif > 1 ? "s" : ""} collective${collectif > 1 ? "s" : ""} présente${collectif > 1 ? "s" : ""})`}
                    {fiches > 0 && (
                      <span className="block">
                        {fiches > 1
                          ? `Les ${fiches} fiches nominatives rattachées s'abattent depuis leur fiche.`
                          : "La fiche nominative rattachée s'abat depuis sa fiche."}
                      </span>
                    )}
                  </>
                )
              })()}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAbatLotSubmit} className="space-y-4">
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label>Date</Label>
                <Input type="date" required max={todayLocalISO()} value={abatLotForm.date} onChange={(e) => setAbatLotForm(f => ({ ...f, date: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Quantité *</Label>
                <ChampNombre entier min="1" max={abatLotDialog ? partCollectiveLot(abatLotDialog) || undefined : undefined} value={abatLotForm.quantite} onChange={(e) => setAbatLotForm(f => ({ ...f, quantite: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Destination *</Label>
                <Select value={abatLotForm.destination} onValueChange={(v) => setAbatLotForm(f => ({ ...f, destination: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto_consommation">Auto-conso</SelectItem>
                    <SelectItem value="vente">Vente</SelectItem>
                    <SelectItem value="don">Don</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Poids vif total (kg)</Label>
                <ChampNombre step="0.1" value={abatLotForm.poidsVif} onChange={(e) => setAbatLotForm(f => ({ ...f, poidsVif: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Poids carcasse total (kg)</Label>
                <ChampNombre step="0.1" value={abatLotForm.poidsCarcasse} onChange={(e) => setAbatLotForm(f => ({ ...f, poidsCarcasse: e.target.value }))} />
              </div>
            </div>
            {abatLotForm.destination === 'vente' && (
              <div className="space-y-2">
                <Label>Prix de vente total ({symbole})</Label>
                <ChampNombre step="0.01" value={abatLotForm.prixVente} onChange={(e) => setAbatLotForm(f => ({ ...f, prixVente: e.target.value }))} />
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Lieu</Label>
                <Input value={abatLotForm.lieu} onChange={(e) => setAbatLotForm(f => ({ ...f, lieu: e.target.value }))} placeholder="Abattoir, à la ferme…" />
              </div>
              <div className="space-y-2">
                <Label>N° de l’abattoir</Label>
                <Input
                  value={abatLotForm.nEtablissementDestination}
                  onChange={(e) => setAbatLotForm(f => ({ ...f, nEtablissementDestination: e.target.value }))}
                  placeholder="(optionnel)"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Notes</Label>
              <Textarea value={abatLotForm.notes} onChange={(e) => setAbatLotForm(f => ({ ...f, notes: e.target.value }))} rows={2} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setAbatLotDialog(null)}>Annuler</Button>
              <Button type="submit" className="bg-red-600 hover:bg-red-700" disabled={isSavingAbatLot}>{isSavingAbatLot ? "Enregistrement..." : "Enregistrer l'abattage"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function ParcelleAssignButton({ lotId, parcelles, onAssigned }: { lotId: number; parcelles: Parcelle[]; onAssigned: () => void }) {
  const { toast } = useToast()
  const peutEcrire = usePeutEcrire()
  const [open, setOpen] = React.useState(false)

  if (parcelles.length === 0 || !peutEcrire) return <span className="text-muted-foreground text-xs">-</span>

  const handleAssign = async (parcelleGeoId: string) => {
    try {
      const res = await fetch('/api/elevage/lots', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: lotId, parcelleGeoId }),
      })
      if (!res.ok) throw new Error()
      toast({ title: "Parcelle assignée" })
      setOpen(false)
      onAssigned()
    } catch {
      toast({ variant: "destructive", title: "Erreur" })
    }
  }

  return (
    <Select open={open} onOpenChange={setOpen} onValueChange={handleAssign}>
      <SelectTrigger className="h-7 w-[130px] text-xs border-dashed">
        <SelectValue placeholder="Assigner..." />
      </SelectTrigger>
      <SelectContent>
        {parcelles.map(p => <SelectItem key={p.id} value={p.id}>{p.nom}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}
