"use client"

/**
 * Page Factures
 * Onglets: Impayées, Générer facture, Avoirs
 */

import * as React from "react"
import { CODE_ENVOI_ANNULE, DEJA_ENREGISTRE, envoiIncertain, STATUTS_SANS_VERDICT, type OptionsCreation } from '@/lib/creation-cliente'
import { ZoneSaisie } from "@/components/exploitation/ZoneSaisie"
import { useDevise } from "@/hooks/use-devise"
import { ReglementsDialog } from "@/components/comptabilite/ReglementsDialog"
import { ouvrirApercu } from "@/lib/apercu-document"
import Link from "next/link"
import { ArrowLeft, FileText, RefreshCw, Check, Plus, AlertCircle, Download, Printer, CreditCard, Eye } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Skeleton } from "@/components/ui/skeleton"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { SelectNatif } from "@/components/ui/select-natif"
import { CATEGORIES_OPERATION, LABELS_CATEGORIE_OPERATION, dateIsoFacture, formatJourPiece, refusDateAvoir, refusEcheance } from "@/lib/facture-regles"
import { getAvailableYears } from "@/components/year-selector"
import { useExploitation } from '@/hooks/use-exploitation'
import { useToast } from "@/hooks/use-toast"
import { confirmDialog } from "@/lib/global-dialog"
import { formatNombre, formatMontantDevise, todayLocalISO } from '@/lib/format-utils'
import { factureSansTaxe } from '@/lib/territoires'
import type { Impayee } from '@/lib/comptabilite/impayees'
import { ancienneteImpayee } from '@/lib/comptabilite/anciennete-impayees'
import type { DetailImpayees } from '@/lib/comptabilite/ventilation-impayees'
import { monnaieFacture } from '@/lib/comptabilite/devise-reglement'
import { adresseApresChoix, adresseDeFiche, clientDesigneParNom, normaliserNomClient, optionsClients } from '@/lib/comptabilite/rattachement-client'
import { apresChangementDeChoix } from '@/lib/saisie/changement-de-choix'
import { formatSiren, formatSiret } from '@/lib/siret'
import { ChoisirStock, prixHTDuStock } from '@/components/commercial/ChoisirStock'
import { blocageDeLigne, type ArticleStockCommercial } from '@/lib/commercial/stock-types'
import { DocumentsCommerciaux } from '@/components/commercial/DocumentsCommerciaux'
import { envoyerAvecConfirmationLait } from '@/lib/elevage/confirmation-lait'
import { EnvoyerDocument } from '@/components/commercial/EnvoyerDocument'
import { updateDashboardSearchParams } from '@/lib/dashboard-navigation'
import { lignesAvoirVentile, resteACrediter, ventilationOrigine } from '@/lib/comptabilite/ventilation-avoir'
import { arrondir, montantsLigne } from '@/lib/commercial/regles'
import { quantitePrecise, REFUS_PRECISION_QUANTITE } from '@/lib/commercial/precision-quantite'
import { mentionPrixUnitaireTTC, prixDansUnChamp } from '@/lib/comptabilite/prix-unitaire'
import { ChampDecimal, ChampDecimalNombre } from '@/components/ui/champ-decimal'
import { lireNombreSaisi, motifRefusNombre } from '@/lib/saisie/nombre'
import { jourLocalISO } from '@/lib/jour-civil'
import { saisieInvalide } from '@/lib/saisie/saisies-invalides'
import { lignesDe, lireListesDeChoix, useListesDeChoix } from '@/hooks/use-listes-de-choix'
import { ListesNonLues } from '@/components/ui/listes-non-lues'

interface LigneFacture {
  articleStockType?: string | null
  articleStockId?: string | null
  /** Nom du stock quand il a été choisi : le serveur refuse la ligne si le lot a été corrigé depuis. */
  articleNom?: string
  id: string
  description: string
  quantite: number
  unite: string
  prixUnitaire: number // HT, exact
  /** Prix repris du stock : le champ en montre quatre décimales, tant qu'il n'est pas retouché. */
  prixAffiche?: number
  tauxTVA: number      // 0 | 2.1 | 5.5 | 10 | 20 (taux appliqué)
  /**
   * Taux choisi dans la ligne. Il est gardé à part du taux appliqué : un
   * client exonéré ou une franchise imposent 0 %, et le taux choisi revient
   * si la fiche est détachée.
   */
  tauxChoisi: number
  montantHT: number
  montantTVA: number
  montantTTC: number
}

/** Fiche client proposée par le formulaire (GET /api/comptabilite/clients). */
interface ClientFiche {
  id: number
  nom: string
  type: string
  email: string | null
  adresse: string | null
  codePostal: string | null
  ville: string | null
  siret: string | null
  siren: string | null
  tvaIntra: string | null
  /** Client exonéré de TVA : creerFacture met toutes les lignes à 0 %. */
  exonererTVA: boolean
}

const LIBELLES_TYPE_CLIENT: Record<string, string> = {
  particulier: "Particulier",
  professionnel: "Professionnel",
  association: "Association",
  amap: "AMAP",
}

/** Identité de la fiche telle qu'elle sera figée sur la facture. */
function identiteFiche(c: ClientFiche): string {
  return [
    LIBELLES_TYPE_CLIENT[c.type] ?? c.type,
    c.siret ? `SIRET ${formatSiret(c.siret)}` : c.siren ? `SIREN ${formatSiren(c.siren)}` : null,
    c.tvaIntra ? `TVA intracommunautaire ${c.tvaIntra}` : null,
    c.email,
    adresseDeFiche(c) || null,
  ].filter(Boolean).join(" · ")
}

interface FactureEmise {
  /** Jour de la livraison ou de la vente, quand il diffère de la date de la pièce. */
  dateLivraison?: string | null
  id: number
  numero: string
  type: string
  date: string
  dateEcheance: string | null
  clientNom: string
  objet: string | null
  notes?: string | null
  totalHT: number
  totalTTC: number
  montantRegle?: number | null
  emetteurSnapshot?: unknown
  statut: string
  factureOrigineId?: number | null
  /** Résolue côté API depuis `factureOrigineId` (cf. ticket cmsx5zhke). */
  factureOrigine?: { id: number; numero: string; clientNom: string } | null
  mouvementsStock?: Array<{ quantite: number }>
  documentsCommerciaux?: Array<{ id: string; numero: string; type: string }>
  lignes?: Array<{ tauxTVA: number; montantHT: number; montantTVA: number; montantTTC: number }>
}

/**
 * Objet affiché d'une écriture de facturation.
 *
 * Ticket cmsx5zhke — pour un avoir, la référence à la facture d'origine est
 * RECALCULÉE depuis la relation à chaque affichage. Le champ `objet` en base
 * contient un libellé composé à la création : il désignait le mauvais numéro
 * dès lors que la numérotation avait bougé, et laissait croire à un avoir
 * rattaché au mauvais client.
 */
function objetAffiche(f: FactureEmise): string {
  if (f.type !== "avoir" || !f.factureOrigine) return f.objet || "—"
  const motif = f.notes?.trim() || f.objet?.split(" — ").slice(1).join(" — ").trim() || ""
  return `Avoir sur facture ${f.factureOrigine.numero}${motif ? ` — ${motif}` : ""}`
}

const SANS_LIVRAISON = { livraisonDifferente: false, adresseLivraison: "", codePostalLivraison: "", villeLivraison: "", paysLivraison: "France" }

