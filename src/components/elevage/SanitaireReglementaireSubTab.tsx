"use client"

import { useLecture } from "@/hooks/use-chargement"
import * as React from "react"
import { urlApercu } from "@/lib/apercu-document"
import { AlertTriangle, Archive, Check, Download, ExternalLink, FileSpreadsheet, FileText, History, Loader2, Pencil, Plus, RotateCcw, Send, Trash2, Upload } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { useToast } from "@/hooks/use-toast"
import { usePeutEcrire, ZoneSaisie } from "@/components/exploitation/ZoneSaisie"
import { useAnneeSousOnglet } from "@/hooks/use-annee-sous-onglet"
import { useFiliereSelection, capacitesSelection } from "@/lib/elevage/filiere-context"
import {
  LABELS_TYPE_JUSTIFICATIF_ALIMENT,
  TYPES_JUSTIFICATIF_ALIMENT,
  type TypeJustificatifAliment,
} from "@/lib/elevage/justificatifs-aliments"
import {
  LABELS_TYPE_JUSTIFICATIF_EQUARRISSAGE,
  TYPES_JUSTIFICATIF_EQUARRISSAGE,
  optionsMortalitesBon,
  type TypeJustificatifEquarrissage,
} from "@/lib/elevage/justificatifs-equarrissage"
import { confirmDialog } from "@/lib/global-dialog"
import { useDerniereDemande } from "@/hooks/use-derniere-demande"
import { lectureRatee, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { exigerReponse } from "@/lib/elevage/liste-non-chargee"
import { CANAL_HORS_GLEBA, declarationATraiter } from "@/lib/elevage/declarations-constantes"
import { SyntheseSanitaireCheptel } from "@/components/elevage/SyntheseSanitaireCheptel"
import { ChampDecimal, ChampNombre } from "@/components/ui/champ-decimal"
import { lireNombreSaisi, versSaisieNombre } from "@/lib/saisie/nombre"
import { ListeRepliable } from "@/components/ui/liste-repliable"
import { formatNombre, todayLocalISO } from "@/lib/format-utils"
import { lotMedicamentPerime } from "@/lib/elevage/stock-medicament"
import { jourCivilStocke, jourAffiche } from "@/lib/jour-civil"

type Produit = { id: string; nom: string; amm: string | null; especesCibles?: string[] }

// Codes d'espèces (referentiel produits) par filière d'atelier, pour ne
// proposer que des produits pertinents dans la pharmacie (2026-07-25).
const CODES_PHARMACIE: Record<string, string[]> = {
  compagnie: ["chien", "chat"],
  equin: ["équin"],
  nac: ["lapin"],
}
type Stock = { id: string; produitId: string; numeroLot: string; quantite: number; unite: string; datePeremption: string | null; ordonnanceUrl: string | null; produit: Produit | null }
type Prophylaxie = { id: string; type: string; datePrevue: string; dateRealisee: string | null; statut: string; organisme: string | null; resultat: string | null }
type AlimentJustificatifOption = { id: string; nom: string }
type JustificatifAliment = {
  id: string
  typeDocument: TypeJustificatifAliment
  dateDocument: string
  alimentId: string | null
  aliment: AlimentJustificatifOption | null
  reference: string | null
  fournisseur: string | null
  numeroLot: string | null
  fichierUrl: string | null
  nomFichier: string | null
  tailleOctets: number | null
  empreinteSha256: string | null
  notes: string | null
  archivedAt: string | null
}
type MortaliteOption = {
  id: number
  nom: string | null
  identifiant: string | null
  causeSortie: string | null
  dateSortie: string
  especeAnimale: { id: string; nom: string }
  lot: { id: number; nom: string | null } | null
}
type MortaliteLot = { id: string; lotId: number; lot: string; espece: string; date: string; quantite: number; precision: string | null }
type JustificatifEquarrissage = {
  id: string
  typeDocument: TypeJustificatifEquarrissage
  dateEnlevement: string
  nombreAnimauxNonIdentifies: number
  typeAnimauxNonIdentifies: string | null
  reference: string | null
  prestataire: string | null
  fichierUrl: string | null
  nomFichier: string | null
  tailleOctets: number | null
  empreinteSha256: string | null
  notes: string | null
  archivedAt: string | null
  animaux: Array<{
    animalId: number
    animal: {
      id: number
      identifiant: string | null
      nom: string | null
      dateSortie: string | null
      causeSortie: string | null
      especeAnimale: { nom: string }
    }
  }>
}
type Declaration = {
  key: string
  type: "NAISSANCE" | "ENTREE" | "SORTIE" | "MORTALITE"
  categorie: "BOVIN" | "OVIN" | "CAPRIN"
  organisme: string
  dateEvenement: string
  dateEcheance: string
  joursRestants: number
  statut: "A_COMPLETER" | "A_DECLARER" | "HORS_DELAI" | "TRANSMISE" | "ACCEPTEE" | "REJETEE" | "ANNULEE"
  libelle: string
  espece: string
  cible: string
  sourceUrl: string
  anomalies: string[]
  transmisAt: string | null
  canalTransmission: string | null
  referenceTransmission: string | null
  modifieeApresTransmission: boolean
}
type DeclarationResume = {
  total: number
  aCompleter: number
  aDeclarer: number
  horsDelai: number
  transmises: number
  modifieesApresTransmission: number
}
type PreparationCirculation = {
  numeroDocumentEde: string
  typeExploitationEde: string
  categorieAnimaux: string
  indicatifsMarquage: string
  tiersNom: string
  tiersNumeroEde: string
  tiersSiren: string
  tiersAdresse: string
  numeroAgrementSanitaire: string
  transporteurNom: string
  numeroTransporteur: string
  immatriculationVehicule: string
  motifMouvement: string
  contactDepart: string
  contactArrivee: string
  notes: string
}
type EvenementReglementaire = {
  id: string
  action: string
  actorUserId: string
  actorLabel: string
  statutAvant: string | null
  statutApres: string | null
  snapshotHash: string | null
  metadata: Record<string, unknown> | null
  createdAt: string
}
type ArchiveRegistre = {
  id: string
  annee: number
  periodeDebut: string
  periodeFin: string
  genereLe: string
  snapshotHash: string
  archiveSha256: string
  tailleOctets: number
  nomFichier: string
  annexesIncluses: number
  annexesSignalees: number
  createdAt: string
}

// Jour local du navigateur : en UTC, le jour par défaut restait la veille
// entre minuit et 1 h ou 2 h (inventaire du jour impossible).
const dateISO = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
/** Le dialogue s'ouvre vide : le lot saisi avant, d'un autre atelier, y restait prérempli sans son produit. */
const STOCK_VIDE = { produitId: "", numeroLot: "", quantite: "", unite: "mL", datePeremption: "", ordonnanceUrl: "", fournisseur: "", notes: "" }

const justificatifAlimentVide = {
  id: null as string | null,
  typeDocument: "FACTURE" as TypeJustificatifAliment,
  dateDocument: dateISO(),
  alimentId: "",
  reference: "",
  fournisseur: "",
  numeroLot: "",
  fichierUrl: "",
  nomFichier: "",
  notes: "",
}
const justificatifEquarrissageVide = {
  id: null as string | null,
  typeDocument: "BON_ENLEVEMENT" as TypeJustificatifEquarrissage,
  dateEnlevement: dateISO(),
  animalIds: [] as number[],
  nombreAnimauxNonIdentifies: "",
  typeAnimauxNonIdentifies: "",
  reference: "",
  prestataire: "",
  fichierUrl: "",
  nomFichier: "",
  notes: "",
}
const preparationCirculationVide: PreparationCirculation = {
  numeroDocumentEde: "",
  typeExploitationEde: "",
  categorieAnimaux: "",
  indicatifsMarquage: "",
  tiersNom: "",
  tiersNumeroEde: "",
  tiersSiren: "",
  tiersAdresse: "",
  numeroAgrementSanitaire: "",
  transporteurNom: "",
  numeroTransporteur: "",
  immatriculationVehicule: "",
  motifMouvement: "",
  contactDepart: "",
  contactArrivee: "",
  notes: "",
}
const statutDeclarationLabel: Record<Declaration["statut"], string> = {
  A_COMPLETER: "À compléter",
  A_DECLARER: "À déclarer",
  HORS_DELAI: "Hors délai",
  TRANSMISE: "Transmise",
  ACCEPTEE: "Acceptée",
  REJETEE: "Rejetée",
  ANNULEE: "Sans objet",
}
const actionReglementaireLabel: Record<string, string> = {
  STATUT_MODIFIE: "Statut modifié",
  EXPORT_CSV_GENERE: "Export CSV généré",
  DOCUMENT_CIRCULATION_PREPARE: "Préparation de circulation enregistrée",
  DOCUMENT_CIRCULATION_GENERE: "Fiche de circulation générée",
  INVENTAIRE_CHEPTEL_GENERE: "Inventaire généré",
  REGISTRE_COMPLET_GENERE: "Registre complet généré",
  REGISTRE_SANITAIRE_GENERE: "Registre sanitaire généré",
  REGISTRE_MOUVEMENTS_GENERE: "Registre des mouvements généré",
  CADRE_LIEU_CREE: "Lieu de détention ajouté",
  CADRE_LIEU_MODIFIE: "Lieu de détention modifié",
  CADRE_LIEU_ARCHIVE: "Lieu de détention archivé",
  CADRE_LIEU_REACTIVE: "Lieu de détention réactivé",
  CADRE_INTERVENANT_CREE: "Intervenant ajouté",
  CADRE_INTERVENANT_MODIFIE: "Intervenant modifié",
  CADRE_INTERVENANT_ARCHIVE: "Intervenant archivé",
  CADRE_INTERVENANT_REACTIVE: "Intervenant réactivé",
  JUSTIFICATIF_ALIMENT_CREE: "Justificatif d’aliment ajouté",
  JUSTIFICATIF_ALIMENT_MODIFIE: "Justificatif d’aliment modifié",
  JUSTIFICATIF_ALIMENT_ARCHIVE: "Justificatif d’aliment archivé",
  JUSTIFICATIF_ALIMENT_REACTIVE: "Justificatif d’aliment réactivé",
  JUSTIFICATIF_EQUARRISSAGE_CREE: "Bon d’équarrissage ajouté",
  JUSTIFICATIF_EQUARRISSAGE_MODIFIE: "Bon d’équarrissage modifié",
  JUSTIFICATIF_EQUARRISSAGE_ARCHIVE: "Bon d’équarrissage archivé",
  JUSTIFICATIF_EQUARRISSAGE_REACTIVE: "Bon d’équarrissage réactivé",
  REGISTRE_COMPLET_ARCHIVE: "Dossier réglementaire archivé",
  REGISTRE_COMPLET_ARCHIVE_TELECHARGE: "Archive réglementaire téléchargée",
}

export function SanitaireReglementaireSubTab({ year }: { year?: number } = {}) {
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const filiereSel = useFiliereSelection()
  const caps = capacitesSelection(filiereSel)
  // Registres BDNI / prophylaxies réglementaires = rente. Pour compagnie/équin/
  // NAC on garde la pharmacie (produits filtrés) et des rappels sanitaires
  // génériques (vaccination, vermifuge, visite véto).
  const codesFiliere =
    filiereSel === "toutes" || filiereSel === "rente" ? null : CODES_PHARMACIE[filiereSel] ?? []
  const [stocks, setStocks] = React.useState<Stock[]>([])
  const [prophylaxies, setProphylaxies] = React.useState<Prophylaxie[]>([])
  const [produits, setProduits] = React.useState<Produit[]>([])
  const [aliments, setAliments] = React.useState<AlimentJustificatifOption[]>([])
  const [justificatifsAliments, setJustificatifsAliments] = React.useState<JustificatifAliment[]>([])
  const [mortalites, setMortalites] = React.useState<MortaliteOption[]>([])
  const [mortalitesLots, setMortalitesLots] = React.useState<MortaliteLot[]>([])
  const [justificatifsEquarrissage, setJustificatifsEquarrissage] =
    React.useState<JustificatifEquarrissage[]>([])
  const [stockOpen, setStockOpen] = React.useState(false)
  const [proOpen, setProOpen] = React.useState(false)
  const [justificatifOpen, setJustificatifOpen] = React.useState(false)
  const [justificatifLoading, setJustificatifLoading] = React.useState(false)
  const [justificatifForm, setJustificatifForm] = React.useState(justificatifAlimentVide)
  const [justificatifFile, setJustificatifFile] = React.useState<File | null>(null)
  const [equarrissageOpen, setEquarrissageOpen] = React.useState(false)
  const [equarrissageLoading, setEquarrissageLoading] = React.useState(false)
  const [equarrissageForm, setEquarrissageForm] =
    React.useState(justificatifEquarrissageVide)
  const [equarrissageFile, setEquarrissageFile] = React.useState<File | null>(null)
  // Exercice consulté : celui de l'en-tête, les autres pour une reprise
  // d'historique (signalement 2026-09-25 : un éleveur ressaisissant 2021-2025
  // ne pouvait ni voir ni solder les déclarations de ces années).
  const { annee, setAnnee, annees } = useAnneeSousOnglet(year, 10)
  // Exercice affiché en ce moment, lu par les traitements longs lancés sur un autre.
  const anneeAffichee = React.useRef(annee)
  anneeAffichee.current = annee
  const [declarations, setDeclarations] = React.useState<Declaration[]>([])
  const [declarationResume, setDeclarationResume] = React.useState<DeclarationResume | null>(null)
  const [declarationsLoading, setDeclarationsLoading] = React.useState(true)
  const [transmissionOpen, setTransmissionOpen] = React.useState(false)
  const [isSavingTransmission, setIsSavingTransmission] = React.useState(false)
  const [declarationSelectionnee, setDeclarationSelectionnee] = React.useState<Declaration | null>(null)
  const [inventaireDate, setInventaireDate] = React.useState(dateISO())
  const [circulationOpen, setCirculationOpen] = React.useState(false)
  const [circulationLoading, setCirculationLoading] = React.useState(false)
  const [circulationForm, setCirculationForm] = React.useState<PreparationCirculation>(preparationCirculationVide)
  const [circulationAnomalies, setCirculationAnomalies] = React.useState<string[]>([])
  const [historiqueOpen, setHistoriqueOpen] = React.useState(false)
  const [historiqueLoading, setHistoriqueLoading] = React.useState(false)
  const [historique, setHistorique] = React.useState<EvenementReglementaire[]>([])
  const [historiqueTitre, setHistoriqueTitre] = React.useState("")
  const [historiqueEchec, setHistoriqueEchec] = React.useState(false)
  const nouvelleLectureHistorique = useDerniereDemande()
  const [archivesRegistre, setArchivesRegistre] = React.useState<ArchiveRegistre[]>([])
  const [archivageLoading, setArchivageLoading] = React.useState(false)
  const [transmissionForm, setTransmissionForm] = React.useState({
    transmisAt: dateISO(),
    canalTransmission: "Portail EDE",
    referenceTransmission: "",
    notes: "",
  })
  const [stockForm, setStockForm] = React.useState(STOCK_VIDE)
  const [isSavingStock, setIsSavingStock] = React.useState(false)
  const [correction, setCorrection] = React.useState<{ stock: Stock; quantite: string; datePeremption: string } | null>(null)
  const [correctionEnCours, setCorrectionEnCours] = React.useState(false)
  const [erreurCorrection, setErreurCorrection] = React.useState<string | null>(null)
  const [proForm, setProForm] = React.useState({ type: "", datePrevue: dateISO(), organisme: "", notes: "" })
  const [isSavingPro, setIsSavingPro] = React.useState(false)
  const [numeroEde, setNumeroEde] = React.useState("")
  const [numeroEdeSaving, setNumeroEdeSaving] = React.useState(false)

  // Un numéro non lu ne se montre pas vide : on le retaperait, parfois faux.
  const exploitationLue = useListesDeChoix(React.useCallback(() => lireListesDeChoix({
    "numéro EDE": { url: "/api/exploitation", recevoir: (json) => setNumeroEde((json as { data?: { numeroEde?: string | null } } | null)?.data?.numeroEde ?? "") },
  }), []))
  /** Registres que la dernière lecture n'a pas pu rendre. */
  const [registresNonLus, setRegistresNonLus] = React.useState<string[]>([])

  async function enregistrerNumeroEde() {
    if (!numeroEde.trim()) {
      toast({ variant: "destructive", title: "Numéro EDE requis" })
      return
    }
    setNumeroEdeSaving(true)
    try {
      const response = await fetch("/api/exploitation", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ numeroEde }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) throw new Error(payload?.error || "Impossible d’enregistrer le numéro EDE")
      setNumeroEde(payload.data.numeroEde)
      toast({ title: "Numéro EDE enregistré", description: "Les déclarations ont été recalculées." })
      await reload()
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Numéro EDE non enregistré",
        description: error instanceof Error ? error.message : "Erreur inconnue",
      })
    } finally {
      setNumeroEdeSaving(false)
    }
  }

  // Lectures du registre pour l'exercice et la filière affichés : la dernière
  // demande gagne, et les listes d'un autre exercice ne restent pas affichées
  // pendant le chargement (archive téléchargée ou bon d'enlèvement rattaché à
  // l'exercice précédent).
  const { recharger: reload } = useLecture(
    `sanitaire:${annee}:${filiereSel}`,
    async (signal) => {
      const nonLus: string[] = []
      const lire = async (nom: string, url: string) => {
        const reponse = await fetch(url, { signal })
        if (reponse.ok) return reponse.json()
        if (lectureRatee(reponse)) nonLus.push(nom)
        return null
      }
      const [s, p, produitsLus, declarationsLues, alimentsLus, justificatifsLus, mortalitesLues, equarrissageLu, archivesLues] = await Promise.all([
        lire('pharmacie', '/api/elevage/stock-medicaments'),
        lire('prophylaxies', '/api/elevage/prophylaxies'),
        lire('médicaments du catalogue', '/api/elevage/produits-veterinaires'),
        lire('déclarations', `/api/elevage/declarations-reglementaires?year=${annee}`),
        lire('aliments', '/api/elevage/aliments'),
        lire('justificatifs d’aliments', `/api/elevage/justificatifs-aliments?year=${annee}`),
        // Équarrissage : animaux de rente seulement, comme le registre.
        lire('mortalités', `/api/elevage/mortalites?annee=${annee}&filiere=${filiereSel === "toutes" ? "rente" : filiereSel}`),
        lire('bons d’enlèvement', `/api/elevage/justificatifs-equarrissage?year=${annee}`),
        lire('archives', `/api/elevage/registres-archives?year=${annee}`),
      ])
      return { s, p, produitsLus, declarationsLues, alimentsLus, justificatifsLus, mortalitesLues, equarrissageLu, archivesLues, nonLus }
    },
    (reponse) => {
      if (reponse.etat === "chargement") {
        setDeclarationsLoading(true)
        if (!reponse.rafraichissement) {
          setJustificatifsAliments([])
          setMortalites([])
          setMortalitesLots([])
          setJustificatifsEquarrissage([])
          setArchivesRegistre([])
          setDeclarations([])
        }
        return
      }
      setDeclarationsLoading(false)
      if (reponse.etat === "erreur") { setRegistresNonLus(["registres sanitaires"]); return }
      const lu = reponse.donnees
      setRegistresNonLus(lu.nonLus)
      if (lu.s) setStocks(lu.s.data)
      if (lu.p) setProphylaxies(lu.p.data)
      if (lu.produitsLus) setProduits(lu.produitsLus.data)
      if (lu.alimentsLus) {
        setAliments(lu.alimentsLus.data.map((aliment: AlimentJustificatifOption) => ({ id: aliment.id, nom: aliment.nom })))
      }
      if (lu.justificatifsLus) setJustificatifsAliments(lu.justificatifsLus.data)
      if (lu.mortalitesLues) {
        setMortalites(lu.mortalitesLues.data)
        setMortalitesLots(lu.mortalitesLues.lots ?? [])
      }
      if (lu.equarrissageLu) setJustificatifsEquarrissage(lu.equarrissageLu.data)
      if (lu.archivesLues) setArchivesRegistre(lu.archivesLues.data)
      if (lu.declarationsLues) {
        setDeclarations(lu.declarationsLues.declarations)
        setDeclarationResume(lu.declarationsLues.resume)
      }
    },
  )

  async function archiverRegistreComplet() {
    setArchivageLoading(true)
    try {
      const response = await fetch(
        `/api/elevage/registre-elevage-complet?year=${annee}&format=archive`,
      )
      if (!response.ok) {
        const payload = await response.json().catch(() => null)
        throw new Error(payload?.error || "Impossible de constituer l’archive")
      }
      const blob = await response.blob()
      const disposition = response.headers.get("content-disposition") || ""
      const nomFichier =
        /filename="([^"]+)"/.exec(disposition)?.[1]
        || `dossier-reglementaire-elevage-${annee}.zip`
      const url = URL.createObjectURL(blob)
      const lien = document.createElement("a")
      lien.href = url
      lien.download = nomFichier
      document.body.appendChild(lien)
      lien.click()
      lien.remove()
      URL.revokeObjectURL(url)

      const archivesResponse = await fetch(
        `/api/elevage/registres-archives?year=${annee}`,
      )
      // L'exercice a pu changer pendant l'archivage : la liste de l'exercice
      // archivé ne remplace pas celle de l'exercice affiché (équipe debug, D200).
      if (archivesResponse.ok && anneeAffichee.current === annee) {
        setArchivesRegistre((await archivesResponse.json()).data)
      }
      toast({
        title: `Dossier réglementaire ${annee} archivé`,
        description:
          "Le ZIP contient le registre, son manifeste d’intégrité et les pièces privées disponibles.",
      })
    } catch (erreur) {
      toast({
        variant: "destructive",
        title: "Archive non créée",
        description: erreur instanceof Error ? erreur.message : "Erreur inattendue",
      })
    } finally {
      setArchivageLoading(false)
    }
  }

  async function saveStock(e: React.FormEvent) {
    e.preventDefault()
    if (isSavingStock) return
    // QA cmswtt0ee — filet FormData (motif cmsogkqpf) : le DOM gagne s'il
    // porte une valeur, sinon l'état React ; une saisie qui ne déclenche pas
    // onChange partait en NULL. Lu avant tout await (currentTarget est
    // remis à null après).
    const champPeremption = (e.currentTarget as HTMLFormElement)
      .elements.namedItem("datePeremption") as HTMLInputElement | null
    if (champPeremption?.validity?.badInput) {
      return toast({ variant: 'destructive', title: 'Date de péremption incomplète', description: 'Saisissez jj/mm/aaaa ou utilisez le calendrier.' })
    }
    const peremptionSoumise = (champPeremption?.value || "").trim() || stockForm.datePeremption
    setIsSavingStock(true)
    try {
      const res = await fetch('/api/elevage/stock-medicaments', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...stockForm, quantite: Number(stockForm.quantite), datePeremption: peremptionSoumise || null, ordonnanceUrl: stockForm.ordonnanceUrl || null }),
      })
      if (!res.ok) return toast({ variant: 'destructive', title: 'Stock non enregistré', description: (await res.json()).error })
      // Lot déjà en pharmacie : la quantité saisie s'est ajoutée au reste.
      const reponse = await res.json().catch(() => null)
      const ajout = reponse?.ajout as { avant: number; ajoute: number; apres: number; unite?: string } | undefined
      setStockOpen(false); await reload()
      toast(ajout
        ? { title: 'Lot complété', description: `Ce lot était déjà en pharmacie : ${formatNombre(ajout.ajoute, 3)} ${ajout.unite ?? stockForm.unite} ajouté(s) aux ${formatNombre(ajout.avant, 3)} restants, soit ${formatNombre(ajout.apres, 3)} ${ajout.unite ?? stockForm.unite}. Pour corriger une quantité, utilisez le crayon du lot.` }
        : { title: 'Stock de médicament enregistré' })
    } finally {
      setIsSavingStock(false)
    }
  }

  async function savePro(e: React.FormEvent) {
    e.preventDefault()
    if (isSavingPro) return
    setIsSavingPro(true)
    try {
      const res = await fetch('/api/elevage/prophylaxies', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(proForm),
      })
      if (!res.ok) return toast({ variant: 'destructive', title: 'Échéance non enregistrée', description: (await res.json()).error })
      setProOpen(false); await reload()
      toast({ title: 'Prophylaxie ajoutée à l’agenda' })
    } catch {
      toast({ variant: 'destructive', title: 'Échéance non enregistrée', description: 'Vérifiez votre connexion, puis réessayez.' })
    } finally {
      setIsSavingPro(false)
    }
  }

  function ouvrirJustificatif(justificatif?: JustificatifAliment) {
    setJustificatifForm(justificatif ? {
      id: justificatif.id,
      typeDocument: justificatif.typeDocument,
      dateDocument: jourCivilStocke(justificatif.dateDocument) ?? '',
      alimentId: justificatif.alimentId ?? "",
      reference: justificatif.reference ?? "",
      fournisseur: justificatif.fournisseur ?? "",
      numeroLot: justificatif.numeroLot ?? "",
      fichierUrl: justificatif.fichierUrl ?? "",
      nomFichier: justificatif.nomFichier ?? "",
      notes: justificatif.notes ?? "",
    } : { ...justificatifAlimentVide, dateDocument: dateISO() })
    setJustificatifFile(null)
    setJustificatifOpen(true)
  }

  async function saveJustificatifAliment(e: React.FormEvent) {
    e.preventDefault()
    setJustificatifLoading(true)
    try {
      let fichierUrl = justificatifForm.fichierUrl
      let nomFichier = justificatifForm.nomFichier
      if (justificatifFile) {
        const uploadBody = new FormData()
        uploadBody.append("file", justificatifFile)
        const uploadResponse = await fetch("/api/upload/justificatif", {
          method: "POST",
          body: uploadBody,
        })
        const uploadPayload = await uploadResponse.json()
        if (!uploadResponse.ok) {
          throw new Error(uploadPayload.error || "Téléversement impossible")
        }
        fichierUrl = uploadPayload.url
        nomFichier = uploadPayload.filename
      }

      const response = await fetch("/api/elevage/justificatifs-aliments", {
        method: justificatifForm.id ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: justificatifForm.id ?? undefined,
          data: {
            typeDocument: justificatifForm.typeDocument,
            dateDocument: justificatifForm.dateDocument,
            alimentId: justificatifForm.alimentId || null,
            reference: justificatifForm.reference || null,
            fournisseur: justificatifForm.fournisseur || null,
            numeroLot: justificatifForm.numeroLot || null,
            fichierUrl: fichierUrl || null,
            nomFichier: nomFichier || null,
            notes: justificatifForm.notes || null,
          },
        }),
      })
      const payload = await response.json()
      if (!response.ok) {
        throw new Error(payload.error || "Enregistrement impossible")
      }
      setJustificatifOpen(false)
      await reload()
      toast({
        title: justificatifForm.id
          ? "Justificatif d’aliment mis à jour"
          : "Justificatif d’aliment ajouté au registre",
      })
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Justificatif non enregistré",
        description: error instanceof Error ? error.message : "Erreur inconnue",
      })
    } finally {
      setJustificatifLoading(false)
    }
  }

  async function changerArchivageJustificatif(
    justificatif: JustificatifAliment,
    archived: boolean,
  ) {
    if (archived && !(await confirmDialog(
      "Archiver ce justificatif ? Le fichier et l’historique seront conservés.",
      { title: "Archiver le justificatif", confirmLabel: "Archiver" },
    ))) return

    const response = await fetch("/api/elevage/justificatifs-aliments", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: justificatif.id, archived }),
    })
    const payload = await response.json()
    if (!response.ok) {
      return toast({
        variant: "destructive",
        title: archived ? "Archivage impossible" : "Réactivation impossible",
        description: payload.error,
      })
    }
    await reload()
    toast({ title: archived ? "Justificatif archivé" : "Justificatif réactivé" })
  }

  // D392 — animaux déjà rattachés au bon ouvert : proposés même hors exercice.
  const [animauxDuBon, setAnimauxDuBon] = React.useState<JustificatifEquarrissage["animaux"][number]["animal"][]>([])
  const optionsMortalites = optionsMortalitesBon(mortalites, animauxDuBon)

  function ouvrirEquarrissage(justificatif?: JustificatifEquarrissage) {
    setAnimauxDuBon(justificatif ? justificatif.animaux.map((lien) => lien.animal) : [])
    setEquarrissageForm(justificatif ? {
      id: justificatif.id,
      typeDocument: justificatif.typeDocument,
      dateEnlevement: jourCivilStocke(justificatif.dateEnlevement) ?? '',
      animalIds: justificatif.animaux.map((lien) => lien.animalId),
      nombreAnimauxNonIdentifies: justificatif.nombreAnimauxNonIdentifies
        ? String(justificatif.nombreAnimauxNonIdentifies)
        : "",
      typeAnimauxNonIdentifies: justificatif.typeAnimauxNonIdentifies ?? "",
      reference: justificatif.reference ?? "",
      prestataire: justificatif.prestataire ?? "",
      fichierUrl: justificatif.fichierUrl ?? "",
      nomFichier: justificatif.nomFichier ?? "",
      notes: justificatif.notes ?? "",
    } : { ...justificatifEquarrissageVide, dateEnlevement: dateISO(), animalIds: [] })
    setEquarrissageFile(null)
    setEquarrissageOpen(true)
  }

  function basculerMortalite(animalId: number, checked: boolean) {
    setEquarrissageForm((form) => ({
      ...form,
      animalIds: checked
        ? [...form.animalIds, animalId]
        : form.animalIds.filter((id) => id !== animalId),
    }))
  }

  async function saveJustificatifEquarrissage(e: React.FormEvent) {
    e.preventDefault()
    setEquarrissageLoading(true)
    try {
      let fichierUrl = equarrissageForm.fichierUrl
      let nomFichier = equarrissageForm.nomFichier
      if (equarrissageFile) {
        const uploadBody = new FormData()
        uploadBody.append("file", equarrissageFile)
        const uploadResponse = await fetch("/api/upload/justificatif", {
          method: "POST",
          body: uploadBody,
        })
        const uploadPayload = await uploadResponse.json()
        if (!uploadResponse.ok) {
          throw new Error(uploadPayload.error || "Téléversement impossible")
        }
        fichierUrl = uploadPayload.url
        nomFichier = uploadPayload.filename
      }

      const response = await fetch("/api/elevage/justificatifs-equarrissage", {
        method: equarrissageForm.id ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: equarrissageForm.id ?? undefined,
          data: {
            typeDocument: equarrissageForm.typeDocument,
            dateEnlevement: equarrissageForm.dateEnlevement,
            animalIds: equarrissageForm.animalIds,
            nombreAnimauxNonIdentifies:
              Number(equarrissageForm.nombreAnimauxNonIdentifies) || 0,
            typeAnimauxNonIdentifies:
              equarrissageForm.typeAnimauxNonIdentifies || null,
            reference: equarrissageForm.reference || null,
            prestataire: equarrissageForm.prestataire || null,
            fichierUrl: fichierUrl || null,
            nomFichier: nomFichier || null,
            notes: equarrissageForm.notes || null,
          },
        }),
      })
      const payload = await response.json()
      if (!response.ok) {
        throw new Error(payload.error || "Enregistrement impossible")
      }
      setEquarrissageOpen(false)
      await reload()
      toast({
        title: equarrissageForm.id
          ? "Bon d’équarrissage mis à jour"
          : "Bon d’équarrissage ajouté au registre",
      })
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Bon non enregistré",
        description: error instanceof Error ? error.message : "Erreur inconnue",
      })
    } finally {
      setEquarrissageLoading(false)
    }
  }

  async function changerArchivageEquarrissage(
    justificatif: JustificatifEquarrissage,
    archived: boolean,
  ) {
    if (archived && !(await confirmDialog(
      "Archiver ce bon ? Le fichier, les rattachements et l’historique seront conservés.",
      { title: "Archiver le bon d’équarrissage", confirmLabel: "Archiver" },
    ))) return

    const response = await fetch("/api/elevage/justificatifs-equarrissage", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: justificatif.id, archived }),
    })
    const payload = await response.json()
    if (!response.ok) {
      return toast({
        variant: "destructive",
        title: archived ? "Archivage impossible" : "Réactivation impossible",
        description: payload.error,
      })
    }
    await reload()
    toast({ title: archived ? "Bon archivé" : "Bon réactivé" })
  }

  async function realisee(p: Prophylaxie) {
    const res = await fetch('/api/elevage/prophylaxies', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      // Le geste renvoie toute la ligne affichée : sa version part avec, pour qu'une
      // ligne périmée ne réécrive pas l'échéance corrigée ailleurs.
      body: JSON.stringify({ ...p, ...(typeof (p as { version?: unknown }).version === 'number' ? { versionLue: (p as { version?: number }).version } : {}), datePrevue: p.datePrevue, dateRealisee: new Date(), statut: 'realisee' }),
    })
    if (res.status === 409) toast({ variant: "destructive", title: "Échéance modifiée ailleurs", description: "La liste vient d'être relue : vérifiez la ligne, puis recommencez." })
    if (res.ok || res.status === 409) await reload()
  }

  // Signalement 2026-09-25 (éleveur caprin) — le refus de suppression d'un lot
  // lié à des soins (409) était avalé : clic sans effet, alerte « périmé »
  // impossible à éteindre. Le refus s'affiche et propose la mise au rebut.
  async function mettreAuRebut(s: Stock) {
    if (!(await confirmDialog(
      `Mettre au rebut le lot ${s.numeroLot} (${s.produit?.nom || s.produitId}) ? Son stock passe à zéro, la ligne reste au registre pour la traçabilité et l'alerte de péremption s'éteint.`,
      { title: "Mettre au rebut", confirmLabel: "Mettre au rebut" },
    ))) return
    const res = await fetch('/api/elevage/stock-medicaments', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: s.id, rebut: true }),
    })
    const payload = await res.json().catch(() => null)
    if (!res.ok) {
      toast({ variant: 'destructive', title: 'Mise au rebut impossible', description: payload?.error || `HTTP ${res.status}` })
      return
    }
    toast({ title: 'Lot mis au rebut', description: `${s.numeroLot} : stock à zéro, ligne conservée au registre.` })
    await reload()
  }

  const ouvrirCorrection = (s: Stock) => {
    setCorrection({ stock: s, quantite: versSaisieNombre(s.quantite), datePeremption: jourCivilStocke(s.datePeremption) ?? '' })
    setErreurCorrection(null)
  }

  // Quantité et péremption du lot, quel qu'il soit : seule la péremption se
  // corrigeait, et le message d'ajout renvoyait à une correction introuvable.
  async function corrigerLot(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!correction || correctionEnCours) return
    const champDate = e.currentTarget.elements.namedItem('peremption') as HTMLInputElement | null
    if (champDate?.validity?.badInput) return setErreurCorrection('Date de péremption incomplète : saisissez jj/mm/aaaa.')
    const quantite = lireNombreSaisi(correction.quantite)
    if (quantite === null || !(quantite >= 0)) return setErreurCorrection('Indiquez la quantité réellement en stock (0 si le flacon est vide).')
    const { stock } = correction
    setCorrectionEnCours(true)
    setErreurCorrection(null)
    try {
      const res = await fetch('/api/elevage/stock-medicaments', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: stock.id,
          ...(quantite !== stock.quantite ? { quantite, quantiteLue: stock.quantite } : {}),
          datePeremption: correction.datePeremption || null,
        }),
      })
      const payload = await res.json().catch(() => null)
      if (!res.ok) {
        setErreurCorrection(payload?.error || 'La correction n’a pas été enregistrée.')
        if (res.status === 409) await reload()
        return
      }
      setCorrection(null)
      toast({ title: 'Lot corrigé', description: `${stock.numeroLot} : ${formatNombre(quantite, 3)} ${stock.unite} en stock.` })
      await reload()
    } catch {
      setErreurCorrection('La réponse n’est pas arrivée. Fermez, relisez le lot, puis recommencez si besoin.')
    } finally {
      setCorrectionEnCours(false)
    }
  }

  async function supprimerStock(s: Stock) {
    if (!(await confirmDialog(
      `Supprimer définitivement le lot ${s.numeroLot} (${s.produit?.nom || s.produitId}), ${formatNombre(s.quantite, 3)} ${s.unite} en stock ? Pour un flacon jeté ou périmé, choisissez plutôt la mise au rebut : la ligne reste au registre.`,
      { title: "Supprimer le lot", confirmLabel: "Supprimer le lot", variant: "destructive" },
    ))) return
    const res = await fetch(`/api/elevage/stock-medicaments?id=${encodeURIComponent(s.id)}`, { method: 'DELETE' })
    if (res.ok) {
      toast({ title: 'Lot supprimé' })
      await reload()
      return
    }
    const payload = await res.json().catch(() => null)
    if (res.status === 409 && payload?.code === 'LIE_A_DES_SOINS') {
      if (await confirmDialog(
        `${payload.error}\n\nMettre ce lot au rebut maintenant ?`,
        { title: "Suppression impossible", confirmLabel: "Mettre au rebut" },
      )) {
        await mettreAuRebut(s)
      }
      return
    }
    toast({ variant: 'destructive', title: 'Suppression impossible', description: payload?.error || `HTTP ${res.status}` })
  }

  function ouvrirTransmission(declaration: Declaration) {
    setDeclarationSelectionnee(declaration)
    setTransmissionForm({
      transmisAt: dateISO(),
      canalTransmission: "Portail EDE",
      referenceTransmission: "",
      notes: "",
    })
    setTransmissionOpen(true)
  }

  async function enregistrerTransmission(e: React.FormEvent) {
    e.preventDefault()
    if (isSavingTransmission) return
    if (!declarationSelectionnee) return
    setIsSavingTransmission(true)
    try {
      const res = await fetch('/api/elevage/declarations-reglementaires', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key: declarationSelectionnee.key,
          year: annee,
          statut: 'TRANSMISE',
          ...transmissionForm,
        }),
      })
      if (!res.ok) {
        const payload = await res.json()
        return toast({
          variant: 'destructive',
          title: 'Transmission non enregistrée',
          description: payload.error || 'Vérifiez les informations obligatoires.',
        })
      }
      setTransmissionOpen(false)
      await reload()
      toast({ title: 'Transmission réglementaire tracée' })
    } finally {
      setIsSavingTransmission(false)
    }
  }

  async function remettreADeclarer(declaration: Declaration) {
    const res = await fetch('/api/elevage/declarations-reglementaires', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        key: declaration.key,
        year: annee,
        statut: 'A_DECLARER',
      }),
    })
    if (!res.ok) {
      return toast({
        variant: 'destructive',
        title: 'Statut non modifié',
        description: (await res.json()).error,
      })
    }
    await reload()
  }

  async function patcherDeclaration(corps: Record<string, unknown>, succes: string) {
    const res = await fetch('/api/elevage/declarations-reglementaires', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ year: annee, ...corps }),
    })
    if (!res.ok) {
      const payload = await res.json().catch(() => null)
      return toast({ variant: 'destructive', title: 'Statut non modifié', description: payload?.error })
    }
    await reload()
    toast({ title: succes })
  }

  // Reprise d'historique (signalement 2026-09-25) : un mouvement ressaisi après
  // coup a souvent été déclaré à l'époque, sur papier ou sur le portail EDE.
  async function marquerHorsGleba(declaration: Declaration) {
    if (!(await confirmDialog(
      `« ${declaration.libelle} » a déjà été déclaré en dehors de Gleba (papier, portail EDE…) ? Gleba l’enregistre comme fait, sans rien transmettre.`,
      { title: 'Déjà déclarée hors Gleba', confirmLabel: 'Oui, déjà déclarée', variant: 'default' },
    ))) return
    await patcherDeclaration(
      { key: declaration.key, statut: 'TRANSMISE', horsGleba: true },
      'Déclaration marquée « déjà déclarée hors Gleba »',
    )
  }

  async function marquerHorsGlebaGroupe() {
    const cibles = declarations.filter((declaration) => declaration.statut === 'HORS_DELAI')
    if (cibles.length === 0) return
    if (!(await confirmDialog(
      `Les ${cibles.length} déclaration(s) hors délai de ${annee} ont-elles déjà été faites en dehors de Gleba (papier, portail EDE…) ? C’est le cas quand vous ressaisissez des mouvements passés. Gleba les enregistre comme faites, sans rien transmettre ; chacune peut être remise à faire.`,
      { title: 'Reprise d’historique', confirmLabel: `Oui, marquer les ${cibles.length}`, variant: 'default' },
    ))) return
    const res = await fetch('/api/elevage/declarations-reglementaires/hors-gleba', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ year: annee, keys: cibles.map((declaration) => declaration.key) }),
    })
    const payload = await res.json().catch(() => null)
    if (!res.ok) {
      return toast({ variant: 'destructive', title: 'Statut non modifié', description: payload?.error })
    }
    await reload()
    toast({ title: `${payload?.data?.marquees ?? cibles.length} déclaration(s) marquée(s) « déjà déclarée hors Gleba »` })
  }

  async function marquerSansObjet(declaration: Declaration) {
    if (!(await confirmDialog(
      `« ${declaration.libelle} » n’a pas à être déclaré (par exemple un abattage à la ferme pour votre consommation, ou une réforme sans sortie de l’exploitation) ? La déclaration passe en « Sans objet » ; vous pourrez la remettre à faire.`,
      { title: 'Déclaration sans objet', confirmLabel: 'Marquer sans objet', variant: 'default' },
    ))) return
    await patcherDeclaration(
      { key: declaration.key, statut: 'ANNULEE', notes: 'Sans objet' },
      'Déclaration marquée « sans objet »',
    )
  }

  async function ouvrirCirculation(declaration: Declaration) {
    setCirculationLoading(true)
    setDeclarationSelectionnee(declaration)
    try {
      const query = new URLSearchParams({
        year: String(annee),
        key: declaration.key,
      })
      const res = await fetch(
        `/api/elevage/declarations-reglementaires/document-circulation?${query}`,
      )
      const payload = await res.json()
      if (!res.ok) {
        return toast({
          variant: "destructive",
          title: "Préparation indisponible",
          description: payload.error,
        })
      }
      setCirculationForm(Object.fromEntries(
        Object.keys(preparationCirculationVide).map((key) => [
          key,
          payload.preparation[key] ?? "",
        ]),
      ) as unknown as PreparationCirculation)
      setCirculationAnomalies(payload.anomalies)
      setCirculationOpen(true)
    } finally {
      setCirculationLoading(false)
    }
  }

  async function enregistrerCirculation(e: React.FormEvent) {
    e.preventDefault()
    if (!declarationSelectionnee) return
    setCirculationLoading(true)
    try {
      const res = await fetch(
        "/api/elevage/declarations-reglementaires/document-circulation",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            key: declarationSelectionnee.key,
            year: annee,
            ...circulationForm,
          }),
        },
      )
      const payload = await res.json()
      if (!res.ok) {
        return toast({
          variant: "destructive",
          title: "Préparation non enregistrée",
          description: payload.error,
        })
      }
      setCirculationAnomalies(payload.anomalies)
      toast({
        title: payload.pret ? "Préparation complète" : "Préparation enregistrée avec des manques",
        description: payload.pret
          ? "Le PDF peut être reporté sur le modèle officiel de l’EDE."
          : "Les éléments restant à renseigner sont affichés dans le formulaire.",
      })
    } finally {
      setCirculationLoading(false)
    }
  }

  async function chargerHistorique(cle: string, titre: string) {
    const estActuelle = nouvelleLectureHistorique()
    setHistoriqueTitre(titre)
    // Ni les actions de la déclaration ouverte avant, ni « aucune action » sur une panne.
    setHistorique([])
    setHistoriqueEchec(false)
    setHistoriqueLoading(true)
    setHistoriqueOpen(true)
    try {
      const res = await fetch(
        `/api/elevage/declarations-reglementaires/historique?key=${encodeURIComponent(cle)}`,
      )
      exigerReponse(res)
      const payload = await res.json()
      if (estActuelle()) setHistorique(payload.data)
    } catch {
      if (estActuelle()) setHistoriqueEchec(true)
    } finally {
      if (estActuelle()) setHistoriqueLoading(false)
    }
  }

  async function ouvrirHistorique(declaration: Declaration) {
    setDeclarationSelectionnee(declaration)
    await chargerHistorique(declaration.key, declaration.libelle)
  }

  const lienPdfCirculation = declarationSelectionnee
    ? `/api/elevage/declarations-reglementaires/document-circulation?${new URLSearchParams({
        year: String(annee),
        key: declarationSelectionnee.key,
        format: "pdf",
      })}`
    : "#"

  const produitsFiltres = codesFiliere
    ? produits.filter((p) => (p.especesCibles ?? []).some((c) => codesFiliere.includes(c)))
    : produits
  const mortaliteIdsCouvertes = new Set(
    justificatifsEquarrissage
      .filter((justificatif) => !justificatif.archivedAt)
      .flatMap((justificatif) => justificatif.animaux.map((lien) => lien.animalId)),
  )
  const mortalitesSansBon = mortalites.filter(
    (mortalite) => !mortaliteIdsCouvertes.has(mortalite.id),
  )

  const rienLu = registresNonLus.includes("registres sanitaires")
  /** « Aucun… » ne se dit que d'un registre lu. */
  const videDe = (nom: string, texte: React.ReactNode) => rienLu || registresNonLus.includes(nom) ? "Ce registre n’a pas pu être lu." : texte

  return <div className="space-y-4">
    <ListesNonLues listes={{ nonLues: registresNonLus, enCours: declarationsLoading, reessayer: () => void reload() }} intro="Registres non lus" suite="Ne concluez rien de leur absence." />
    {caps.productionRente && (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-white p-3">
        <Label htmlFor="exercice-registre" className="text-sm font-medium">Exercice</Label>
        <Select value={String(annee)} onValueChange={(valeur) => setAnnee(Number(valeur))}>
          <SelectTrigger id="exercice-registre" className="w-28"><SelectValue /></SelectTrigger>
          <SelectContent>
            {annees.map((a) => (
              <SelectItem key={a} value={String(a)}>{a}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground">
          Registres, déclarations, mortalités et justificatifs de l’année choisie.
        </span>
      </div>
    )}

    {/* Registres BDNI / inventaire du cheptel : documents de rente. */}
    {caps.productionRente && (
      <div className="flex flex-wrap items-end gap-2">
        <Button asChild>
          {/* 2026-08-19 — les registres réglementaires s'affichent d'abord :
              on les relit avant de les archiver ou de les transmettre. */}
          <a
            href={urlApercu(
              `/api/elevage/registre-elevage-complet?year=${annee}`,
              `Registre d'élevage complet ${annee}`,
            )}
            target="_blank"
            rel="noreferrer"
          >
            <FileText className="h-4 w-4 mr-2" />Registre complet PDF
          </a>
        </Button>
        <Button
          variant="secondary"
          onClick={() => void archiverRegistreComplet()}
          disabled={archivageLoading}
        >
          {archivageLoading
            ? <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            : <Archive className="h-4 w-4 mr-2" />}
          {archivageLoading ? "Archivage…" : "Archiver le dossier ZIP"}
        </Button>
        <Button asChild variant="outline">
          <a href="/parametres/exploitation/cadre-reglementaire">Cadre de l’exploitation</a>
        </Button>
        <div className="min-w-40 space-y-1">
          <Label htmlFor="inventaire-date" className="text-xs text-muted-foreground">Inventaire au</Label>
          <Input
            id="inventaire-date"
            type="date"
            max={dateISO()}
            value={inventaireDate}
            onChange={(event) => setInventaireDate(event.target.value)}
          />
        </div>
        <Button asChild variant="outline">
          <a
            href={urlApercu(
              `/api/elevage/inventaire-cheptel?date=${inventaireDate}&format=pdf`,
              `Inventaire du cheptel au ${inventaireDate}`,
            )}
            target="_blank"
            rel="noreferrer"
          >
            <FileText className="h-4 w-4 mr-2" />Inventaire PDF
          </a>
        </Button>
        <Button asChild variant="outline">
          <a href={`/api/elevage/inventaire-cheptel?date=${inventaireDate}&format=csv`}>
            <FileSpreadsheet className="h-4 w-4 mr-2" />Inventaire CSV
          </a>
        </Button>
        <Button asChild variant="outline">
          <a
            href={urlApercu(
              `/api/elevage/registre-sanitaire?year=${annee}`,
              `Registre sanitaire ${annee}`,
            )}
            target="_blank"
            rel="noreferrer"
          >
            <FileText className="h-4 w-4 mr-2" />Registre sanitaire PDF
          </a>
        </Button>
        <Button asChild variant="outline">
          <a
            href={urlApercu(
              `/api/elevage/registre-elevage?year=${annee}`,
              `Registre d'élevage ${annee}`,
            )}
            target="_blank"
            rel="noreferrer"
          >
            <FileText className="h-4 w-4 mr-2" />Registre d’élevage PDF
          </a>
        </Button>
      </div>
    )}

    {caps.productionRente && (
      <SyntheseSanitaireCheptel />
    )}

    {caps.productionRente && (
      <Card>
        <CardHeader>
          <CardTitle>Archives du registre {annee}</CardTitle>
          <CardDescription>
            Copies immuables conservées dans l’espace privé avec empreinte SHA-256,
            manifeste et annexes disponibles au moment de la génération.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {archivesRegistre.length === 0 && (
            <div className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
              {videDe("archives", `Aucune archive figée pour ${annee}. Le PDF seul n’incorpore pas les justificatifs : utilisez « Archiver le dossier ZIP » pour créer une copie durable.`)}
            </div>
          )}
          {archivesRegistre.map((archive) => (
            <div
              key={archive.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
            >
              <div className="min-w-0 space-y-1">
                <div className="font-medium">
                  Générée le {new Date(archive.genereLe).toLocaleString("fr-FR")}
                </div>
                <div className="text-sm text-muted-foreground">
                  {archive.annexesIncluses} annexe(s) incorporée(s)
                  {archive.annexesSignalees > 0
                    ? ` · ${archive.annexesSignalees} pièce(s) à vérifier`
                    : " · intégrité documentaire sans anomalie"}
                  {" · "}
                  {(archive.tailleOctets / 1024 / 1024).toLocaleString("fr-FR", {
                    maximumFractionDigits: 1,
                  })} Mo
                </div>
                <div className="break-all font-mono text-xs text-muted-foreground">
                  SHA-256 {archive.archiveSha256}
                </div>
              </div>
              <Button asChild variant="outline" size="sm">
                <a href={`/api/elevage/registres-archives/${archive.id}`}>
                  <Download className="mr-1 h-4 w-4" />Télécharger
                </a>
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>
    )}

    {caps.productionRente && (
      <Card>
        <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle>Déclarations réglementaires</CardTitle>
            <CardDescription>
              Préparation assistée des notifications bovines et des mouvements ovins/caprins.
              Gleba ne transmet pas encore directement aux bases officielles.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            {(declarationResume?.horsDelai ?? 0) > 0 && (
              <Button size="sm" variant="outline" disabled={!peutEcrire} onClick={() => void marquerHorsGlebaGroupe()}>
                <Check className="mr-1 h-4 w-4" />Hors délai déjà déclarées…
              </Button>
            )}
            <Button asChild size="sm" variant="outline">
              <a href={`/api/elevage/declarations-reglementaires/export?year=${annee}`}>
                <FileSpreadsheet className="mr-1 h-4 w-4" />Export CSV
              </a>
            </Button>
            <Button size="sm" variant="outline" onClick={() => void reload()} disabled={declarationsLoading}>
              <RotateCcw className={`mr-1 h-4 w-4 ${declarationsLoading ? "animate-spin" : ""}`} />
              Actualiser
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {declarationResume && (
            <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              <div className="rounded-lg border p-3"><div className="text-muted-foreground">À compléter</div><div className="text-xl font-semibold">{declarationResume.aCompleter}</div></div>
              <div className="rounded-lg border p-3"><div className="text-muted-foreground">À déclarer</div><div className="text-xl font-semibold">{declarationResume.aDeclarer}</div></div>
              <div className="rounded-lg border border-red-200 bg-red-50 p-3"><div className="text-red-700">Hors délai</div><div className="text-xl font-semibold text-red-800">{declarationResume.horsDelai}</div></div>
              <div className="rounded-lg border border-green-200 bg-green-50 p-3"><div className="text-green-700">Déclarées</div><div className="text-xl font-semibold text-green-800">{declarationResume.transmises}</div></div>
            </div>
          )}

          {(declarationResume?.horsDelai ?? 0) > 0 && (
            <p className="text-sm text-muted-foreground">
              Vous ressaisissez des mouvements passés ? S’ils ont été déclarés à l’époque (papier,
              portail EDE), indiquez-le avec « Déjà déclarée hors Gleba » : ils quittent les alertes
              « hors délai ». Un mouvement qui n’avait pas à être déclaré se marque « Sans objet ».
            </p>
          )}

          <div className="rounded-lg border border-blue-200 bg-blue-50 p-3">
            <div className="mb-2">
              <div className="font-medium text-blue-950">Numéro d’exploitation / EDE</div>
              <div className="text-xs text-blue-800">
                Corrigez ce prérequis ici : les événements sont recalculés sans quitter le registre.
              </div>
            </div>
            <ListesNonLues listes={exploitationLue} intro="Non lu" suite="Relisez-le avant d’en saisir un." />
            <ZoneSaisie classeAvis="mb-2">
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  value={numeroEde}
                  onChange={(event) => setNumeroEde(event.target.value)}
                  placeholder="N° attribué par l’EDE"
                  aria-label="Numéro d’exploitation"
                  maxLength={40}
                  className="bg-white sm:max-w-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void enregistrerNumeroEde()}
                  disabled={numeroEdeSaving || !numeroEde.trim() || exploitationLue.nonLues.length > 0}
                >
                  {numeroEdeSaving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />}
                  Enregistrer
                </Button>
              </div>
            </ZoneSaisie>
          </div>

          {declarationsLoading && (
            <div className="flex items-center justify-center gap-2 py-8 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />Analyse des événements d’élevage…
            </div>
          )}
          {!declarationsLoading && declarations.length === 0 && (
            <div className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">
              {videDe("déclarations", `Aucune naissance, entrée, sortie ou mortalité couverte sur ${annee}.`)}
            </div>
          )}
          {!declarationsLoading && declarations.map((declaration) => {
            const finalisee = ["TRANSMISE", "ACCEPTEE"].includes(declaration.statut)
            const aTraiter = declarationATraiter(declaration.statut)
            const horsGleba = finalisee && declaration.canalTransmission === CANAL_HORS_GLEBA
            const circulation =
              ["OVIN", "CAPRIN"].includes(declaration.categorie)
              && ["ENTREE", "SORTIE"].includes(declaration.type)
            const badgeVariant =
              declaration.statut === "HORS_DELAI" || declaration.statut === "REJETEE"
                ? "destructive"
                : finalisee ? "default" : "secondary"
            return (
              <div key={declaration.key} className="space-y-3 rounded-xl border p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{declaration.libelle}</span>
                      <Badge variant={badgeVariant}>
                        {horsGleba ? "Déclarée hors Gleba" : statutDeclarationLabel[declaration.statut]}
                      </Badge>
                    </div>
                    <div className="mt-1 text-sm text-muted-foreground">
                      Événement le {jourAffiche(declaration.dateEvenement)}
                      {' · '}échéance le {new Date(declaration.dateEcheance).toLocaleDateString('fr-FR', { timeZone: 'UTC' })}
                      {' · '}{declaration.organisme}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {circulation && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void ouvrirCirculation(declaration)}
                        disabled={circulationLoading}
                      >
                        <FileText className="mr-1 h-4 w-4" />Préparer circulation
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void ouvrirHistorique(declaration)}
                    >
                      <History className="mr-1 h-4 w-4" />Historique
                    </Button>
                    {aTraiter && declaration.anomalies.length > 0 && (
                      <Button asChild size="sm" variant="outline">
                        <a href={declaration.sourceUrl}>Corriger la source</a>
                      </Button>
                    )}
                    {!finalisee && declaration.statut !== "ANNULEE" && declaration.anomalies.length === 0 && (
                      <Button size="sm" onClick={() => ouvrirTransmission(declaration)}>
                        <Send className="mr-1 h-4 w-4" />Marquer exportée
                      </Button>
                    )}
                    {aTraiter && (
                      <Button size="sm" variant="outline" disabled={!peutEcrire} onClick={() => void marquerHorsGleba(declaration)}>
                        <Check className="mr-1 h-4 w-4" />Déjà déclarée hors Gleba
                      </Button>
                    )}
                    {aTraiter && (
                      <Button size="sm" variant="ghost" disabled={!peutEcrire} onClick={() => void marquerSansObjet(declaration)}>
                        Sans objet
                      </Button>
                    )}
                    {(finalisee || declaration.statut === "REJETEE" || declaration.statut === "ANNULEE") && (
                      <Button size="sm" variant="outline" disabled={!peutEcrire} onClick={() => void remettreADeclarer(declaration)}>
                        <RotateCcw className="mr-1 h-4 w-4" />Remettre à faire
                      </Button>
                    )}
                  </div>
                </div>

                {aTraiter && declaration.anomalies.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                    <div className="mb-1 flex items-center gap-2 font-medium"><AlertTriangle className="h-4 w-4" />Informations à compléter</div>
                    <ul className="list-disc space-y-1 pl-5">
                      {declaration.anomalies.map((anomalie) => <li key={anomalie}>{anomalie}</li>)}
                    </ul>
                  </div>
                )}
                {declaration.modifieeApresTransmission && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                    Les données source ont changé après la transmission. Vérifiez si une rectification officielle est nécessaire.
                  </div>
                )}
                {declaration.transmisAt && (
                  <div className="text-sm text-muted-foreground">
                    {horsGleba ? (
                      <>Déjà déclarée en dehors de Gleba · indiqué le {jourAffiche(declaration.transmisAt)}</>
                    ) : (
                      <>
                        Transmise le {jourAffiche(declaration.transmisAt)}
                        {declaration.canalTransmission ? ` via ${declaration.canalTransmission}` : ''}
                        {declaration.referenceTransmission ? ` · preuve ${declaration.referenceTransmission}` : ''}
                      </>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </CardContent>
      </Card>
    )}

    <Dialog open={transmissionOpen} onOpenChange={setTransmissionOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Tracer la transmission</DialogTitle>
          <DialogDescription>
            Enregistrez la preuve obtenue après l’envoi officiel. Cette action ne transmet aucune donnée à l’EDE.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={enregistrerTransmission} className="space-y-3">
          <div><Label>Déclaration</Label><Input value={declarationSelectionnee?.libelle || ''} disabled /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Date d’envoi</Label><Input required type="date" max={dateISO()} value={transmissionForm.transmisAt} onChange={e => setTransmissionForm(f => ({ ...f, transmisAt: e.target.value }))} /></div>
            <div><Label>Canal</Label><Select value={transmissionForm.canalTransmission} onValueChange={v => setTransmissionForm(f => ({ ...f, canalTransmission: v }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="Portail EDE">Portail EDE</SelectItem><SelectItem value="Courriel">Courriel</SelectItem><SelectItem value="Courrier">Courrier</SelectItem><SelectItem value="Autre">Autre</SelectItem></SelectContent></Select></div>
          </div>
          <div><Label>Référence ou preuve</Label><Input required value={transmissionForm.referenceTransmission} onChange={e => setTransmissionForm(f => ({ ...f, referenceTransmission: e.target.value }))} placeholder="Accusé, bordereau, nom du fichier…" /></div>
          <div><Label>Notes</Label><Textarea value={transmissionForm.notes} onChange={e => setTransmissionForm(f => ({ ...f, notes: e.target.value }))} /></div>
          <Button type="submit" disabled={isSavingTransmission}>{isSavingTransmission ? "Enregistrement..." : "Enregistrer la transmission"}</Button>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={circulationOpen} onOpenChange={setCirculationOpen}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Préparer le document de circulation</DialogTitle>
          <DialogDescription>
            Cette fiche rassemble les données à reporter sur le modèle officiel fourni par l’EDE.
            Elle ne remplace ni ce modèle, ni sa signature, ni la notification du mouvement.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={enregistrerCirculation} className="space-y-4">
          <div>
            <Label>Mouvement</Label>
            <Input value={declarationSelectionnee?.libelle || ""} disabled />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label>N° du document EDE</Label>
              <Input
                value={circulationForm.numeroDocumentEde}
                onChange={(event) => setCirculationForm((form) => ({ ...form, numeroDocumentEde: event.target.value }))}
                placeholder="Si préimprimé ou attribué"
              />
            </div>
            <div>
              <Label>Type d’exploitation EDE</Label>
              <Input
                value={circulationForm.typeExploitationEde}
                onChange={(event) => setCirculationForm((form) => ({ ...form, typeExploitationEde: event.target.value }))}
                placeholder="Exploitation d’élevage…"
              />
            </div>
            <div>
              <Label>Catégorie des animaux</Label>
              <Select
                value={circulationForm.categorieAnimaux}
                onValueChange={(value) => setCirculationForm((form) => ({ ...form, categorieAnimaux: value }))}
              >
                <SelectTrigger><SelectValue placeholder="Choisir" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="NON_DEROGATAIRES">Non dérogataires</SelectItem>
                  <SelectItem value="BOUCHERIE_DEROGATAIRES">Boucherie dérogataires</SelectItem>
                  <SelectItem value="MIXTE">Mouvement mixte</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <Label>Identifiants ou indicatifs de marquage complémentaires</Label>
            <Input
              value={circulationForm.indicatifsMarquage}
              onChange={(event) => setCirculationForm((form) => ({ ...form, indicatifsMarquage: event.target.value }))}
              placeholder="Séparer les valeurs par une virgule"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Nom du détenteur tiers</Label>
              <Input
                value={circulationForm.tiersNom}
                onChange={(event) => setCirculationForm((form) => ({ ...form, tiersNom: event.target.value }))}
              />
            </div>
            <div>
              <Label>N° EDE du tiers</Label>
              <Input
                value={circulationForm.tiersNumeroEde}
                onChange={(event) => setCirculationForm((form) => ({ ...form, tiersNumeroEde: event.target.value }))}
              />
            </div>
            <div>
              <Label>SIREN du tiers</Label>
              <Input
                inputMode="numeric"
                value={circulationForm.tiersSiren}
                onChange={(event) => setCirculationForm((form) => ({ ...form, tiersSiren: event.target.value }))}
              />
            </div>
            <div>
              <Label>Agrément sanitaire de destination</Label>
              <Input
                value={circulationForm.numeroAgrementSanitaire}
                onChange={(event) => setCirculationForm((form) => ({ ...form, numeroAgrementSanitaire: event.target.value }))}
              />
            </div>
          </div>
          <div>
            <Label>Adresse du tiers</Label>
            <Input
              value={circulationForm.tiersAdresse}
              onChange={(event) => setCirculationForm((form) => ({ ...form, tiersAdresse: event.target.value }))}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label>Transporteur</Label>
              <Input
                value={circulationForm.transporteurNom}
                onChange={(event) => setCirculationForm((form) => ({ ...form, transporteurNom: event.target.value }))}
              />
            </div>
            <div>
              <Label>N° transporteur</Label>
              <Input
                value={circulationForm.numeroTransporteur}
                onChange={(event) => setCirculationForm((form) => ({ ...form, numeroTransporteur: event.target.value }))}
              />
            </div>
            <div>
              <Label>Immatriculation du véhicule</Label>
              <Input
                value={circulationForm.immatriculationVehicule}
                onChange={(event) => setCirculationForm((form) => ({ ...form, immatriculationVehicule: event.target.value }))}
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>Contact au départ</Label>
              <Input
                value={circulationForm.contactDepart}
                onChange={(event) => setCirculationForm((form) => ({ ...form, contactDepart: event.target.value }))}
              />
            </div>
            <div>
              <Label>Contact à l’arrivée</Label>
              <Input
                value={circulationForm.contactArrivee}
                onChange={(event) => setCirculationForm((form) => ({ ...form, contactArrivee: event.target.value }))}
              />
            </div>
          </div>
          <div>
            <Label>Motif du mouvement</Label>
            <Input
              value={circulationForm.motifMouvement}
              onChange={(event) => setCirculationForm((form) => ({ ...form, motifMouvement: event.target.value }))}
            />
          </div>
          <div>
            <Label>Notes</Label>
            <Textarea
              value={circulationForm.notes}
              onChange={(event) => setCirculationForm((form) => ({ ...form, notes: event.target.value }))}
            />
          </div>
          {circulationAnomalies.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <div className="mb-1 flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4" />Éléments restant à compléter
              </div>
              <ul className="list-disc space-y-1 pl-5">
                {circulationAnomalies.map((anomalie) => <li key={anomalie}>{anomalie}</li>)}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={circulationLoading}>
              {circulationLoading && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              Enregistrer la préparation
            </Button>
            <Button asChild type="button" variant="outline">
              {/* Ce bouton vit dans une modale : aperçu ouvert par le lien,
                  dans un onglet, avec le téléchargement à portée (2026-08-19). */}
              <a
                href={
                  declarationSelectionnee
                    ? urlApercu(lienPdfCirculation, `Préparation de circulation — ${declarationSelectionnee.libelle}`)
                    : "#"
                }
                target="_blank"
                rel="noreferrer"
              >
                <FileText className="mr-1 h-4 w-4" />Fiche PDF de circulation
              </a>
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>

    <Dialog open={historiqueOpen} onOpenChange={setHistoriqueOpen}>
      <DialogContent lecture className="max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Historique réglementaire</DialogTitle>
          <DialogDescription>
            {historiqueTitre || declarationSelectionnee?.libelle || "Élément réglementaire"} · journal des actions enregistrées, sans modification possible.
          </DialogDescription>
        </DialogHeader>
        {historiqueLoading && (
          <div className="flex items-center justify-center gap-2 py-8 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />Chargement…
          </div>
        )}
        {!historiqueLoading && historique.length === 0 && (
          <div role={historiqueEchec ? "alert" : undefined} className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">
            {historiqueEchec
              ? "L’historique n’a pas pu être chargé. Fermez cette fenêtre et réessayez."
              : "Aucune action enregistrée pour cette déclaration."}
          </div>
        )}
        {!historiqueLoading && historique.map((evenement) => (
          <div key={evenement.id} className="rounded-lg border p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">
                {actionReglementaireLabel[evenement.action] || evenement.action}
              </span>
              <span className="text-muted-foreground">
                {new Date(evenement.createdAt).toLocaleString("fr-FR")}
              </span>
            </div>
            {(evenement.statutAvant || evenement.statutApres) && (
              <div className="mt-1 text-muted-foreground">
                {evenement.statutAvant || "—"} → {evenement.statutApres || "—"}
              </div>
            )}
            <div className="mt-1 font-mono text-xs text-muted-foreground">
              Auteur {evenement.actorLabel}
              {evenement.snapshotHash ? ` · empreinte ${evenement.snapshotHash.slice(0, 12)}…` : ""}
            </div>
          </div>
        ))}
      </DialogContent>
    </Dialog>

    {caps.productionRente && (
      <Card>
        <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle>Mortalités et équarrissage</CardTitle>
            <CardDescription>
              Bons d’enlèvement rattachés aux animaux morts ou à un effectif collectif non identifié.
            </CardDescription>
          </div>
          <Button size="sm" onClick={() => ouvrirEquarrissage()}>
            <Plus className="mr-1 h-4 w-4" />Bon d’enlèvement
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {mortalitesSansBon.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <div className="flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4" />
                {mortalitesSansBon.length} mortalité(s) individuelle(s) sans bon actif en {annee}
              </div>
              <p className="mt-1">
                Ajoutez le bon reçu ou sa référence de classement pour compléter le registre.
              </p>
            </div>
          )}
          {mortalitesLots.length > 0 && (
            <div className="text-sm">
              <p className="font-medium">Morts notées dans un lot en {annee}</p>
              <ul className="divide-y">
                <ListeRepliable elements={mortalitesLots} limite={5} nom="morts notées dans un lot" enveloppe={(bouton) => <li className="py-2">{bouton}</li>}>
                  {(m) => (
                    <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span className="min-w-0 break-words">{formatNombre(m.quantite)} dans {m.lot}, le {jourAffiche(m.date)}{m.precision && ` : ${m.precision}`}</span>
                      <Button size="sm" variant="outline" className="min-h-11 sm:min-h-9" aria-label={`Ajouter le bon : ${m.lot}, ${jourAffiche(m.date)}`} onClick={() => {
                        ouvrirEquarrissage()
                        setEquarrissageForm((form) => ({ ...form, nombreAnimauxNonIdentifies: String(m.quantite), typeAnimauxNonIdentifies: `${m.espece}, lot ${m.lot}`.slice(0, 200) }))
                      }}>Ajouter le bon</Button>
                    </li>
                  )}
                </ListeRepliable>
              </ul>
            </div>
          )}
          {justificatifsEquarrissage.length === 0 && (
            <div className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">
              {videDe("bons d’enlèvement", `Aucun bon d’enlèvement référencé pour ${annee}.`)}
            </div>
          )}
          {justificatifsEquarrissage.map((justificatif) => {
            const cibles = justificatif.animaux.map(({ animal }) =>
              animal.identifiant || animal.nom || `Animal #${animal.id}`
            )
            if (justificatif.nombreAnimauxNonIdentifies > 0) {
              cibles.push(
                `${justificatif.nombreAnimauxNonIdentifies} × ${justificatif.typeAnimauxNonIdentifies || "animaux non identifiés"}`,
              )
            }
            return (
              <div
                key={justificatif.id}
                className={`rounded-xl border p-4 ${justificatif.archivedAt ? "opacity-60" : ""}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">
                        {LABELS_TYPE_JUSTIFICATIF_EQUARRISSAGE[justificatif.typeDocument]}
                      </span>
                      <Badge variant="secondary">
                        {jourAffiche(justificatif.dateEnlevement)}
                      </Badge>
                      {justificatif.archivedAt && <Badge variant="outline">Archivé</Badge>}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {cibles.join(" · ") || "Aucune mortalité rattachée"}
                      {justificatif.prestataire ? ` · ${justificatif.prestataire}` : ""}
                    </p>
                    {justificatif.reference && (
                      <p className="text-sm">Référence : {justificatif.reference}</p>
                    )}
                    {justificatif.empreinteSha256 && (
                      <p className="font-mono text-xs text-muted-foreground">
                        SHA-256 {justificatif.empreinteSha256.slice(0, 16)}…
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {justificatif.fichierUrl && (
                      <Button asChild size="sm" variant="outline">
                        <a href={justificatif.fichierUrl} target="_blank" rel="noreferrer">
                          <ExternalLink className="mr-1 h-4 w-4" />
                          {justificatif.nomFichier || "Ouvrir"}
                        </a>
                      </Button>
                    )}
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => ouvrirEquarrissage(justificatif)}
                      aria-label="Modifier le bon d’équarrissage"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => void chargerHistorique(
                        `justificatif-equarrissage:${justificatif.id}`,
                        `${LABELS_TYPE_JUSTIFICATIF_EQUARRISSAGE[justificatif.typeDocument]} ${justificatif.reference || ""}`.trim(),
                      )}
                      aria-label="Historique du bon d’équarrissage"
                    >
                      <History className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={!peutEcrire}
                      onClick={() => void changerArchivageEquarrissage(
                        justificatif,
                        !justificatif.archivedAt,
                      )}
                      aria-label={justificatif.archivedAt ? "Réactiver le bon" : "Archiver le bon"}
                    >
                      {justificatif.archivedAt
                        ? <RotateCcw className="h-4 w-4" />
                        : <Archive className="h-4 w-4" />}
                    </Button>
                  </div>
                </div>
              </div>
            )
          })}
        </CardContent>
      </Card>
    )}

    <Dialog open={equarrissageOpen} onOpenChange={setEquarrissageOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {equarrissageForm.id ? "Modifier le bon d’équarrissage" : "Ajouter un bon d’enlèvement"}
          </DialogTitle>
          <DialogDescription>
            Un même bon peut couvrir plusieurs animaux. Le fichier reste privé et son empreinte est recalculée depuis la copie serveur.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={saveJustificatifEquarrissage} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Type de preuve</Label>
              <Select
                value={equarrissageForm.typeDocument}
                onValueChange={(value) => setEquarrissageForm((form) => ({
                  ...form,
                  typeDocument: value as TypeJustificatifEquarrissage,
                }))}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TYPES_JUSTIFICATIF_EQUARRISSAGE.map((type) => (
                    <SelectItem key={type} value={type}>
                      {LABELS_TYPE_JUSTIFICATIF_EQUARRISSAGE[type]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="equarrissage-date">Date d’enlèvement *</Label>
              <Input
                id="equarrissage-date"
                required
                type="date"
                value={equarrissageForm.dateEnlevement}
                onChange={(event) => setEquarrissageForm((form) => ({
                  ...form,
                  dateEnlevement: event.target.value,
                }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="equarrissage-reference">Référence / classement</Label>
              <Input
                id="equarrissage-reference"
                required={!equarrissageForm.fichierUrl && !equarrissageFile}
                value={equarrissageForm.reference}
                onChange={(event) => setEquarrissageForm((form) => ({
                  ...form,
                  reference: event.target.value,
                }))}
                placeholder="N° du bon ou classeur papier"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="equarrissage-prestataire">Prestataire</Label>
              <Input
                id="equarrissage-prestataire"
                value={equarrissageForm.prestataire}
                onChange={(event) => setEquarrissageForm((form) => ({
                  ...form,
                  prestataire: event.target.value,
                }))}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label>Mortalités individuelles de {annee}</Label>
            <div className="max-h-52 space-y-2 overflow-y-auto rounded-lg border p-3">
              {optionsMortalites.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  {videDe("mortalités", "Aucune mortalité individuelle enregistrée cette année.")}
                </p>
              )}
              {optionsMortalites.map((mortalite) => {
                const id = `equarrissage-animal-${mortalite.id}`
                return (
                  <label key={mortalite.id} htmlFor={id} className="flex items-start gap-3 text-sm">
                    <Checkbox
                      id={id}
                      checked={equarrissageForm.animalIds.includes(mortalite.id)}
                      onCheckedChange={(checked) =>
                        basculerMortalite(mortalite.id, checked === true)
                      }
                    />
                    <span>
                      <span className="font-medium">
                        {mortalite.identifiant || mortalite.nom || `Animal #${mortalite.id}`}
                      </span>
                      {" · "}{mortalite.especeNom}
                      {mortalite.dateSortie ? ` · ${jourAffiche(mortalite.dateSortie)}` : ""}
                      {mortalite.causeSortie ? ` · ${mortalite.causeSortie}` : ""}
                      {mortalite.horsExercice ? " · déjà rattaché à ce bon" : ""}
                    </span>
                  </label>
                )
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="equarrissage-nombre">Animaux non identifiés</Label>
              <ChampNombre entier
                id="equarrissage-nombre"
                min="0"
                step="1"
                value={equarrissageForm.nombreAnimauxNonIdentifies}
                onChange={(event) => setEquarrissageForm((form) => ({
                  ...form,
                  nombreAnimauxNonIdentifies: event.target.value,
                }))}
                placeholder="0"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="equarrissage-type-animaux">Type, espèce ou lot</Label>
              <Input
                id="equarrissage-type-animaux"
                required={Number(equarrissageForm.nombreAnimauxNonIdentifies) > 0}
                value={equarrissageForm.typeAnimauxNonIdentifies}
                onChange={(event) => setEquarrissageForm((form) => ({
                  ...form,
                  typeAnimauxNonIdentifies: event.target.value,
                }))}
                placeholder="Ex. 15 volailles · lot L-2026-03"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="equarrissage-file">Bon PDF ou image</Label>
            <Input
              id="equarrissage-file"
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              onChange={(event) => setEquarrissageFile(event.target.files?.[0] ?? null)}
            />
            {(equarrissageFile || equarrissageForm.fichierUrl) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
                <span>{equarrissageFile?.name || equarrissageForm.nomFichier}</span>
                {equarrissageForm.fichierUrl && !equarrissageFile && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setEquarrissageForm((form) => ({
                      ...form,
                      fichierUrl: "",
                      nomFichier: "",
                    }))}
                  >
                    Dissocier du registre
                  </Button>
                )}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              PDF, JPEG ou PNG · 10 Mo maximum. L’original papier reste à conserver selon les obligations applicables.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="equarrissage-notes">Notes</Label>
            <Textarea
              id="equarrissage-notes"
              value={equarrissageForm.notes}
              onChange={(event) => setEquarrissageForm((form) => ({
                ...form,
                notes: event.target.value,
              }))}
            />
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEquarrissageOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" disabled={equarrissageLoading}>
              {equarrissageLoading && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              Enregistrer dans le registre
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>

    {caps.productionRente && (
      <Card>
        <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle>Justificatifs d’alimentation</CardTitle>
            <CardDescription>
              Factures, bons, étiquettes et fiches techniques référencés dans le registre de {annee}.
            </CardDescription>
          </div>
          <Button size="sm" onClick={() => ouvrirJustificatif()}>
            <Plus className="mr-1 h-4 w-4" />Justificatif
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {justificatifsAliments.length === 0 && (
            <div className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">
              {videDe("justificatifs d’aliments", `Aucun justificatif d’aliment référencé pour ${annee}.`)}
            </div>
          )}
          {justificatifsAliments.map((justificatif) => (
            <div
              key={justificatif.id}
              className={`rounded-xl border p-4 ${justificatif.archivedAt ? "opacity-60" : ""}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {LABELS_TYPE_JUSTIFICATIF_ALIMENT[justificatif.typeDocument]}
                    </span>
                    <Badge variant="secondary">
                      {jourAffiche(justificatif.dateDocument)}
                    </Badge>
                    {justificatif.archivedAt && <Badge variant="outline">Archivé</Badge>}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {justificatif.aliment?.nom || "Aliment non rattaché"}
                    {justificatif.numeroLot ? ` · lot ${justificatif.numeroLot}` : ""}
                    {justificatif.fournisseur ? ` · ${justificatif.fournisseur}` : ""}
                  </p>
                  {justificatif.reference && (
                    <p className="text-sm">Référence : {justificatif.reference}</p>
                  )}
                  {justificatif.empreinteSha256 && (
                    <p className="font-mono text-xs text-muted-foreground">
                      SHA-256 {justificatif.empreinteSha256.slice(0, 16)}…
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {justificatif.fichierUrl && (
                    <Button asChild size="sm" variant="outline">
                      <a href={justificatif.fichierUrl} target="_blank" rel="noreferrer">
                        <ExternalLink className="mr-1 h-4 w-4" />
                        {justificatif.nomFichier || "Ouvrir"}
                      </a>
                    </Button>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => ouvrirJustificatif(justificatif)}
                    aria-label="Modifier le justificatif"
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => void chargerHistorique(
                      `justificatif-aliment:${justificatif.id}`,
                      `${LABELS_TYPE_JUSTIFICATIF_ALIMENT[justificatif.typeDocument]} ${justificatif.reference || justificatif.nomFichier || ""}`.trim(),
                    )}
                    aria-label="Historique du justificatif"
                  >
                    <History className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={!peutEcrire}
                    onClick={() => void changerArchivageJustificatif(
                      justificatif,
                      !justificatif.archivedAt,
                    )}
                    aria-label={justificatif.archivedAt ? "Réactiver le justificatif" : "Archiver le justificatif"}
                  >
                    {justificatif.archivedAt
                      ? <RotateCcw className="h-4 w-4" />
                      : <Archive className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    )}

    <Dialog open={justificatifOpen} onOpenChange={setJustificatifOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {justificatifForm.id ? "Modifier le justificatif d’aliment" : "Ajouter un justificatif d’aliment"}
          </DialogTitle>
          <DialogDescription>
            Le fichier reste privé. Gleba en calcule l’empreinte SHA-256 et conserve les modifications dans le journal réglementaire.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={saveJustificatifAliment} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Type de document</Label>
              <Select
                value={justificatifForm.typeDocument}
                onValueChange={(value) => setJustificatifForm((form) => ({
                  ...form,
                  typeDocument: value as TypeJustificatifAliment,
                }))}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TYPES_JUSTIFICATIF_ALIMENT.map((type) => (
                    <SelectItem key={type} value={type}>
                      {LABELS_TYPE_JUSTIFICATIF_ALIMENT[type]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="justificatif-date">Date du document *</Label>
              <Input
                id="justificatif-date"
                required
                type="date"
                value={justificatifForm.dateDocument}
                onChange={(event) => setJustificatifForm((form) => ({
                  ...form,
                  dateDocument: event.target.value,
                }))}
              />
            </div>
            <div className="space-y-2">
              <Label>Aliment</Label>
              <Select
                value={justificatifForm.alimentId || "__none"}
                onValueChange={(value) => setJustificatifForm((form) => ({
                  ...form,
                  alimentId: value === "__none" ? "" : value,
                }))}
              >
                <SelectTrigger><SelectValue placeholder="Non rattaché" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">Non rattaché / plusieurs aliments</SelectItem>
                  {aliments.map((aliment) => (
                    <SelectItem key={aliment.id} value={aliment.id}>{aliment.nom}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="justificatif-lot">N° de lot de l’aliment</Label>
              <Input
                id="justificatif-lot"
                value={justificatifForm.numeroLot}
                onChange={(event) => setJustificatifForm((form) => ({
                  ...form,
                  numeroLot: event.target.value,
                }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="justificatif-fournisseur">Fournisseur</Label>
              <Input
                id="justificatif-fournisseur"
                value={justificatifForm.fournisseur}
                onChange={(event) => setJustificatifForm((form) => ({
                  ...form,
                  fournisseur: event.target.value,
                }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="justificatif-reference">Référence / classement</Label>
              <Input
                id="justificatif-reference"
                required={!justificatifForm.fichierUrl && !justificatifFile}
                value={justificatifForm.reference}
                onChange={(event) => setJustificatifForm((form) => ({
                  ...form,
                  reference: event.target.value,
                }))}
                placeholder="N° facture ou classeur papier"
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="justificatif-file">Fichier PDF ou image</Label>
            <Input
              id="justificatif-file"
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              onChange={(event) => setJustificatifFile(event.target.files?.[0] ?? null)}
            />
            {(justificatifFile || justificatifForm.fichierUrl) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
                <span>{justificatifFile?.name || justificatifForm.nomFichier}</span>
                {justificatifForm.fichierUrl && !justificatifFile && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setJustificatifForm((form) => ({
                      ...form,
                      fichierUrl: "",
                      nomFichier: "",
                    }))}
                  >
                    Dissocier du registre
                  </Button>
                )}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Formats acceptés : PDF, JPEG, PNG · 10 Mo maximum. Une copie papier reste à conserver selon les obligations applicables.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="justificatif-notes">Notes</Label>
            <Textarea
              id="justificatif-notes"
              value={justificatifForm.notes}
              onChange={(event) => setJustificatifForm((form) => ({
                ...form,
                notes: event.target.value,
              }))}
            />
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setJustificatifOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" disabled={justificatifLoading}>
              {justificatifLoading
                ? <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                : <Upload className="mr-1 h-4 w-4" />}
              Enregistrer
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>

    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div><CardTitle>Pharmacie d’élevage</CardTitle><CardDescription>Lots, quantités, péremptions et lien vers l’ordonnance.</CardDescription></div>
        <Dialog open={stockOpen} onOpenChange={setStockOpen}><DialogTrigger asChild><Button size="sm" onClick={() => setStockForm(STOCK_VIDE)}><Plus className="h-4 w-4 mr-1" />Stock</Button></DialogTrigger><DialogContent>
          <DialogHeader><DialogTitle>Enregistrer un lot de médicament</DialogTitle><DialogDescription>Les produits proviennent du référentiel vétérinaire Gleba.</DialogDescription></DialogHeader>
          <form onSubmit={saveStock} className="space-y-3">
            <div><Label>Produit</Label><Select value={stockForm.produitId} onValueChange={(v) => setStockForm(f => ({ ...f, produitId: v }))}><SelectTrigger><SelectValue placeholder="Choisir" /></SelectTrigger><SelectContent>{produitsFiltres.map(p => <SelectItem key={p.id} value={p.id}>{p.nom}{p.amm ? ` · ${p.amm}` : ''}</SelectItem>)}</SelectContent></Select></div>
            <div className="grid grid-cols-2 gap-3"><div><Label>N° lot</Label><Input required value={stockForm.numeroLot} onChange={e => setStockForm(f => ({ ...f, numeroLot: e.target.value }))} /></div><div><Label>Péremption</Label><Input type="date" name="datePeremption" value={stockForm.datePeremption} onChange={e => setStockForm(f => ({ ...f, datePeremption: e.target.value }))} onBlur={e => { const v = e.currentTarget.value; if (v) setStockForm(f => (f.datePeremption === v ? f : { ...f, datePeremption: v })) }} /></div></div>
            <div className="grid grid-cols-2 gap-3"><div><Label>Quantité</Label><ChampNombre required min="0" step="any" value={stockForm.quantite} onChange={e => setStockForm(f => ({ ...f, quantite: e.target.value }))} /></div><div><Label>Unité</Label><Input required value={stockForm.unite} onChange={e => setStockForm(f => ({ ...f, unite: e.target.value }))} /></div></div>
            <div><Label>URL ordonnance</Label><Input type="url" value={stockForm.ordonnanceUrl} onChange={e => setStockForm(f => ({ ...f, ordonnanceUrl: e.target.value }))} /></div>
            <Button type="submit" disabled={isSavingStock || !stockForm.produitId}>{isSavingStock ? "Enregistrement..." : "Enregistrer"}</Button>
          </form>
        </DialogContent></Dialog>
      </CardHeader>
      <CardContent><div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Produit</TableHead><TableHead>Lot</TableHead><TableHead>Stock</TableHead><TableHead>Péremption</TableHead><TableHead>Ordonnance</TableHead><TableHead /></TableRow></TableHeader><TableBody>
        {stocks.map(s => { const expire = s.quantite > 0 && lotMedicamentPerime(s.datePeremption, todayLocalISO()); /* lot au rebut (stock à zéro) : plus d'alerte de péremption */ return <TableRow key={s.id}><TableCell>{s.produit?.nom || s.produitId}</TableCell><TableCell>{s.numeroLot}</TableCell><TableCell>{formatNombre(s.quantite, 3)} {s.unite}</TableCell><TableCell className={expire ? 'text-red-700 font-medium' : ''}>{s.datePeremption ? jourAffiche(s.datePeremption) : '—'} {expire && <AlertTriangle className="inline h-4 w-4" />}</TableCell><TableCell>{s.ordonnanceUrl ? <a className="underline" href={s.ordonnanceUrl} target="_blank" rel="noreferrer">Ouvrir</a> : '—'}</TableCell><TableCell className="whitespace-nowrap"><Button size="icon" variant="ghost" disabled={!peutEcrire} onClick={() => ouvrirCorrection(s)} aria-label={`Corriger le lot ${s.numeroLot}`} title="Corriger la quantité ou la péremption"><Pencil className="h-4 w-4" /></Button>{s.quantite > 0 && <Button size="icon" variant="ghost" disabled={!peutEcrire} onClick={() => mettreAuRebut(s)} aria-label={`Mettre au rebut le lot ${s.numeroLot} (stock à zéro)`} title="Mettre au rebut (stock à zéro)"><Archive className="h-4 w-4" /></Button>}<Button size="icon" variant="ghost" disabled={!peutEcrire} onClick={() => supprimerStock(s)} aria-label={`Supprimer le lot ${s.numeroLot}`} title="Supprimer"><Trash2 className="h-4 w-4" /></Button></TableCell></TableRow> })}
        {!stocks.length && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground py-8">{videDe("pharmacie", "Pharmacie non inventoriée")}</TableCell></TableRow>}
      </TableBody></Table></div></CardContent>
    </Card>
    <Dialog open={correction !== null} onOpenChange={(ouvert) => { if (!ouvert && !correctionEnCours) setCorrection(null) }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Corriger le lot {correction?.stock.numeroLot}</DialogTitle>
          <DialogDescription>{correction?.stock.produit?.nom}. Les soins déjà enregistrés sur ce lot ne changent pas ; la correction est notée sur le lot.</DialogDescription>
        </DialogHeader>
        {correction && <form onChange={() => setErreurCorrection(null)} onSubmit={corrigerLot} className="space-y-3">
          <div><Label htmlFor="correction-quantite">Quantité en stock ({correction.stock.unite})</Label><ChampDecimal id="correction-quantite" value={correction.quantite} onValeur={(quantite) => setCorrection((c) => c && { ...c, quantite })} /></div>
          <div><Label htmlFor="correction-peremption">Péremption</Label><Input id="correction-peremption" name="peremption" type="date" value={correction.datePeremption} onChange={(ev) => { const datePeremption = ev.target.value; setCorrection((c) => c && { ...c, datePeremption }) }} /></div>
          {erreurCorrection && <p role="alert" className="text-sm text-destructive">{erreurCorrection}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCorrection(null)} disabled={correctionEnCours}>Annuler</Button>
            <Button type="submit" disabled={correctionEnCours}>{correctionEnCours ? "Enregistrement…" : "Corriger le lot"}</Button>
          </div>
        </form>}
      </DialogContent>
    </Dialog>

    <Card><CardHeader className="flex-row items-start justify-between gap-3"><div><CardTitle>{caps.productionRente ? "Prophylaxies et contrôles" : "Rappels sanitaires & contrôles"}</CardTitle><CardDescription>{caps.productionRente ? "Échéances réglementaires, visites et dépistages." : "Rappels de vaccination, vermifuge et visites vétérinaires."}</CardDescription></div>
      <Dialog open={proOpen} onOpenChange={setProOpen}><DialogTrigger asChild><Button size="sm"><Plus className="h-4 w-4 mr-1" />Échéance</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Planifier une prophylaxie</DialogTitle></DialogHeader><form onSubmit={savePro} className="space-y-3"><div><Label>Type</Label><Input required value={proForm.type} onChange={e => setProForm(f => ({ ...f, type: e.target.value }))} placeholder={caps.productionRente ? "Brucellose, visite sanitaire…" : "Vaccination, vermifuge, visite véto…"} /></div><div><Label>Date prévue</Label><Input required type="date" value={proForm.datePrevue} onChange={e => setProForm(f => ({ ...f, datePrevue: e.target.value }))} /></div><div><Label>Organisme / vétérinaire</Label><Input value={proForm.organisme} onChange={e => setProForm(f => ({ ...f, organisme: e.target.value }))} /></div><div><Label>Notes</Label><Textarea value={proForm.notes} onChange={e => setProForm(f => ({ ...f, notes: e.target.value }))} /></div><Button type="submit" disabled={isSavingPro}>{isSavingPro ? "Enregistrement..." : "Planifier"}</Button></form></DialogContent></Dialog>
    </CardHeader><CardContent className="space-y-2">{prophylaxies.map(p => <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"><div><div className="font-medium">{p.type}</div><div className="text-sm text-muted-foreground">{jourAffiche(p.datePrevue)} · {p.organisme || 'organisme à préciser'}</div></div><div className="flex items-center gap-2"><Badge variant={p.statut === 'realisee' ? 'default' : 'secondary'}>{p.statut === 'realisee' ? 'Réalisée' : 'À faire'}</Badge>{p.statut !== 'realisee' && <Button size="sm" variant="outline" disabled={!peutEcrire} onClick={() => realisee(p)}><Check className="h-4 w-4 mr-1" />Réalisée</Button>}</div></div>)}{!prophylaxies.length && <p className="text-center text-muted-foreground py-8">{videDe("prophylaxies", "Aucune prophylaxie planifiée")}</p>}</CardContent></Card>
  </div>
}