export default function FacturesPage() {
  const devise = useDevise()
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  const formatPiece = (value: number, snapshot: unknown, date?: string) => {
    // Sans devise historique connue, ne jamais réétiqueter une pièce émise.
    const monnaie = monnaieFacture(snapshot, date)
    return monnaie === "EUR" || monnaie === "XPF" ? formatMontantDevise(value, monnaie) : "—"
  }
  const { peutEcrire } = useExploitation()
  const { toast } = useToast()
  const [activeTab, setActiveTab] = React.useState("impayees")
  React.useEffect(() => {
    const lire = () => {
      const t = new URLSearchParams(window.location.search).get('tab')
      if (t && ['impayees', 'emises', 'generer', 'avoir', 'devis', 'livraisons'].includes(t)) setActiveTab(t)
    }
    lire(); window.addEventListener('popstate', lire)
    return () => window.removeEventListener('popstate', lire)
  }, [])
  function changerOnglet(t: string) {
    setActiveTab(t)
    const q = new URLSearchParams(window.location.search); q.set('tab', t); q.delete('document')
    updateDashboardSearchParams(q, 'push')
  }
  const [isLoading, setIsLoading] = React.useState(true)
  // Nombre, totaux par devise et lignes viennent du serveur, comme au bilan ;
  // `null` : pas encore lus, ou lecture refusée ou coupée.
  const [impayees, setImpayees] = React.useState<DetailImpayees<Impayee> | null>(null)
  const nombreImpayees = impayees?.nombre ?? 0
  const [facturesEmises, setFacturesEmises] = React.useState<FactureEmise[]>([])

  // État formulaire facture
  const [factureData, setFactureData] = React.useState({
    // QA cmsqln4om — ce champ affichait un numéro TIRÉ AU HASARD, différent à
    // chaque rechargement, jamais envoyé au serveur et jamais retenu. Le numéro
    // qui fait foi est réservé par la séquence légale continue (SequenceFacture)
    // au moment de l'enregistrement, et rendu par la réponse.
    numero: "",
    date: todayLocalISO(),
    echeance: jourLocalISO(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)),
    client: "",
    adresse: "",
    // Ticket cmvfljaru (2026-10-19) — fiche client choisie (id) ; `sansFiche`
    // quand l'utilisateur refuse le rattachement proposé pour un nom exact.
    // Le champ « Email » a disparu : il n'était jamais envoyé, le courriel
    // imprimé est celui de la fiche.
    clientId: "",
    sansFiche: false,
    objet: "",
    notes: "",
    // Facturation électronique (lot 1) : catégorie de l'opération (BT-23) et
    // livraison si elle diffère de la facture (BT-72, BG-15).
    categorieOperation: "biens",
    dateLivraison: "",
    livraisonDifferente: false,
    adresseLivraison: "",
    codePostalLivraison: "",
    villeLivraison: "",
    paysLivraison: "France",
  })
  const cleStockFacture = React.useRef<string | null>(null)
  const [lignes, setLignes] = React.useState<LigneFacture[]>([
    { id: "1", description: "", quantite: 1, unite: "unité", prixUnitaire: 0, tauxTVA: 5.5, tauxChoisi: 5.5, montantHT: 0, montantTVA: 0, montantTTC: 0 }
  ])
  const [savingFacture, setSavingFacture] = React.useState(false)
  const [clientsFiches, setClientsFiches] = React.useState<ClientFiche[]>([])
  const [exploitationOk, setExploitationOk] = React.useState<boolean | null>(null)

  const [regimeTva, setRegimeTva] = React.useState<string | null>(null)

  // Fiche choisie au sélecteur, sinon fiche désignée par le nom saisi
  // (`clientDesigneParNom`, même règle que le contrôle de la route) : dans les
  // deux cas son id est envoyé, la route ne devine plus rien.
  const ficheChoisie = clientsFiches.find((c) => String(c.id) === factureData.clientId) ?? null
  const ficheDuNom = !ficheChoisie && !factureData.sansFiche ? clientDesigneParNom(clientsFiches, factureData.client) : null
  const ficheRattachee = ficheChoisie ?? ficheDuNom

  // L'adresse et la livraison valent pour la fiche affichée quand elles ont été
  // saisies. Un nom tapé passe par des états sans fiche entre deux clients : la
  // comparaison se fait en quittant le champ (suites de FB-T3HXAO : le nom de A
  // remplacé par celui de B, avec ou sans fiche, envoyait l'adresse de A).
  const ficheDesSaisies = React.useRef<Pick<ClientFiche, "id" | "nom"> | null>(null)
  const saisirPourClient = (champs: Partial<typeof factureData>) => {
    ficheDesSaisies.current = ficheRattachee
    setFactureData({ ...factureData, ...champs })
  }
  const quitterNom = () => {
    if (ficheChoisie || !factureData.client.trim()) return
    const avant = ficheDesSaisies.current
    const memeClient = !avant || (ficheDuNom
      ? avant.id === ficheDuNom.id
      : normaliserNomClient(avant.nom) === normaliserNomClient(factureData.client))
    ficheDesSaisies.current = ficheDuNom ?? (memeClient ? avant : null)
    if (!memeClient) setFactureData({ ...factureData, adresse: "", ...SANS_LIVRAISON })
  }

  // « Sans fiche » : aucun rattachement, même si le nom saisi désigne une fiche
  // (la route reçoit clientId null). L'adresse venue de la fiche part avec elle.
  const detacherFiche = () => setFactureData({
    ...factureData, clientId: "", sansFiche: true,
    adresse: apresChangementDeChoix(factureData.adresse, ficheRattachee ? adresseDeFiche(ficheRattachee) : "", ""),
  })
  const choisirFiche = (id: string) => {
    const fiche = clientsFiches.find((c) => String(c.id) === id)
    if (!fiche) {
      detacherFiche()
      return
    }
    const precedente = ficheRattachee?.id ?? ficheDesSaisies.current?.id ?? null
    ficheDesSaisies.current = fiche
    setFactureData({
      ...factureData, clientId: String(fiche.id), sansFiche: false, client: fiche.nom,
      adresse: adresseApresChoix(fiche, { ficheId: ficheRattachee?.id, adresse: factureData.adresse }),
      // La livraison saisie pour un autre client ne part pas chez celui-ci.
      ...(precedente !== null && precedente !== fiche.id ? SANS_LIVRAISON : {}),
    })
  }

  // Franchise 293B / non-assujetti / TGC : pas de TVA à facturer. Le formulaire
  // forçait quand même 5,5 % à l'affichage alors que la facture émise est à 0
  // (creerFacture neutralise côté serveur) → aperçu trompeur (audit #48).
  // Ticket cmvfljaru (revue 2026-10-19) — une fiche exonérée de TVA
  // (`exonererTVA`) impose aussi 0 % : creerFacture l'applique côté serveur
  // (le TTC saisi devenait le HT alors que l'écran affichait la TVA). L'écran
  // suit désormais la même règle que le serveur.
  const fermeSansTaxe = factureSansTaxe(regimeTva)
  const sansTaxe = fermeSansTaxe || !!ficheRattachee?.exonererTVA
  const erreurEcheance = factureData.date ? refusEcheance({ date: factureData.date, dateEcheance: factureData.echeance }) : null

  // DEV1 #7 — État formulaire avoir refondu : sélecteur facture origine,
  // recopie auto client + montant, persistance via /api/comptabilite/factures
  // (numéro AV-AAAA-XXXX généré séquentiellement côté serveur via
  // SequenceFacture FOR UPDATE).
  const [avoirData, setAvoirData] = React.useState({
    factureOrigineId: "",
    date: todayLocalISO(),
    motif: "",
    montant: "",
    tauxTVA: "5.5",
    // COM-04 : montant TTC par taux quand la facture d'origine en porte plusieurs.
    ventilation: {} as Record<string, string>,
  })
  const [savingAvoir, setSavingAvoir] = React.useState(false)
  // Lecture refusée ou coupée : à distinguer d'une liste vide.
  const [emisesIllisibles, setEmisesIllisibles] = React.useState(false)
  // Ticket cmvfljaru — fiches clients actives, et réglages de la ferme. Non lus,
  // ils ne passent ni pour « aucune fiche » ni pour « identité non configurée ».
  const lectures = useListesDeChoix(React.useCallback(() => lireListesDeChoix({
    "les fiches clients": { url: '/api/comptabilite/clients?actif=true', recevoir: (json) => setClientsFiches(lignesDe<ClientFiche>(json)) },
    "les réglages de la ferme": {
      url: '/api/exploitation',
      recevoir: (json) => {
        const { data } = json as { data: { regimeTva?: string | null } | null }
        setExploitationOk(!!data)
        setRegimeTva(data?.regimeTva ?? null)
      },
    },
  }), []))
  const origineAvoir = facturesEmises.find((f) => String(f.id) === avoirData.factureOrigineId)
  // Une note de crédit suit la devise figée de la pièce qu'elle corrige,
  // même si l'exploitation a changé de territoire depuis son émission.
  const monnaieAvoir = monnaieFacture(origineAvoir?.emetteurSnapshot, origineAvoir?.date)
  const deviseAvoir = monnaieAvoir === "EUR" || monnaieAvoir === "XPF" ? monnaieAvoir : null
  // Le serveur fige sur l'avoir l'instantané (devise comprise) de la facture
  // d'origine : la devise courante de l'exploitation ne limite plus la création.
  // Seule une origine sans devise figée connue est refusée, ici comme au serveur.
  const erreurDeviseAvoir = origineAvoir && deviseAvoir === null
    ? "La devise historique de cette facture est inconnue. Faites vérifier la facture avant de créer un avoir."
    : null
  const erreurDateAvoir = origineAvoir && avoirData.date ? refusDateAvoir(origineAvoir, avoirData.date) : null
  // Avoirs non annulés de tous les exercices : ce qu'ils ont déjà crédité
  // décide du HT et de la TVA de celui qui solde la facture (FB-X59O1W).
  const [avoirsConnus, setAvoirsConnus] = React.useState<FactureEmise[]>([])
  // COM-04 : taux de la facture d'origine choisie (plusieurs taux = saisie par taux).
  const tauxOrigineAvoir = React.useMemo(
    () => ventilationOrigine(
      origineAvoir?.lignes,
      avoirsConnus.filter((a) => a.factureOrigineId === origineAvoir?.id).flatMap((a) => a.lignes ?? []),
    ),
    [origineAvoir, avoirsConnus],
  )
  const avoirMultiTaux = tauxOrigineAvoir.length > 1
  // Une ancienne facture en francs CFP peut porter des centimes : son avoir doit pouvoir les reprendre.
  const resteAvoir = tauxOrigineAvoir.length === 1 ? resteACrediter(tauxOrigineAvoir[0]) : 0
  const avoirEnFrancs = deviseAvoir === "XPF" && Number.isInteger(resteAvoir)
  const formatReste = (n: number) => deviseAvoir === "XPF" && !Number.isInteger(n) ? `${n.toFixed(2).replace(".", ",")} F` : formatMontantDevise(n, deviseAvoir ?? "EUR")
  // Les lignes annoncées à l'écran sont celles envoyées. Un avoir total reprend
  // les lignes de l'origine (TVA arrondie ligne par ligne).
  const lignesAvoir = React.useMemo(() => {
    if (avoirMultiTaux) {
      const ttcParTaux = Object.fromEntries(Object.entries(avoirData.ventilation).map(([t, v]) => [t, lireNombreSaisi(v) || 0]))
      return lignesAvoirVentile(tauxOrigineAvoir, ttcParTaux, avoirData.motif)
    }
    // Facture ancienne sans lignes, ou autre taux choisi : rien à quoi se tenir.
    const taux = parseFloat(avoirData.tauxTVA)
    const origine = tauxOrigineAvoir.find((t) => t.taux === taux) ?? { taux, ht: 0, tva: 0, ttc: 0, lignes: [] }
    return lignesAvoirVentile([origine], { [String(taux)]: lireNombreSaisi(avoirData.montant) || 0 }, avoirData.motif, false)
  }, [avoirMultiTaux, tauxOrigineAvoir, avoirData])
  // « 52,50. » vaudrait zéro : l'avoir partirait sans ce montant.
  const avoirIllisible = (avoirMultiTaux ? Object.values(avoirData.ventilation) : [avoirData.montant]).some((s) => Number.isNaN(lireNombreSaisi(s)))
  const totalAvoir = (cle: "montantHT" | "montantTVA" | "montantTTC") =>
    lignesAvoir.reduce((s, l) => s + Math.round(l[cle] * 100), 0) / 100

  // `squelette` à faux : relecture après un règlement (D374, onglet Impayées).
  // La liste reste montée derrière la fenêtre des règlements : l'utilisateur
  // relit le versement et le reste à payer.
  // Numéro de la dernière demande : la fenêtre restant ouverte, un règlement
  // puis son annulation lancent deux relectures, et la plus ancienne, si elle
  // répond la dernière, ne remplace pas la liste à jour.
  const demandeImpayees = React.useRef(0)
  const fetchImpayees = React.useCallback(async (squelette = true) => {
    const numero = ++demandeImpayees.current
    if (squelette) setIsLoading(true)
    try {
      const [impayeesRes, avoirsRes] = await Promise.all([
        fetch('/api/comptabilite/impayees'),
        // Tous les exercices, pour l'onglet Avoir : un avoir de janvier peut
        // corriger une facture de décembre.
        fetch('/api/comptabilite/factures?year=all&type=avoir'),
      ])
      // Une source illisible n'annonce pas que tout est payé : l'écran le dit.
      if (!impayeesRes.ok || !avoirsRes.ok) throw new Error('Créances illisibles')
      const creances: DetailImpayees<Impayee> = await impayeesRes.json()
      const avoirs: FactureEmise[] = (await avoirsRes.json()).data
      if (numero !== demandeImpayees.current) return
      setAvoirsConnus(avoirs.filter((f) => f.statut !== "annulee"))
      setImpayees(creances)
    } catch {
      if (numero !== demandeImpayees.current) return
      setImpayees(null)
    } finally {
      if (numero === demandeImpayees.current) setIsLoading(false)
    }
  }, [])

  // Revue 2026-09-28 — la page était câblée sur l'année civile courante, sans
  // sélecteur : au 1er janvier, toutes les factures émises en décembre (PDF,
  // avoirs, encaissements) sortaient du seul écran qui les gère.
  const [selectedYear, setSelectedYear] = React.useState(new Date().getFullYear())
  const years = React.useMemo(() => getAvailableYears(), [])
  const anneesProposees = years.includes(selectedYear) ? years : [...years, selectedYear].sort((a, b) => b - a)
  // D419 — un lien de la recherche globale porte l'exercice de la facture
  // (`?annee=`) : sans lui, une facture de l'an passé restait hors de la liste.
  React.useEffect(() => {
    const annee = Number(new URLSearchParams(window.location.search).get('annee'))
    if (Number.isInteger(annee) && years.includes(annee)) setSelectedYear(annee)
  }, [years])
  // Une récolte, un bois ou une vente pointe SA facture (`?id=`). Le lien
  // n'était pas lu : la page s'ouvrait sur les impayées de l'année en cours,
  // sans la facture demandée dès qu'elle était réglée ou d'un autre exercice.
  const [factureDemandee, setFactureDemandee] = React.useState<number | null>(null)
  const montrerLigne = React.useCallback((ligne: HTMLTableRowElement | null) => ligne?.scrollIntoView({ block: 'center' }), [])
  React.useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const id = q.get('id')
    if (!id) return
    let annule = false
    fetch(`/api/comptabilite/factures?id=${encodeURIComponent(id)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Facture illisible')
        const [trouvee] = ((await res.json()).data ?? []) as FactureEmise[]
        if (annule) return
        if (!trouvee) {
          toast({ variant: 'destructive', title: 'Facture introuvable', description: 'Elle n’existe plus.' })
          return
        }
        const annee = Number(dateIsoFacture(trouvee.date).slice(0, 4))
        setSelectedYear(annee)
        setActiveTab('emises')
        setFactureDemandee(trouvee.id)
        q.delete('id'); q.set('tab', 'emises'); q.set('annee', String(annee))
        updateDashboardSearchParams(q, 'replace')
      })
      .catch(() => {
        if (!annule) toast({ variant: 'destructive', title: 'Facture non ouverte', description: 'Vérifiez votre connexion puis actualisez la page.' })
      })
    return () => { annule = true }
  }, [toast])
  // Numéro de la dernière demande : la réponse d'un exercice quitté entre-temps
  // ne remplace pas la liste de l'exercice affiché (équipe debug, D165).
  const demandeEmises = React.useRef(0)
  // Base de la portée sous laquelle la clé d'un avoir envoyé est gardée, facture par facture (une référence,
  // pas un état : rien ne se redessine quand elle arrive).
  const porteeAvoirs = React.useRef<string | null>(null)
  const fetchFacturesEmises = React.useCallback(async () => {
    const numero = ++demandeEmises.current
    try {
      const res = await fetch(`/api/comptabilite/factures?year=${selectedYear}`)
      if (!res.ok) throw new Error('Factures illisibles')
      const data = await res.json()
      if (numero !== demandeEmises.current) return
      if (typeof data?.porteeAvoirs === "string") porteeAvoirs.current = data.porteeAvoirs
      setFacturesEmises(Array.isArray(data) ? data : (data.data || data.factures || []))
      setEmisesIllisibles(false)
    } catch {
      // Ni « aucune facture », ni celles de l'exercice précédent.
      if (numero !== demandeEmises.current) return
      setFacturesEmises([])
      setEmisesIllisibles(true)
    }
  }, [selectedYear])

  // Une mutation de créance doit actualiser les deux vues, y compris lorsque
  // l'onglet Impayées n'est pas affiché au moment de son succès.
  const rafraichirFactures = React.useCallback(async () => {
    await Promise.all([fetchFacturesEmises(), fetchImpayees()])
  }, [fetchFacturesEmises, fetchImpayees])
  const relireApresReglement = React.useCallback(async () => {
    await Promise.all([fetchFacturesEmises(), fetchImpayees(false)])
  }, [fetchFacturesEmises, fetchImpayees])
  // Règlements d'une créance de l'onglet Impayées. La fenêtre vit hors de la
  // ligne : un versement qui solde la créance retire la ligne, et la fenêtre
  // doit rester ouverte sur le versement confirmé (D374).
  const [reglementsImpayee, setReglementsImpayee] = React.useState<Pick<Impayee, 'source' | 'id'> | null>(null)
  const [reglementsImpayeeOuverts, setReglementsImpayeeOuverts] = React.useState(false)
  // Sans DialogTrigger, Radix ne rend pas le focus à la fermeture : la page le
  // rend au bouton qui a ouvert la fenêtre ou, si le versement a soldé la
  // créance et retiré sa ligne, au contenu de l'onglet.
  const boutonReglementsImpayee = React.useRef<HTMLButtonElement | null>(null)
  const ongletImpayees = React.useRef<HTMLDivElement | null>(null)
  const rendreFocusApresReglements = React.useCallback((event: Event) => {
    event.preventDefault()
    const bouton = boutonReglementsImpayee.current
    ;(bouton?.isConnected ? bouton : ongletImpayees.current)?.focus()
  }, [])
  // La fenêtre vit dans l'onglet : le quitter, y compris par l'historique du
  // navigateur, la démonte. Elle ne doit pas se rouvrir seule au retour.
  React.useEffect(() => {
    if (activeTab !== 'impayees') setReglementsImpayeeOuverts(false)
  }, [activeTab])

  React.useEffect(() => {
    void rafraichirFactures()
  }, [rafraichirFactures])

  // QA 2026-05-15 — Bug #13 : "Télécharger PDF" sans effet sur certains
  // navigateurs. L'ancienne implémentation créait un `<a download>` qui
  // déclenchait une navigation silencieuse (pas de download) si la
  // réponse 500ait côté backend, ou bloquait si la réponse 307ait vers
  // /login. On passe par fetch + Blob pour :
  //   * remonter les erreurs serveur (toast + console)
  //   * forcer le download via Blob URL
  //   * ne pas naviguer hors page si l'auth échoue
  /**
   * Ouvre la facture dans l'écran d'aperçu (2026-08-19).
   *
   * Avant : la facture était récupérée en blob puis poussée dans un
   * `<a download>` programmatique — donc un téléchargement natif, systématique.
   * On ne pouvait pas relire une facture avant de l'envoyer sans encombrer son
   * dossier de téléchargements, et un contrôle mené au navigateur perdait la
   * main dès l'ouverture du fichier. L'aperçu affiche le document dans la
   * fenêtre et garde le téléchargement à un clic.
   */
  const apercuFacturePDF = (factureId: number, numero: string, type?: string) => {
    // Un avoir n'est pas une facture : la fenêtre le nomme comme son PDF (contre-revue du 2026-12-31).
    ouvrirApercu(`/api/comptabilite/factures/${factureId}/pdf`, `${type === "avoir" ? "Avoir" : "Facture"} ${numero}`)
  }

  /** UBL 2.1 (XML) ou Factur-X (PDF/A-3 avec XML CII) : même contrôle de complétude côté serveur (422 détaillé). */
  const telechargerExportFacture = async (factureId: number, numero: string, format: "ubl" | "facturx") => {
    const libelle = format === "ubl" ? "UBL" : "Factur-X"
    try {
      const res = await fetch(`/api/comptabilite/factures/${factureId}/${format}`, { credentials: "include" })
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}))
        const details = Array.isArray(payload.details) ? payload.details.join(" · ") : ""
        toast({ variant: "destructive", title: `Export ${libelle} impossible`, description: [payload.error || `Erreur ${res.status}`, details].filter(Boolean).join(" — ") })
        return
      }
      const url = URL.createObjectURL(await res.blob())
      const link = document.createElement("a")
      link.href = url
      link.download = format === "ubl" ? `${numero}.ubl.xml` : `${numero}-facturx.pdf`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      toast({ variant: "destructive", title: `Export ${libelle} impossible`, description: "Erreur réseau" })
    }
  }

  // Transition de statut d'une facture émise (machine à états côté API :
  // emise→payee pose la date de paiement, emise→annulee est définitif).
  const updateFactureStatut = async (factureId: number, statut: string, successMsg: string) => {
    try {
      const res = await fetch("/api/comptabilite/factures", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: factureId, statut }),
      })
      if (res.ok) {
        toast({ title: successMsg })
        void rafraichirFactures()
      } else {
        const p = await res.json().catch(() => null)
        toast({ variant: "destructive", title: "Erreur", description: p?.error || "Changement de statut impossible" })
      }
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "Erreur réseau" })
    }
  }

  const annulerFacture = async (f: FactureEmise) => {
    const avoir = f.type === "avoir"
    if (!(await confirmDialog(`Annuler définitivement ${avoir ? "l’avoir" : "la facture"} ${f.numero} ?`))) return
    updateFactureStatut(f.id, "annulee", avoir ? "Avoir annulé" : "Facture annulée")
  }

  const ligneVide = (): LigneFacture => (
    { id: String(Date.now()), description: "", quantite: 1, unite: "unité", prixUnitaire: 0, tauxTVA: 5.5, tauxChoisi: 5.5, montantHT: 0, montantTVA: 0, montantTTC: 0 }
  )
  const addLigne = () => setLignes([...lignes, ligneVide()])

  /** Montants d'une ligne ; en franchise ou pour un client exonéré, la TVA est nulle quelle que soit la catégorie. */
  const calculerLigne = (l: LigneFacture, exonere: boolean): LigneFacture => {
    const tauxEffectif = exonere ? 0 : l.tauxChoisi
    // D341 — même arrondi décimal que les devis et les bons (23 × 5,5 % = 1,27).
    return { ...l, tauxTVA: tauxEffectif, ...montantsLigne(l.quantite, l.prixUnitaire, tauxEffectif, devise ?? undefined) }
  }
  const recalcLigne = (l: LigneFacture): LigneFacture => calculerLigne(l, sansTaxe)

  // Rattacher ou détacher une fiche exonérée (ou charger le régime, la devise)
  // change le taux ou l'arrondi applicable : toutes les lignes sont recalculées.
  React.useEffect(() => {
    setLignes((ls) => ls.map((l) => calculerLigne(l, sansTaxe)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sansTaxe, devise])

  const updateLigne = <K extends keyof LigneFacture>(id: string, field: K, value: LigneFacture[K]) => {
    setLignes(lignes.map(l => {
      if (l.id !== id) return l
      const updated: LigneFacture = field === 'tauxTVA'
        ? { ...l, tauxTVA: value as number, tauxChoisi: value as number }
        : { ...l, [field]: value, ...(field === 'prixUnitaire' ? { prixAffiche: undefined } : {}) }
      if (field === 'quantite' || field === 'prixUnitaire' || field === 'tauxTVA') {
        return recalcLigne(updated)
      }
      return updated
    }))
  }

  const [stocksFacture, setStocksFacture] = React.useState<ArticleStockCommercial[]>([])
  // Retour en stock d'une facture : sa date se demande. Daté du jour de la saisie,
  // le retour interdisait de refaire à sa vraie date une vente saisie par erreur.
  // Dernier état de la page, exprès : un essai de la zone privée lit les états par leur rang.
  const [retourFacture, setRetourFacture] = React.useState<{ id: number; date: string } | null>(null)
  const ajouterStockFacture = (a: ArticleStockCommercial) => {
    const prix = prixHTDuStock(a, fermeSansTaxe) ?? 0
    const ligne = recalcLigne({ id: crypto.randomUUID(), description: a.nom, quantite: 1, unite: a.unite,
      prixUnitaire: prix, prixAffiche: prixDansUnChamp(prix), tauxTVA: a.tauxTVA, tauxChoisi: a.tauxTVA,
      montantHT: 0, montantTVA: 0, montantTTC: 0, articleStockType: a.type, articleStockId: a.id, articleNom: a.nom })
    setLignes((ls) => ls.length === 1 && !ls[0].description ? [ligne] : [...ls, ligne])
  }
  /** « soit 7,00 € TTC » sous un prix repris du stock. */
  const mentionTTC = (l: LigneFacture) =>
    l.prixAffiche === undefined ? null : mentionPrixUnitaireTTC({ prixUnitaire: l.prixUnitaire, tauxTVA: l.tauxTVA }, devise ?? undefined)
  const removeLigne = (id: string) => {
    // Seule ligne, venue du stock : elle se vide, un produit bloqué ne doit pas rester coincé.
    setLignes(lignes.length > 1 ? lignes.filter(l => l.id !== id) : [ligneVide()])
  }

  const totalHT = arrondir(lignes.reduce((s, l) => s + l.montantHT, 0))
  const totalTVA = arrondir(lignes.reduce((s, l) => s + l.montantTVA, 0))
  const totalFacture = arrondir(lignes.reduce((s, l) => s + l.montantTTC, 0))
  // Ventilation par taux pour affichage
  const totauxParTaux: Record<number, { ht: number; tva: number }> = {}
  for (const l of lignes) {
    if (!totauxParTaux[l.tauxTVA]) totauxParTaux[l.tauxTVA] = { ht: 0, tva: 0 }
    totauxParTaux[l.tauxTVA].ht += l.montantHT
    totauxParTaux[l.tauxTVA].tva += l.montantTVA
  }

  const enregistrerFacture = async () => {
    if (savingFacture || saisieInvalide()) return
    if (!factureData.client.trim()) {
      toast({
        variant: "destructive",
        title: "Client requis",
        description: "Veuillez renseigner le nom du client avant d'enregistrer.",
      })
      return
    }
    const tropPrecise = lignes.findIndex((l) => !quantitePrecise(l.quantite))
    const bloquee = lignes.findIndex((l) => blocageDeLigne(l, stocksFacture))
    const refusSaisie = erreurEcheance ?? (tropPrecise >= 0 ? `Ligne ${tropPrecise + 1}. ${REFUS_PRECISION_QUANTITE}.` : null)
      ?? (bloquee >= 0 ? `Ligne ${bloquee + 1} : ce produit est bloqué à la date de la livraison. Retirez-la de la facture.` : null)
    if (refusSaisie) {
      toast({ variant: "destructive", title: "Facture à corriger", description: refusSaisie })
      return
    }
    setSavingFacture(true)
    try {
      // Un fromage au lait écarté ou un stock promis à la boutique demande une
      // confirmation (422 FROMAGE_LAIT_ECARTE, revue du 2026-12-19, ou
      // STOCK_PROMIS_BOUTIQUE) ; la facture repart confirmée,
      // avec la même clé de création (la première tentative n'a rien créé).
      const envoi = await envoyerAvecConfirmationLait((_confirmer, confirmations) => fetch('/api/comptabilite/factures', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(confirmations.laitEcarte ? { confirmerLaitEcarte: true } : {}),
          ...(confirmations.stockPromis ? { confirmerStockPromis: true } : {}),
          ...(confirmations.misDeCote ? { confirmerMisDeCote: true } : {}),
          type: 'facture',
          cleCreationStock: cleStockFacture.current ||= crypto.randomUUID(),
          // Ticket cmvfljaru — fiche choisie : son id ; refus explicite : null ;
          // sinon absent, et la route rattache la fiche de même nom s'il y en
          // a une seule (identité de l'acheteur figée à l'émission).
          // Ticket cmvfljaru (revue 2026-10-19) — la fiche affichée dans
          // l'encadré (choisie ou désignée par le nom) part par son id ;
          // « Facturer sans la fiche » envoie null. Sans fiche connue, le
          // champ est omis : la route refuse (409) un nom qui désigne une
          // fiche plutôt que de deviner.
          clientId: ficheRattachee ? ficheRattachee.id : factureData.sansFiche ? null : undefined,
          clientNom: ficheRattachee ? ficheRattachee.nom : factureData.client,
          clientAdresse: factureData.adresse || null,
          date: factureData.date,
          dateEcheance: factureData.echeance,
          objet: factureData.objet,
          totalHT,
          totalTVA,
          totalTTC: totalFacture,
          statut: 'emise',
          notes: factureData.notes,
          categorieOperation: factureData.categorieOperation,
          dateLivraison: factureData.dateLivraison || null,
          adresseLivraison: factureData.livraisonDifferente ? factureData.adresseLivraison || null : null,
          codePostalLivraison: factureData.livraisonDifferente ? factureData.codePostalLivraison || null : null,
          villeLivraison: factureData.livraisonDifferente ? factureData.villeLivraison || null : null,
          paysLivraison: factureData.livraisonDifferente ? factureData.paysLivraison || null : null,
          lignes: lignes.map(l => ({
            articleStockType: l.articleStockType, articleStockId: l.articleStockId, articleNom: l.articleNom,
            description: l.description,
            quantite: l.quantite,
            unite: l.unite,
            prixUnitaire: l.prixUnitaire,
            tauxTVA: l.tauxTVA,
            montantHT: l.montantHT,
            montantTVA: l.montantTVA,
            montantTTC: l.montantTTC,
          })),
        }),
      }), { libelleConfirmerLaitEcarte: 'Facturer quand même', libelleConfirmerStockPromis: 'Facturer quand même' })
      if (!envoi) return
      const { res } = envoi
      const json = envoi.json as { error?: string; code?: string; details?: { fieldErrors?: Record<string, string[] | undefined> }; data: { id: number; numero?: string | null; client?: { nom?: string | null } | null } }
      if (!res.ok) {
        const precision = Object.values(json.details?.fieldErrors ?? {}).flat().find(Boolean)
        toast({ variant: 'destructive', title: 'Facture non enregistrée', description: precision || json.error || 'Échec de la création' })
        // La première est partie, annulée depuis ou non : une facture voulue ensuite est une autre facture.
        if (json.code === DEJA_ENREGISTRE || json.code === CODE_ENVOI_ANNULE) { cleStockFacture.current = null; void fetchFacturesEmises() }
        return
      }
      toast({
        title: 'Facture enregistrée',
        description: json.data.client?.nom
          ? `Numéro ${json.data.numero}, rattachée à la fiche « ${json.data.client.nom} »`
          : `Numéro ${json.data.numero}`,
      })
      cleStockFacture.current = null
      // Réinitialise le formulaire
      setLignes([{ id: '1', description: '', quantite: 1, unite: 'unité', prixUnitaire: 0, tauxTVA: 5.5, tauxChoisi: 5.5, montantHT: 0, montantTVA: 0, montantTTC: 0 }])
      setFactureData({
        ...factureData,
        client: '', adresse: '', clientId: '', sansFiche: false, objet: '', notes: '',
        dateLivraison: '', ...SANS_LIVRAISON,
      })
      ficheDesSaisies.current = null
      // Actualise les factures et les créances, puis ouvre le PDF.
      void rafraichirFactures()
      ouvrirApercu(`/api/comptabilite/factures/${json.data.id}/pdf`, `Facture ${json.data.numero ?? ''}`.trim())
      changerOnglet('emises')
    } catch (err) {
      toast({ variant: 'destructive', title: 'Erreur réseau', description: String(err) })
    } finally {
      setSavingFacture(false)
    }
  }

  // DEV1 #7 — Création d'un avoir persistant (Art. 289 CGI).
  // L'avoir devient une Facture type='avoir' avec factureOrigineId pointant
  // vers la facture mère. Numéro AV-AAAA-XXXX généré côté serveur.
  // Le PDF est ensuite ouvert via la route /api/comptabilite/factures/[id]/pdf.
  const createAvoir = async () => {
    if (saisieInvalide()) return
    if (!avoirData.factureOrigineId) {
      toast({ variant: "destructive", title: "Facture d'origine requise" })
      return
    }
    const origine = facturesEmises.find(
      (f: { id: number | string }) => String(f.id) === avoirData.factureOrigineId
    ) as (FactureEmise & Record<string, unknown>) | undefined
    if (!origine) {
      toast({ variant: "destructive", title: "Facture d'origine introuvable" })
      return
    }
    if (erreurDeviseAvoir) {
      toast({ variant: "destructive", title: "Avoir non créé", description: erreurDeviseAvoir })
      return
    }
    if (!avoirData.motif || lignesAvoir.length === 0) {
      toast({ variant: "destructive", title: "Motif et montant requis" })
      return
    }

    setSavingAvoir(true)
    try {
      const res = await fetch("/api/comptabilite/factures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "avoir",
          factureOrigineId: parseInt(avoirData.factureOrigineId, 10),
          date: avoirData.date,
          // Le numéro est généré par le serveur via SequenceFacture FOR UPDATE
          // (séquence AVOIR distincte de FACTURE, cf commit 36b8af5).
          clientId: origine.clientId ?? null,
          clientNom: origine.clientNom ?? "Client",
          clientAdresse: origine.clientAdresse ?? null,
          objet: `Avoir sur facture ${origine.numero} — ${avoirData.motif}`,
          notes: avoirData.motif,
          totalHT: totalAvoir("montantHT"),
          totalTVA: totalAvoir("montantTVA"),
          totalTTC: totalAvoir("montantTTC"),
          lignes: lignesAvoir,
        }),
        // La clé de cet avoir est gardée sous la portée de sa facture jusqu'à la réponse, rechargement
        // compris : réponse perdue puis même remise ressaisie, un second avoir était émis (fiche du 2026-12-31).
        ...(porteeAvoirs.current ? { porteeEnvoi: `${porteeAvoirs.current}:${avoirData.factureOrigineId}` } : {}),
      } as OptionsCreation)
      // Une passerelle qui répond à la place du serveur ne dit pas si l'avoir est créé.
      if (STATUTS_SANS_VERDICT.includes(res.status)) throw new TypeError("Réponse de passerelle")
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        // L'avoir précédent était bien émis, et celui-ci ne dit pas la même chose (après relecture, le reste à
        // créditer a changé et ses lignes avec) : rien n'est émis de plus, la liste se relit pour le montrer.
        if (err.code === DEJA_ENREGISTRE) {
          toast({ variant: "destructive", title: "Avoir déjà émis", description: `${err.error || "Votre avoir précédent était bien émis."} La liste vient d’être relue : vérifiez les avoirs de cette facture avant d’en émettre un autre.`, duration: 30_000 })
          void rafraichirFactures()
          // La saisie ne reste pas prête : un second clic émettait le second avoir sans question.
          setAvoirData({ factureOrigineId: "", date: todayLocalISO(), motif: "", montant: "", tauxTVA: "5.5", ventilation: {} })
          return
        }
        if (err.code === CODE_ENVOI_ANNULE) void rafraichirFactures()
        throw new Error(err.error || "Échec de la création")
      }
      const json = await res.json()
      const created = json.data ?? json
      toast({
        title: "Avoir créé",
        description: `${created.numero} — ${formatPiece(created.totalTTC, created.emetteurSnapshot, created.date)}`,
      })
      // Reset form
      setAvoirData({
        factureOrigineId: "",
        date: todayLocalISO(),
        motif: "",
        montant: "",
        tauxTVA: "5.5",
        ventilation: {},
      })
      void rafraichirFactures()
      // Ouvre le PDF généré côté serveur (mentions légales + snapshot émetteur).
      ouvrirApercu(`/api/comptabilite/factures/${created.id}/pdf`, `Avoir ${created.numero ?? ""}`.trim())
    } catch (err) {
      // Réponse non reçue : l'avoir est peut-être émis. La liste se relit derrière la saisie, qui reste.
      const sansReponse = envoiIncertain(err)
      toast({
        variant: "destructive",
        title: sansReponse ? "Réponse non reçue" : "Erreur",
        description: sansReponse
          ? "L’avoir est peut-être émis : la liste se relit, vérifiez les avoirs de cette facture avant de recommencer. S’il l’était, un nouvel essai vous le dira avant d’en émettre un second, même après avoir rechargé la page."
          : err instanceof Error ? err.message : "Inconnue",
        ...(sansReponse ? { duration: 30_000 } : {}),
      })
      if (sansReponse) void rafraichirFactures()
    } finally {
      setSavingAvoir(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      <header className="border-b border-b-2 border-b-blue-500 bg-white/80 backdrop-blur-sm sticky top-0 z-50">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link href="/comptabilite"><Button variant="ghost" size="sm"><ArrowLeft className="h-4 w-4 mr-2" />Comptabilité</Button></Link>
            <div className="flex items-center gap-2">
              <FileText className="h-6 w-6 text-blue-600" />
              <h1 className="text-xl font-bold">Devis et facturation</h1>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={rafraichirFactures} aria-label="Actualiser" title="Actualiser"><RefreshCw className="h-4 w-4" /></Button>
        </div>
      </header>

      <div className="container mx-auto px-4 py-6">
        <Tabs value={activeTab} onValueChange={changerOnglet}>
          {/* Ticket cmsx6g3gq (QA 2026-08-17, viewport 375 px) — quatre onglets
              en `inline-flex` mesuraient 618 px : c'est le DOCUMENT qui
              débordait, pas le tableau des lignes. Le tableau, lui, a bien son
              conteneur défilant — il apparaissait « à -145 px » simplement
              parce que la page entière était décalée. Les onglets passent donc
              à la ligne sur mobile. */}
          <TabsList className="mb-6 flex h-auto w-full flex-wrap justify-start gap-1">
            <TabsTrigger value="devis">Devis</TabsTrigger>
            <TabsTrigger value="livraisons">Bons de livraison</TabsTrigger>
            <TabsTrigger value="impayees" className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4" />
              Impayées
              {nombreImpayees > 0 && (
                <Badge className="ml-1 bg-amber-500">{nombreImpayees.toLocaleString('fr-FR')}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="emises" className="flex items-center gap-2">
              <FileText className="h-4 w-4" />
              Factures émises
              {facturesEmises.length > 0 && (
                <Badge className="ml-1 bg-blue-500">{facturesEmises.length}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="generer" className="flex items-center gap-2">
              <Plus className="h-4 w-4" />
              Nouvelle facture
            </TabsTrigger>
            <TabsTrigger value="avoir" className="flex items-center gap-2">
              <CreditCard className="h-4 w-4" />
              Avoir
            </TabsTrigger>
          </TabsList>

          <TabsContent value="devis"><DocumentsCommerciaux type="devis" onFacture={() => { void rafraichirFactures(); changerOnglet('emises') }} /></TabsContent>
          <TabsContent value="livraisons"><DocumentsCommerciaux type="livraison" onFacture={() => { void rafraichirFactures(); changerOnglet('emises') }} /></TabsContent>

          {/* Onglet Impayées */}
          <TabsContent value="impayees" ref={ongletImpayees}>
            <div className="grid gap-4 md:grid-cols-2 mb-6">
              <Card className={nombreImpayees > 0 ? "border-amber-200 bg-amber-50" : ""}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm text-muted-foreground">Créances en attente</CardTitle>
                </CardHeader>
                <CardContent>
                  {!impayees ? <p className="text-3xl font-bold">—</p> : (
                    <p className={`text-3xl font-bold ${nombreImpayees > 0 ? 'text-amber-600' : 'text-green-600'}`}>
                      {nombreImpayees.toLocaleString('fr-FR')}
                    </p>
                  )}
                </CardContent>
              </Card>
              <Card className={nombreImpayees > 0 ? "border-amber-200 bg-amber-50" : ""}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm text-muted-foreground">Montant total dû</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-1">
                    {!impayees ? <p className="text-3xl font-bold">—</p> : impayees.totaux.map(({ monnaie, montant }) => (
                      monnaie === 'EUR' || monnaie === 'XPF' || monnaie === null ? (
                        <p key={monnaie ?? 'chargement'} className={`break-words text-3xl font-bold ${nombreImpayees > 0 ? 'text-amber-600' : 'text-green-600'}`}>
                          {monnaie === null ? '—' : formatMontantDevise(montant, monnaie)}
                        </p>
                      ) : (
                        <p key={monnaie} className="text-sm text-amber-800">
                          Total indisponible : devise historique inconnue pour certaines créances.
                        </p>
                      )
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                {/* QA cmswu9r5x — l'onglet liste des créances clients
                    (factures, ventes, commandes boutique). */}
                <CardTitle>Créances en attente de paiement</CardTitle>
                {impayees && impayees.data.length < nombreImpayees && (
                  <CardDescription>
                    {impayees.data.length.toLocaleString('fr-FR')} lignes affichées sur {nombreImpayees.toLocaleString('fr-FR')}, les plus anciennes d’abord. Le total compte toutes les créances.
                  </CardDescription>
                )}
              </CardHeader>
              <CardContent className="p-0">
                {isLoading ? (
                  <div className="p-8 space-y-4">{[...Array(3)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
                ) : !impayees ? (
                  <p role="alert" className="p-8 text-center text-red-700">Impossible de charger les créances. Actualisez la page.</p>
                ) : nombreImpayees === 0 ? (
                  <div className="p-8 text-center">
                    <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-green-100 flex items-center justify-center">
                      <Check className="h-8 w-8 text-green-600" />
                    </div>
                    <p className="text-lg font-medium text-green-600">Toutes les factures sont payées !</p>
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>N°</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Ancienneté</TableHead>
                        <TableHead>Description</TableHead>
                        <TableHead>Client</TableHead>
                        <TableHead className="text-right">Montant</TableHead>
                        <TableHead></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {impayees.data.map((item) => {
                        const days = ancienneteImpayee(item.date, new Date())
                        return (
                          <TableRow key={`${item.source}-${item.id}`} className={days > 30 ? "bg-red-50" : days > 14 ? "bg-orange-50" : ""}>
                            {/* QA cmswu9r5x — le numéro était calculé par le
                                helper mais jamais affiché. */}
                            <TableCell className="text-muted-foreground">{item.numero || '—'}</TableCell>
                            <TableCell>{formatJourPiece(item.date)}</TableCell>
                            <TableCell>
                              <Badge className={
                                days > 30 ? "bg-red-100 text-red-800" :
                                days > 14 ? "bg-orange-100 text-orange-800" :
                                "bg-yellow-100 text-yellow-800"
                              }>
                                {days} jour{Math.abs(days) > 1 ? 's' : ''}
                              </Badge>
                            </TableCell>
                            <TableCell className="max-w-[200px] truncate">{item.description}</TableCell>
                            <TableCell>
                              {item.clientId && item.client
                                ? <Link href={`/comptabilite/clients?client=${item.clientId}`} className="underline underline-offset-2">{item.client}</Link>
                                : item.client || '-'}
                            </TableCell>
                            <TableCell className="text-right font-bold text-amber-600">
                              {item.monnaie === null ? "—" : formatMontantDevise(item.montant, item.monnaie)}
                            </TableCell>
                            <TableCell>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                aria-haspopup="dialog"
                                aria-expanded={reglementsImpayeeOuverts && reglementsImpayee?.source === item.source && reglementsImpayee.id === item.id}
                                onClick={(event) => {
                                  boutonReglementsImpayee.current = event.currentTarget
                                  setReglementsImpayee({ source: item.source, id: item.id })
                                  setReglementsImpayeeOuverts(true)
                                }}
                              >
                                Règlements
                              </Button>
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
            {reglementsImpayee && (
              <ReglementsDialog
                key={`${reglementsImpayee.source}-${reglementsImpayee.id}`}
                type={reglementsImpayee.source}
                id={reglementsImpayee.id}
                declencheur={false}
                ouvert={reglementsImpayeeOuverts}
                onOuvertChange={setReglementsImpayeeOuverts}
                onCloseAutoFocus={rendreFocusApresReglements}
                onChange={relireApresReglement}
              />
            )}
          </TabsContent>

          {/* Onglet Factures émises */}
          <TabsContent value="emises">
            <p className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
              Les exports UBL 2.1 et Factur-X produisent un fichier structuré contrôlé avant téléchargement. Ils ne constituent pas une transmission réglementaire : l’envoi doit passer par une plateforme agréée (obligatoire pour l’émission des PME et micro-entreprises à partir du 1er septembre 2027).
            </p>
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <CardTitle>Factures émises {selectedYear}</CardTitle>
                  <SelectNatif
                    aria-label="Exercice des factures émises"
                    title="Exercice"
                    className="w-[110px]"
                    value={String(selectedYear)}
                    onChange={(e) => {
                      // Aucune ligne de l'exercice quitté ne reste cliquable pendant le chargement.
                      setFacturesEmises([])
                      setSelectedYear(parseInt(e.target.value, 10))
                      // L'adresse suit : recharger ramenait l'exercice du lien d'arrivée.
                      const q = new URLSearchParams(window.location.search)
                      q.set('annee', e.target.value)
                      updateDashboardSearchParams(q, 'replace')
                    }}
                  >
                    {anneesProposees.map((y) => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </SelectNatif>
                </div>
                <CardDescription>
                  Téléchargez vos factures au format PDF
                </CardDescription>
              </CardHeader>
              <CardContent>
                {emisesIllisibles ? (
                  <p role="alert" className="text-center text-red-700 py-8">
                    Impossible de charger les factures. Actualisez la page.
                  </p>
                ) : facturesEmises.length === 0 ? (
                  <p className="text-center text-muted-foreground py-8">
                    Aucune facture émise cette année.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>N°</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Client</TableHead>
                        <TableHead>Objet</TableHead>
                        <TableHead className="text-right">Total TTC</TableHead>
                        <TableHead>Statut</TableHead>
                        <TableHead className="text-right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {facturesEmises.map((f) => (
                        <TableRow
                          key={f.id}
                          ref={f.id === factureDemandee ? montrerLigne : undefined}
                          className={f.id === factureDemandee ? 'bg-amber-50' : undefined}
                        >
                          <TableCell className="font-medium">{f.numero}</TableCell>
                          <TableCell>{formatJourPiece(f.date)}</TableCell>
                          <TableCell className="capitalize">{f.type}</TableCell>
                          <TableCell className="max-w-[180px] truncate">{f.clientNom}</TableCell>
                          <TableCell className="max-w-[200px] truncate text-muted-foreground">
                            {objetAffiche(f)}
                            {f.documentsCommerciaux?.map((d) => <a key={d.id} className="mt-1 block text-xs text-primary underline" href={`/comptabilite/factures?tab=${d.type === 'devis' ? 'devis' : 'livraisons'}&document=${d.id}`}>{d.numero}</a>)}
                          </TableCell>
                          <TableCell className="text-right font-medium">{formatPiece(f.totalTTC, f.emetteurSnapshot, f.date)}</TableCell>
                          <TableCell>
                            <Badge
                              className={
                                f.statut === "payee"
                                  ? "bg-green-100 text-green-800"
                                  : f.statut === "annulee"
                                    ? "bg-red-100 text-red-800"
                                    : "bg-blue-100 text-blue-800"
                              }
                            >
                              {/* BUG #15 : libellé FR accentué pour l'affichage,
                                  le statut canonique reste « payee » côté data. */}
                              {f.statut === "payee"
                                ? "Payée"
                                : f.statut === "annulee"
                                  ? "Annulée"
                                  : f.statut === "emise"
                                    ? "Émise"
                                    : f.statut === "envoyee"
                                      ? "Envoyée"
                                      : f.statut === "partielle"
                                        ? "Partielle"
                                        : f.statut === "brouillon"
                                          ? "Brouillon"
                                          : f.statut}
                            </Badge>
                            {f.type !== 'avoir' && f.statut === 'payee' && f.montantRegle == null && <p className="mt-1 text-xs text-muted-foreground">Paiement déclaré sans détail. À vérifier dans Règlements.</p>}
                            {f.type !== 'avoir' && f.montantRegle != null && <p className="mt-1 text-xs text-muted-foreground">Versements : {formatPiece(f.montantRegle, f.emetteurSnapshot, f.date)}</p>}
                          </TableCell>
                          <TableCell className="text-right">
                            {peutEcrire && !!f.mouvementsStock?.length && (f.mouvementsStock.filter((m) => m.quantite < 0).length === f.mouvementsStock.filter((m) => m.quantite > 0).length ? <span className="block text-xs text-muted-foreground">Stock retourné</span> : retourFacture?.id === f.id ? (
                              <form className="ml-auto flex max-w-xs flex-col items-end gap-1 text-right" onSubmit={async (e) => {
                                e.preventDefault()
                                const r = await fetch(`/api/comptabilite/factures/${f.id}/stock`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'retourner', dateRetour: retourFacture.date }) })
                                const j = await r.json().catch(() => null)
                                if (!r.ok) { toast({ variant: 'destructive', title: 'Retour impossible', description: j?.error }); return }
                                setRetourFacture(null)
                                toast({ title: 'Quantités remises en stock' }); fetchFacturesEmises()
                              }}>
                                <Label htmlFor={`retour-facture-${f.id}`} className="text-xs">Revenu en stock le</Label>
                                <Input id={`retour-facture-${f.id}`} type="date" required className="h-8 w-40" min={dateIsoFacture(f.dateLivraison ?? f.date)} max={dateIsoFacture(new Date())} value={retourFacture.date} onChange={(e) => setRetourFacture({ id: f.id, date: e.target.value })} />
                                <p className="text-xs text-muted-foreground">Toutes les quantités liées à cette facture reviennent en stock à cette date. Pour une vente saisie par erreur, indiquez le jour de la vente. La facture reste inchangée : émettez un avoir si un remboursement est dû.</p>
                                <div className="flex gap-1">
                                  <Button size="sm" type="submit">Remettre en stock</Button>
                                  <Button size="sm" type="button" variant="ghost" onClick={() => setRetourFacture(null)}>Annuler</Button>
                                </div>
                              </form>
                            ) : <Button size="sm" variant="outline" onClick={() => setRetourFacture({ id: f.id, date: dateIsoFacture(new Date()) })}>Retour en stock</Button>)}
                            <div className="flex flex-wrap items-center justify-end gap-1">
                              {['emise', 'payee'].includes(f.statut) && <EnvoyerDocument type="facture" id={f.id} numero={f.numero} />}
                              {f.type !== 'avoir' && ['emise', 'payee'].includes(f.statut) && <ReglementsDialog type="Facture" id={f.id} onChange={relireApresReglement} />}
                              {f.statut === "emise" && (
                                <>

                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    title={f.type === "avoir" ? "Annuler l’avoir" : "Annuler la facture"}
                                    disabled={!peutEcrire}
                                    onClick={() => annulerFacture(f)}
                                  >
                                    <AlertCircle className="h-4 w-4 text-red-600" />
                                  </Button>
                                </>
                              )}
                              <Button
                                variant="outline"
                                size="sm"
                                title="Afficher la facture — le téléchargement reste disponible dans l'aperçu"
                                onClick={() => apercuFacturePDF(f.id, f.numero, f.type)}
                              >
                                <Eye className="h-4 w-4 mr-1" />
                                PDF
                              </Button>
                              {!["brouillon", "annulee"].includes(f.statut) && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  title="Exporter au format structuré UBL 2.1 (CreditNote pour un avoir)"
                                  onClick={() => telechargerExportFacture(f.id, f.numero, "ubl")}
                                >
                                  <Download className="h-4 w-4 mr-1" />
                                  UBL
                                </Button>
                              )}
                              {!["brouillon", "annulee"].includes(f.statut) && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  title="Exporter en Factur-X : PDF/A-3 avec le XML CII (profil EN 16931) incorporé"
                                  onClick={() => telechargerExportFacture(f.id, f.numero, "facturx")}
                                >
                                  <Download className="h-4 w-4 mr-1" />
                                  Factur-X
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Onglet Générer facture */}
          <TabsContent value="generer">
            <ZoneSaisie espace="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Nouvelle facture</CardTitle>
                <CardDescription>Créez une facture à imprimer ou envoyer</CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="grid gap-4 md:grid-cols-4">
                  <div>
                    <Label>N° Facture</Label>
                    <p className="text-sm text-muted-foreground mt-2">
                      Attribué à l&apos;enregistrement, en séquence continue.
                    </p>
                  </div>
                  <div>
                    <Label>Date</Label>
                    <Input
                      type="date"
                      required
                      value={factureData.date}
                      onChange={(e) => setFactureData({ ...factureData, date: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label htmlFor="facture-echeance">Échéance</Label>
                    <Input
                      id="facture-echeance"
                      type="date"
                      min={factureData.date || undefined}
                      value={factureData.echeance}
                      onChange={(e) => setFactureData({ ...factureData, echeance: e.target.value })}
                      aria-invalid={!!erreurEcheance}
                      aria-describedby={erreurEcheance ? "facture-echeance-erreur" : undefined}
                    />
                    {erreurEcheance && <p id="facture-echeance-erreur" role="alert" className="mt-1 text-sm text-destructive">{erreurEcheance}</p>}
                  </div>
                </div>

                {/* Ticket cmvfljaru (2026-10-19) — le formulaire n'offrait qu'un
                    nom en texte libre : aucune fiche client à choisir, et une
                    facture tapée au nom exact d'un client professionnel partait
                    sans son SIRET. La fiche se choisit ici (ou est proposée
                    dès que le nom saisi la désigne) ; son identité est figée
                    sur la facture à l'émission. */}
                <div className="grid gap-4 md:grid-cols-3">
                  <div>
                    <Label htmlFor="facture-fiche-client">Fiche client</Label>
                    <SelectNatif
                      id="facture-fiche-client"
                      value={ficheRattachee ? String(ficheRattachee.id) : ""}
                      onChange={(e) => choisirFiche(e.target.value)}
                    >
                      <option value="">Sans fiche (saisie libre)</option>
                      {optionsClients(clientsFiches).map(({ client: c, label }) => (
                        <option key={c.id} value={String(c.id)}>
                          {label}{c.siret ? ` · SIRET ${formatSiret(c.siret)}` : ""}
                        </option>
                      ))}
                    </SelectNatif>
                    <p className="text-xs text-muted-foreground mt-1">
                      {clientsFiches.length > 0
                        ? `${clientsFiches.length} fiche${clientsFiches.length > 1 ? "s" : ""} dans Clients.`
                        : "Aucune fiche : créez-la dans Clients."}
                    </p>
                  </div>
                  <div>
                    <Label htmlFor="facture-client-nom">Nom du client *</Label>
                    <Input
                      id="facture-client-nom"
                      list="facture-clients-fiches"
                      value={factureData.client}
                      onChange={(e) => setFactureData({ ...factureData, client: e.target.value, sansFiche: false })}
                      onBlur={quitterNom}
                      placeholder="Nom du client"
                      readOnly={!!ficheChoisie}
                      required
                    />
                    <datalist id="facture-clients-fiches">
                      {clientsFiches.map((c) => (
                        <option key={c.id} value={c.nom} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <Label htmlFor="facture-client-adresse">Adresse</Label>
                    <Input
                      id="facture-client-adresse"
                      value={factureData.adresse}
                      onChange={(e) => saisirPourClient({ adresse: e.target.value })}
                      placeholder={ficheChoisie ? "Fiche sans adresse : saisissez-la ou complétez la fiche" : "Adresse complète"}
                      readOnly={!!ficheChoisie && !!adresseDeFiche(ficheChoisie)}
                    />
                  </div>
                </div>
                {ficheRattachee ? (
                  <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900" data-testid="facture-fiche-rattachee">
                    <p className="font-medium">
                      {ficheChoisie
                        ? `Facture rattachée à la fiche « ${ficheRattachee.nom} ».`
                        : `Une fiche « ${ficheRattachee.nom} » porte ce nom : la facture y sera rattachée.`}
                    </p>
                    <p className="text-xs mt-0.5">
                      Identité reprise de la fiche et figée à l&apos;émission : {identiteFiche(ficheRattachee)}.
                    </p>
                    {ficheRattachee.exonererTVA && (
                      <p className="text-xs mt-1 font-medium" data-testid="facture-client-exonere">
                        Client exonéré de TVA : les montants sont saisis hors taxe, toutes les lignes passent à 0 %.
                      </p>
                    )}
                    {ficheRattachee.type === "professionnel" && !ficheRattachee.siret && !ficheRattachee.siren && (
                      <p className="text-xs mt-1 text-amber-800">
                        Fiche professionnelle sans SIRET ni SIREN : complétez-la avant l&apos;émission, sinon l&apos;export Factur-X sera refusé.
                      </p>
                    )}
                    {/* L'export lit l'identité figée à l'émission : ce qui manque alors ne se rattrape plus sur la fiche. */}
                    {!ficheRattachee.email?.trim() && !ficheRattachee.siret && !ficheRattachee.siren && (
                      <p className="text-xs mt-1 text-amber-800" data-testid="facture-fiche-sans-courriel">
                        Fiche sans courriel : complétez-la avant l&apos;émission si cette facture doit s&apos;exporter en UBL ou en Factur-X. Une fois émise, elle garde l&apos;identité figée ce jour-là.
                      </p>
                    )}
                    {(!ficheRattachee.adresse?.trim() || !ficheRattachee.codePostal?.trim() || !ficheRattachee.ville?.trim()) && (
                      <p className="text-xs mt-1 text-amber-800" data-testid="facture-fiche-adresse-incomplete">
                        Fiche sans adresse complète (rue, code postal, ville) : complétez-la avant l&apos;émission si cette facture doit s&apos;exporter en UBL ou en Factur-X.
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap gap-2">
                      {!ficheChoisie && (
                        <Button type="button" size="sm" variant="outline" onClick={() => choisirFiche(String(ficheRattachee.id))}>
                          Utiliser cette fiche
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={detacherFiche}
                      >
                        Facturer sans la fiche
                      </Button>
                      <Link href="/comptabilite/clients" className="self-center text-xs underline">
                        Modifier la fiche dans Clients
                      </Link>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Sans fiche, la facture porte le nom et l&apos;adresse saisis, sans SIRET, TVA intracommunautaire ni courriel du client :
                    elle ne pourra pas s&apos;exporter en UBL ni en Factur-X, et cela ne se corrige plus après l&apos;émission.
                    Pour un client professionnel, ou pour garder l&apos;export possible, choisissez sa fiche ou{" "}
                    <Link href="/comptabilite/clients" className="underline">créez-la dans Clients</Link>.
                  </p>
                )}

                <div>
                  <Label>Objet</Label>
                  <Input
                    value={factureData.objet}
                    onChange={(e) => setFactureData({ ...factureData, objet: e.target.value })}
                    placeholder="Ex: Vente légumes semaine 45"
                  />
                </div>

                {/* Mentions de la facturation électronique (décret 2022-1299) :
                    catégorie de l'opération, date et adresse de livraison. */}
                <div className="grid gap-4 md:grid-cols-3">
                  <div>
                    <Label htmlFor="categorie-operation">Catégorie de l&apos;opération</Label>
                    <select
                      id="categorie-operation"
                      className="w-full h-10 rounded-md border border-slate-300 px-3 bg-white"
                      value={factureData.categorieOperation}
                      onChange={(e) => setFactureData({ ...factureData, categorieOperation: e.target.value })}
                    >
                      {CATEGORIES_OPERATION.map((c) => (
                        <option key={c} value={c}>{LABELS_CATEGORIE_OPERATION[c]}</option>
                      ))}
                    </select>
                    <p className="text-xs text-muted-foreground mt-1">Mention obligatoire de la facture électronique.</p>
                  </div>
                  <div>
                    <Label>Livraison ou fin d&apos;exécution</Label>
                    <Input
                      type="date"
                      value={factureData.dateLivraison}
                      onChange={(e) => setFactureData({ ...factureData, dateLivraison: e.target.value })}
                    />
                    <p className="text-xs text-muted-foreground mt-1">Si différente de la date de facture.</p>
                  </div>
                  <div className="flex items-start gap-2 pt-7">
                    <input
                      id="livraison-differente"
                      type="checkbox"
                      className="mt-1 h-4 w-4"
                      checked={factureData.livraisonDifferente}
                      onChange={(e) => saisirPourClient({ livraisonDifferente: e.target.checked })}
                    />
                    <Label htmlFor="livraison-differente" className="font-normal">Adresse de livraison différente de celle du client</Label>
                  </div>
                </div>
                {factureData.livraisonDifferente && (
                  <div className="grid gap-4 md:grid-cols-4">
                    <div className="md:col-span-2">
                      <Label>Adresse de livraison</Label>
                      <Input
                        value={factureData.adresseLivraison}
                        onChange={(e) => saisirPourClient({ adresseLivraison: e.target.value })}
                        placeholder="Voie, lieu-dit"
                      />
                    </div>
                    <div>
                      <Label>Code postal</Label>
                      <Input
                        value={factureData.codePostalLivraison}
                        onChange={(e) => saisirPourClient({ codePostalLivraison: e.target.value })}
                        placeholder="64000"
                      />
                    </div>
                    <div>
                      <Label>Ville</Label>
                      <Input
                        value={factureData.villeLivraison}
                        onChange={(e) => saisirPourClient({ villeLivraison: e.target.value })}
                        placeholder="Pau"
                      />
                    </div>
                  </div>
                )}

                {/* Le prix du stock est TTC : le régime de la ferme, encore en lecture, dit s'il contient de la TVA. */}
                {exploitationOk !== null && <ChoisirStock dateEffet={factureData.dateLivraison || factureData.date} onChoisir={ajouterStockFacture} onStocks={setStocksFacture} />}
                {lignes.map((l, i) => blocageDeLigne(l, stocksFacture) && <p key={l.id} role="alert" className="text-sm text-red-700">Ligne {i + 1}, produit bloqué : cette facture ne peut pas être enregistrée avec lui. {blocageDeLigne(l, stocksFacture)}</p>)}
                <p className="text-sm text-muted-foreground">Les produits liés sont déduits du stock à l’émission de cette facture directe. Pour une livraison déjà enregistrée, facturez son bon depuis l’onglet Bons de livraison.</p>
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <Label>Lignes de facturation</Label>
                    <Button variant="outline" size="sm" onClick={addLigne}>
                      <Plus className="h-4 w-4 mr-1" />
                      Ajouter ligne
                    </Button>
                  </div>
                  <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="min-w-[200px]">Désignation</TableHead>
                        <TableHead>Qté</TableHead>
                        <TableHead>Unité</TableHead>
                        <TableHead>PU HT</TableHead>
                        <TableHead>TVA</TableHead>
                        <TableHead>Total HT</TableHead>
                        <TableHead>Total TTC</TableHead>
                        <TableHead></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {lignes.map((ligne, rang) => (
                        <TableRow key={ligne.id}>
                          <TableCell>
                            <Input
                              aria-label="Description"
                              value={ligne.description}
                              onChange={(e) => updateLigne(ligne.id, 'description', e.target.value)}
                              placeholder="Description"
                            />
                            {ligne.articleStockId && <div className="mt-1 text-xs text-green-800">Liée au stock <button type="button" className="underline" onClick={() => setLignes((ls) => ls.map((l) => l.id === ligne.id ? { ...l, articleStockType: null, articleStockId: null, articleNom: undefined } : l))}>Détacher</button></div>}
                          </TableCell>
                          <TableCell>
                            {/* D416 — comme le prix : « 2,5 » kg ne devient pas 25. */}
                            <ChampDecimalNombre
                              aria-label="Quantité"
                              value={ligne.quantite}
                              onNombre={(n) => updateLigne(ligne.id, 'quantite', n ?? 0)}
                              className="w-20"
                            />
                          </TableCell>
                          <TableCell>
                            <select
                              aria-label="Unité"
                              className="h-9 rounded-md border border-slate-300 px-2 bg-white"
                              value={ligne.unite}
                              disabled={!!ligne.articleStockId}
                              onChange={(e) => updateLigne(ligne.id, 'unite', e.target.value)}
                            >
                              {ligne.articleStockId && <option value={ligne.unite}>{ligne.unite}</option>}
                              <option value="unité">unité</option>
                              <option value="kg">kg</option>
                              <option value="pièce">pièce</option>
                              <option value="L">L</option>
                              <option value="heure">heure</option>
                              <option value="forfait">forfait</option>
                              <option value="m³">m³</option>
                            </select>
                          </TableCell>
                          <TableCell>
                            {/* D416 — « 4,80 » accepté quelle que soit la langue du navigateur. */}
                            <ChampDecimalNombre
                              aria-label="Prix unitaire HT"
                              value={ligne.prixAffiche ?? ligne.prixUnitaire}
                              onNombre={(n) => updateLigne(ligne.id, 'prixUnitaire', n ?? 0)}
                              className="w-24"
                              aria-describedby={mentionTTC(ligne) ? `facture-prix-ttc-${ligne.id}` : undefined}
                            />
                            {mentionTTC(ligne) && <p id={`facture-prix-ttc-${ligne.id}`} className="mt-1 whitespace-nowrap text-xs text-muted-foreground">{mentionTTC(ligne)}</p>}
                          </TableCell>
                          <TableCell>
                            <select
                              aria-label="Taux de TVA"
                              className="h-9 rounded-md border border-slate-300 px-2 bg-white"
                              value={ligne.tauxTVA}
                              onChange={(e) => updateLigne(ligne.id, 'tauxTVA', parseFloat(e.target.value))}
                            >
                              {[0, 2.1, 5.5, 10, 20].map((t) => <option key={t} value={String(t)}>{formatNombre(t, 1)} %</option>)}
                            </select>
                          </TableCell>
                          <TableCell className="text-sm">{formatMontant(ligne.montantHT)}</TableCell>
                          <TableCell className="font-bold text-sm">{formatMontant(ligne.montantTTC)}</TableCell>
                          <TableCell>
                            <Button variant="ghost" size="sm" aria-label={`Retirer la ligne ${rang + 1}`} onClick={() => removeLigne(ligne.id)} disabled={lignes.length === 1 && !ligne.articleStockId}>
                              ×
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  </div>

                  <div className="grid md:grid-cols-2 gap-6 mt-4">
                    <div className="text-sm space-y-1">
                      <p className="font-semibold text-slate-700 mb-2">Récapitulatif TVA</p>
                      {Object.entries(totauxParTaux).sort((a,b) => Number(a[0]) - Number(b[0])).map(([taux, t]) => (
                        <div key={taux} className="flex justify-between text-slate-600 max-w-xs">
                          <span>Base {formatNombre(Number(taux), 3)} %</span>
                          <span>{formatMontant(t.ht)} → TVA {formatMontant(t.tva)}</span>
                        </div>
                      ))}
                    </div>
                    <div className="text-right space-y-1">
                      <p className="text-sm text-slate-600">Total HT : <span className="font-semibold">{formatMontant(totalHT)}</span></p>
                      <p className="text-sm text-slate-600">Total TVA : <span className="font-semibold">{formatMontant(totalTVA)}</span></p>
                      <p className="text-2xl font-bold text-teal-700">Net à payer TTC : {formatMontant(totalFacture)}</p>
                    </div>
                  </div>
                </div>

                <div>
                  <Label htmlFor="facture-notes">Notes / Conditions</Label>
                  <Textarea
                    id="facture-notes"
                    value={factureData.notes}
                    onChange={(e) => setFactureData({ ...factureData, notes: e.target.value })}
                    placeholder="Conditions de paiement, mentions complémentaires..."
                    rows={3}
                    maxLength={5000}
                  />
                  <p className="text-xs text-muted-foreground mt-1">
                    Imprimées sur la facture remise au client ; elles ne se modifient plus après l&apos;émission.
                  </p>
                </div>

                {exploitationOk === false && (
                  <div className="bg-amber-50 border border-amber-200 text-amber-800 p-3 rounded text-sm">
                    ⚠ Identité légale non configurée. Les mentions obligatoires
                    (SIRET, raison sociale, TVA) seront absentes du PDF. {" "}
                    <Link href="/parametres/exploitation" className="underline font-medium">
                      Configurer maintenant →
                    </Link>
                  </div>
                )}

                <ListesNonLues listes={lectures} intro="Lecture impossible" suite="La facture attend ces informations : la TVA et le rattachement au client en dépendent." />
                <div className="flex gap-2">
                  <Button onClick={enregistrerFacture} disabled={totalFacture === 0 || savingFacture || lectures.nonLues.length > 0}>
                    <FileText className="h-4 w-4 mr-2" />
                    {savingFacture ? 'Enregistrement…' : 'Enregistrer et générer le PDF'}
                  </Button>
                </div>
              </CardContent>
            </Card>
            </ZoneSaisie>
          </TabsContent>

          {/* Onglet Avoir */}
          <TabsContent value="avoir">
            <ZoneSaisie espace="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Nouvel avoir</CardTitle>
                <CardDescription>Créez un avoir (note de crédit) pour un remboursement</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* DEV1 #7 — Sélecteur facture d'origine + recopie client */}
                <div>
                  <Label>Facture d&apos;origine *</Label>
                  <Select
                    value={avoirData.factureOrigineId}
                    onValueChange={(v) => {
                      // Le taux de l'avoir est celui de la facture choisie (son
                      // premier taux si elle en porte plusieurs), plus 5,5 % d'office.
                      const origine = facturesEmises.find((f: { id: number }) => String(f.id) === v) as { numero: string; date: string; lignes?: Array<{ tauxTVA: number }> } | undefined
                      const taux = origine?.lignes?.[0]?.tauxTVA
                      // Émise le soir en Martinique, une facture porte déjà le lendemain (jour
                      // de Paris) : son avoir part de cette date, et non d'un jour refusé.
                      const tropTot = !!origine && !!avoirData.date && !!refusDateAvoir(origine, avoirData.date)
                      setAvoirData({
                        ...avoirData, factureOrigineId: v, ventilation: {},
                        ...(taux !== undefined ? { tauxTVA: String(taux) } : {}),
                        ...(tropTot ? { date: dateIsoFacture(origine.date) } : {}),
                      })
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Sélectionner une facture émise…" />
                    </SelectTrigger>
                    <SelectContent>
                      {facturesEmises
                        .filter((f: { type?: string }) => f.type !== "avoir")
                        .map((f) => (
                          <SelectItem key={f.id} value={String(f.id)}>
                            {f.numero} · {f.clientNom || "—"} · {formatPiece(f.totalTTC ?? 0, f.emetteurSnapshot, f.date)}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  {avoirData.factureOrigineId && (() => {
                    const origine = facturesEmises.find(
                      (f: { id: number | string }) => String(f.id) === avoirData.factureOrigineId
                    )
                    if (!origine) return null
                    return (
                      <p className="text-[11px] text-muted-foreground mt-1">
                        Client recopié : <span className="font-medium">{String(origine.clientNom ?? "—")}</span> ·
                        Montant origine TTC : <span className="font-medium">{formatPiece(Number(origine.totalTTC ?? 0), origine.emetteurSnapshot, origine.date)}</span>
                      </p>
                    )
                  })()}
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                  <div>
                    <Label htmlFor="avoir-date">Date</Label>
                    <Input
                      id="avoir-date"
                      type="date"
                      required
                      min={origineAvoir ? dateIsoFacture(origineAvoir.date) : undefined}
                      value={avoirData.date}
                      onChange={(e) => setAvoirData({ ...avoirData, date: e.target.value })}
                      aria-invalid={!!erreurDateAvoir}
                      aria-describedby={erreurDateAvoir ? "avoir-date-erreur" : undefined}
                    />
                    {erreurDateAvoir && <p id="avoir-date-erreur" role="alert" className="mt-1 text-sm text-destructive">{erreurDateAvoir}</p>}
                  </div>
                  {!avoirMultiTaux && (
                    <>
                      <div>
                        <Label>Montant TTC ({deviseAvoir ?? "…"}) *</Label>
                        {/* D416 — la saisie est gardée telle quelle, « 1 500,50 » compris ;
                            en francs Pacifique, sans décimales. */}
                        <ChampDecimal
                          value={avoirData.montant}
                          onValeur={(v) => setAvoirData({ ...avoirData, montant: avoirEnFrancs ? v.replace(/[.,].*$/, '') : v })}
                          aria-invalid={Number.isNaN(lireNombreSaisi(avoirData.montant)) || undefined}
                          placeholder={avoirEnFrancs ? "0" : "0,00"}
                          required
                        />
                        {deviseAvoir && resteAvoir > 0 && (
                          <Button
                            type="button"
                            variant="link"
                            size="sm"
                            className="h-auto min-h-8 p-0"
                            onClick={() => setAvoirData({ ...avoirData, montant: String(resteAvoir).replace(".", ","), tauxTVA: String(tauxOrigineAvoir[0].taux) })}
                          >
                            Tout créditer : {formatReste(resteAvoir)}
                          </Button>
                        )}
                      </div>
                      <div>
                        <Label>Taux TVA (%)</Label>
                        <Select
                          value={avoirData.tauxTVA}
                          onValueChange={(v) => setAvoirData({ ...avoirData, tauxTVA: v })}
                        >
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {["0", "2.1", "5.5", "10", "20"].map((t) => (
                              <SelectItem key={t} value={t}>{t.replace(".", ",")} %</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </>
                  )}
                </div>

                {avoirMultiTaux && (
                  <fieldset className="space-y-3 rounded-md border p-3">
                    <legend className="px-1 text-sm font-medium">Montant TTC par taux de TVA *</legend>
                    <p className="text-xs text-muted-foreground">
                      La facture d&apos;origine porte plusieurs taux : l&apos;avoir reprend la même ventilation.
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {tauxOrigineAvoir.map((t) => (
                        <div key={t.taux}>
                          <Label htmlFor={`avoir-taux-${t.taux}`}>
                            TVA {formatNombre(t.taux, 3)} % <span className="font-normal text-muted-foreground">({t.credite ? "reste" : "origine"} {resteACrediter(t).toFixed(2).replace(".", ",")}{deviseAvoir ? ` ${deviseAvoir}` : ""} TTC)</span>
                          </Label>
                          <ChampDecimal
                            id={`avoir-taux-${t.taux}`}
                            aria-invalid={!!motifRefusNombre(avoirData.ventilation[String(t.taux)] ?? "", { min: 0, max: resteACrediter(t) }) || undefined}
                            value={avoirData.ventilation[String(t.taux)] ?? ""}
                            onValeur={(v) =>
                              setAvoirData({ ...avoirData, ventilation: { ...avoirData.ventilation, [String(t.taux)]: v } })
                            }
                            placeholder="0,00"
                          />
                        </div>
                      ))}
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setAvoirData({
                          ...avoirData,
                          ventilation: Object.fromEntries(tauxOrigineAvoir.map((t) => [String(t.taux), resteACrediter(t).toFixed(2)])),
                        })
                      }
                    >
                      {tauxOrigineAvoir.some((t) => t.credite) ? "Reprendre tout ce qui reste" : "Reprendre la facture entière"}
                    </Button>
                  </fieldset>
                )}

                {lignesAvoir.length > 0 && (
                  <div aria-label="Aperçu de l'avoir" className="rounded-lg border p-3 text-sm space-y-1">
                    <p>Total HT : <span className="font-medium">{formatPiece(totalAvoir("montantHT"), origineAvoir?.emetteurSnapshot, origineAvoir?.date)}</span></p>
                    <p>TVA : <span className="font-medium">{formatPiece(totalAvoir("montantTVA"), origineAvoir?.emetteurSnapshot, origineAvoir?.date)}</span></p>
                    <p>Total TTC de l&apos;avoir : <span className="font-semibold">{formatPiece(totalAvoir("montantTTC"), origineAvoir?.emetteurSnapshot, origineAvoir?.date)}</span></p>
                  </div>
                )}

                <div>
                  <Label>Motif de l&apos;avoir *</Label>
                  <Textarea
                    value={avoirData.motif}
                    onChange={(e) => setAvoirData({ ...avoirData, motif: e.target.value })}
                    placeholder="Ex: Marchandise retournée, erreur de facturation…"
                    required
                  />
                </div>

                <p className="text-xs text-muted-foreground">
                  Le numéro AV-{new Date().getFullYear()}-XXXX est généré automatiquement par le serveur
                  (séquence comptable continue). La facture d&apos;origine ne pourra plus être supprimée
                  tant que cet avoir existe (Art. 289 CGI).
                </p>

                <Button
                  onClick={createAvoir}
                  disabled={savingAvoir || avoirIllisible || !!erreurDeviseAvoir || !!erreurDateAvoir || !avoirData.factureOrigineId || !avoirData.motif || lignesAvoir.length === 0}
                  className="bg-red-600 hover:bg-red-700"
                >
                  <Printer className="h-4 w-4 mr-2" />
                  {savingAvoir ? "Création…" : "Créer l'avoir"}
                </Button>
                {erreurDeviseAvoir && <p role="alert" className="text-sm text-destructive">{erreurDeviseAvoir}</p>}
                {avoirIllisible && <p role="alert" className="text-sm text-destructive">Un montant ne se lit pas. Exemple : 1500,50.</p>}
              </CardContent>
            </Card>
            </ZoneSaisie>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}
