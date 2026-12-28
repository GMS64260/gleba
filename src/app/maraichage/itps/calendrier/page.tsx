"use client"

/**
 * Page Calendrier Gantt des ITPs
 * Vue annuelle avec barres colorées par phase.
 *
 * Adaptation climatique : les dates de semis/plantation/récolte sont recalées
 * selon la zone climatique de l'exploitation (lib/calendrier-climat) + un réglage
 * fin précoce/tardif. Le filtre planches s'appuie sur les planches réelles de
 * l'utilisateur. Un encart biodynamique relie les semis aux jours lunaires.
 */

import * as React from "react"
import Link from "next/link"
import { useSession } from "next-auth/react"
import { ArrowLeft, Filter, Download, Snowflake, MapPin, Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { GanttRow } from "@/components/itps/GanttRow"
import { ItpEditDialog } from "@/components/itps/ItpEditDialog"
import { SemisLunaireEncart } from "@/components/itps/SemisLunaireEncart"
import { decalageItpPourLecteur, itpApplicableAZone } from "@/lib/calendrier-climat"
import { libelleCase } from "@/lib/agroclimat/libelles"
import type { ZoneClimat } from "@/lib/terroir"
import { correspondRechercheItp, texteRechercheItp } from "@/components/itps/recherche-itp"
import type { ItpVue } from "@/components/itps/types"
import { alertDialog } from "@/lib/global-dialog"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Label } from "@/components/ui/label"

interface ZoneOption {
  value: string
  label: string
  decalage: number
  horsReference: boolean
}

interface ClimatPayload {
  zone: string | null
  label: string | null
  source: "manuelle" | "auto" | "inconnue"
  zoneDerivee: string | null
  labelDerivee: string | null
  decalage: number
  horsReference: boolean
  dernieresGelees: number | null
  premieresGelees: number | null
  /** Gel mesuré sur la parcelle de référence (cases du calendrier à 366 cases), s'il existe. */
  geleesMesurees?: {
    parcelle: string
    annees: number
    derniereMediane: number | null
    dernierePrudence: number | null
    premiereMediane: number | null
    premierePrudence: number | null
  } | null
  options: ZoneOption[]
}

const MOIS_COURTS = ["Jan", "Fév", "Mar", "Avr", "Mai", "Jun", "Jul", "Aoû", "Sep", "Oct", "Nov", "Déc"]

// Types de planche considérés « sous abri » (génériques) — utilisés pour faire
// correspondre les planches réelles de l'utilisateur aux ITP « Sous abri ».
const TYPES_ABRI = ["Serre", "Tunnel", "Châssis", "Chassis", "Sous abri"]

function libelleSemaine(semaine: number | null): string {
  if (!semaine) return "—"
  // Approx : 1er janvier + (semaine-1) × 7 jours, pour afficher le mois.
  const d = new Date(2025, 0, 1 + (semaine - 1) * 7)
  return `S${semaine} · ${d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}`
}

export default function ITCalendrierPage() {
  const peutEcrire = usePeutEcrire()
  const { data: session } = useSession()
  const currentUserId = (session?.user as { id?: string } | undefined)?.id ?? null
  const [itps, setItps] = React.useState<ItpVue[]>([])
  const [isLoading, setIsLoading] = React.useState(true)
  // Échec du chargement : distinct d'un calendrier vide (« Aucun ITP trouvé »).
  const [erreurChargement, setErreurChargement] = React.useState(false)
  // Incrémenté pour recharger les ITP : nouvel essai, ou zone climatique
  // changée (la liste est filtrée par le serveur sur la zone, `applicable=1`).
  const [rechargement, setRechargement] = React.useState(0)
  const [filtreTypePlanche, setFiltreTypePlanche] = React.useState("all")
  const [recherche, setRecherche] = React.useState("")
  const [editingItp, setEditingItp] = React.useState<ItpVue | null>(null)
  const [editDialogOpen, setEditDialogOpen] = React.useState(false)
  const [pageIndex, setPageIndex] = React.useState(0)

  // Adaptation climatique
  const [climat, setClimat] = React.useState<ClimatPayload | null>(null)
  const [reglageFin, setReglageFin] = React.useState(0) // -4..+4 semaines
  const [savingZone, setSavingZone] = React.useState(false)

  // Planches réelles de l'utilisateur (types disponibles)
  const [typesPlanchesUser, setTypesPlanchesUser] = React.useState<string[]>([])
  const [nbPlanches, setNbPlanches] = React.useState(0)

  // Charger les ITPs
  React.useEffect(() => {
    let annule = false
    async function fetchITPs() {
      setIsLoading(true)
      try {
        const response = await fetch(
          "/api/itps?pageSize=1000&applicable=1&sortBy=confiance&champs=calendrier"
        )
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const data = await response.json()
        if (annule) return
        setItps(data.data || data.itps || [])
        setErreurChargement(false)
      } catch (error) {
        if (annule) return
        console.error("Erreur chargement ITPs:", error)
        setErreurChargement(true)
      } finally {
        if (!annule) setIsLoading(false)
      }
    }
    fetchITPs()
    return () => {
      annule = true
    }
  }, [rechargement])

  // Charger la zone climatique + les planches de l'utilisateur
  React.useEffect(() => {
    fetch("/api/calendrier-climat")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setClimat(d))
      .catch(() => {})

    fetch("/api/planches?pageSize=500")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const liste = d?.data || d?.planches || []
        setNbPlanches(liste.length)
        const types = Array.from(
          new Set(liste.map((p: { type?: string | null }) => p.type).filter(Boolean))
        ) as string[]
        setTypesPlanchesUser(types)
      })
      .catch(() => {})
  }, [])

  const userADeLAbri = typesPlanchesUser.some((t) => TYPES_ABRI.includes(t))
  const userADuPleinChamp = typesPlanchesUser.includes("Plein champ")

  // Décalage total appliqué à l'affichage. En zone d'outre-mer (hors référence
  // métropolitaine), les ITP sont déjà calés sur les saisons locales : aucun
  // décalage de zone, seul le réglage fin reste actif.
  const horsReference = climat?.horsReference ?? false

  const changerZone = async (value: string) => {
    setSavingZone(true)
    const zone = value === "auto" ? null : value
    try {
      const r = await fetch("/api/calendrier-climat", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ zone }),
      })
      if (r.ok) {
        setClimat(await r.json())
        // Les ITP chargés sont ceux de l'ANCIENNE zone : passer de la métropole
        // à l'outre-mer (ou l'inverse) laissait un calendrier vide jusqu'au
        // rechargement de la page.
        setRechargement((n) => n + 1)
      } else {
        const p = await r.json().catch(() => null)
        await alertDialog(p?.error || "Impossible de changer la zone climatique", { title: "Erreur" })
      }
    } catch {
      await alertDialog("Erreur réseau lors du changement de zone climatique", { title: "Erreur" })
    } finally {
      setSavingZone(false)
    }
  }

  // Texte de recherche normalisé, calculé une fois par chargement et non à
  // chaque frappe (quatre normalisations par ITP et par caractère saisi).
  const textesRecherche = React.useMemo(
    () => new Map(itps.map((itp) => [itp.id, texteRechercheItp(itp)])),
    [itps]
  )

  // Filtrer les ITPs
  const itpsFiltres = React.useMemo(() => {
    return itps.filter((itp) => {
      // Filtre par zone climatique : en outre-mer on ne montre que les ITP
      // calés sur la zone, en métropole que le référentiel métropolitain.
      if (!itpApplicableAZone(itp.zoneClimat, (climat?.zone ?? null) as ZoneClimat | null)) {
        return false
      }

      // Filtre planches
      if (filtreTypePlanche === "mes-planches") {
        // Un itinéraire générique (sans type) est toujours compatible. Le texte
        // recherché s'applique ensuite : chaque cas sortait ici, sans le lire (D161).
        const t = itp.typePlanche
        const compatible = !t || (TYPES_ABRI.includes(t) ? userADeLAbri : t === "Plein champ" ? userADuPleinChamp : false)
        if (!compatible) return false
      } else if (filtreTypePlanche !== "all" && itp.typePlanche !== filtreTypePlanche) {
        return false
      }

      // Filtre recherche. Insensible aux accents et à la ponctuation, comme la
      // recherche serveur de la liste ITP (QA cmswxyuoi) : chercher
      // « TEST-Marc » doit trouver « TEST Marc », et « mache » trouver « mâche ».
      return correspondRechercheItp(textesRecherche.get(itp.id) ?? "", recherche)
    })
  }, [itps, textesRecherche, filtreTypePlanche, recherche, userADeLAbri, userADuPleinChamp, climat?.zone])

  React.useEffect(() => {
    setPageIndex(0)
  }, [filtreTypePlanche, recherche, climat?.zone])

  const ganttPageSize = 100
  const ganttPageCount = Math.max(1, Math.ceil(itpsFiltres.length / ganttPageSize))
  const safePageIndex = Math.min(pageIndex, ganttPageCount - 1)
  const itpsAffiches = itpsFiltres.slice(
    safePageIndex * ganttPageSize,
    (safePageIndex + 1) * ganttPageSize
  )

  // Stable : les lignes du Gantt sont mémoïsées.
  const handleEdit = React.useCallback((itp: ItpVue) => {
    setEditingItp(itp)
    setEditDialogOpen(true)
  }, [])

  const handleSaved = (updated: ItpVue) => {
    setItps((prev) => prev.map((itp) => (itp.id === updated.id ? updated : itp)))
  }

  const zoneInconnue = !climat || climat.source === "inconnue"

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      <AppHeader current="maraichage" showLune />
      <PageToolbar>
        <div className="flex items-center gap-4">
          <Link href="/maraichage/itps">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              ITPs
            </Button>
          </Link>
          <div>
            <h1 className="text-xl font-bold">Calendrier des ITPs</h1>
            <p className="text-sm text-muted-foreground">
              Timeline annuelle adaptée à votre climat — cliquez sur une ligne pour modifier
            </p>
          </div>
        </div>
      </PageToolbar>

      {/* Content */}
      <main className="container mx-auto px-4 py-6">
        {/* Adaptation climatique */}
        <Card className="mb-4 border-emerald-200 bg-emerald-50/40">
          <CardContent className="pt-4">
            <div className="flex flex-col lg:flex-row lg:items-end gap-4">
              {/* Zone climatique */}
              <div className="flex-1">
                <label htmlFor="calendrier-zone-climatique" className="text-xs font-medium text-slate-700 flex items-center gap-1.5 mb-1">
                  <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                  Zone climatique
                  {savingZone && <Loader2 className="h-3 w-3 animate-spin" />}
                </label>
                <Select
                  value={climat?.source === "manuelle" ? climat.zone ?? "auto" : "auto"}
                  disabled={!peutEcrire}
                  onValueChange={changerZone}
                >
                  <SelectTrigger id="calendrier-zone-climatique" className="w-full md:w-72 bg-white">
                    <SelectValue placeholder="Zone climatique" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">
                      Détection auto
                      {climat?.labelDerivee ? ` (${climat.labelDerivee})` : " (non déterminée)"}
                    </SelectItem>
                    {climat?.options.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                        {o.decalage !== 0
                          ? ` — semis ${o.decalage > 0 ? "+" : "−"}${Math.abs(o.decalage)} sem.`
                          : " — référence"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground mt-1">
                  {zoneInconnue ? (
                    <>
                      Zone non détectée (renseignez le code postal de votre exploitation
                      ou choisissez une zone). Calendrier affiché sans décalage.
                    </>
                  ) : horsReference ? (
                    <>
                      {climat!.source === "auto" ? "Détectée automatiquement" : "Choix manuel"} :{" "}
                      <strong>{climat!.label}</strong> — calendrier calé sur les saisons locales
                      (itinéraires dédiés à votre zone, sans décalage métropolitain).
                    </>
                  ) : (
                    <>
                      {climat!.source === "auto" ? "Détectée automatiquement" : "Choix manuel"} :{" "}
                      <strong>{climat!.label}</strong> — chaque itinéraire est transposé depuis son
                      propre climat de calage vers le vôtre, ligne par ligne.
                    </>
                  )}
                </p>
              </div>

              {/* Réglage fin précoce/tardif */}
              <div className="lg:w-72">
                <Label className="text-xs font-medium text-slate-700 mb-1 block">
                  Réglage fin :{" "}
                  <span className="font-semibold">
                    {reglageFin === 0
                      ? "aucun"
                      : `${reglageFin > 0 ? "+" : "−"}${Math.abs(reglageFin)} sem.`}
                  </span>
                </Label>
                <input
                  type="range"
                  min={-4}
                  max={4}
                  step={1}
                  value={reglageFin}
                  onChange={(e) => setReglageFin(parseInt(e.target.value))}
                  className="w-full accent-emerald-600"
                />
                <div className="flex justify-between text-[10px] text-muted-foreground">
                  <span>← précoce</span>
                  <span>tardif →</span>
                </div>
              </div>
            </div>

            {/* Badge décalage total + gelées */}
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              {reglageFin !== 0 && (
                <Badge className="bg-emerald-600 hover:bg-emerald-600">
                  Réglage fin appliqué en plus du calage de zone : {reglageFin > 0 ? "+" : "−"}
                  {Math.abs(reglageFin)} semaine{Math.abs(reglageFin) > 1 ? "s" : ""}
                </Badge>
              )}
              {climat?.geleesMesurees && (climat.geleesMesurees.derniereMediane !== null || climat.geleesMesurees.premiereMediane !== null) && (
                <span className="inline-flex flex-wrap items-center gap-x-1.5 text-slate-600 bg-white rounded-2xl px-2.5 py-1 ring-1 ring-slate-200">
                  <Snowflake className="h-3.5 w-3.5 text-sky-500" />
                  Gel sur {climat.geleesMesurees.parcelle}, {climat.geleesMesurees.annees} ans :
                  {climat.geleesMesurees.derniereMediane !== null && (
                    <span>
                      dernière gelée vers le <strong>{libelleCase(climat.geleesMesurees.derniereMediane)}</strong>
                      {climat.geleesMesurees.dernierePrudence !== null && (
                        <> (une année sur dix après le {libelleCase(climat.geleesMesurees.dernierePrudence)})</>
                      )}
                    </span>
                  )}
                  {climat.geleesMesurees.premiereMediane !== null && (
                    <span>
                      · première vers le <strong>{libelleCase(climat.geleesMesurees.premiereMediane)}</strong>
                    </span>
                  )}
                </span>
              )}
              {!climat?.geleesMesurees && !zoneInconnue && climat && (climat.dernieresGelees || climat.premieresGelees) && (
                <span className="inline-flex items-center gap-1.5 text-slate-600 bg-white rounded-full px-2.5 py-1 ring-1 ring-slate-200">
                  <Snowflake className="h-3.5 w-3.5 text-sky-500" />
                  Gelées moyennes : dernières{" "}
                  <strong>{libelleSemaine(climat.dernieresGelees)}</strong> · premières{" "}
                  <strong>{libelleSemaine(climat.premieresGelees)}</strong>
                </span>
              )}
              {!climat?.geleesMesurees && !zoneInconnue && climat && !climat.dernieresGelees && (
                <span className="inline-flex items-center gap-1.5 text-slate-600 bg-white rounded-full px-2.5 py-1 ring-1 ring-slate-200">
                  <Snowflake className="h-3.5 w-3.5 text-slate-300" />
                  Pas de risque de gelée (climat doux)
                </span>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Encart biodynamique */}
        {!isLoading && !erreurChargement && itps.length > 0 && (
          <div className="mb-4">
            <SemisLunaireEncart
              itps={itps}
              zone={(climat?.zone ?? null) as ZoneClimat | null}
              lecteurId={currentUserId}
              reglageFin={reglageFin}
            />
          </div>
        )}

        {/* Filtres */}
        <Card className="mb-4">
          <CardContent className="pt-4">
            <div className="flex flex-col md:flex-row gap-3">
              <div className="flex-1">
                <Input
                  placeholder="Rechercher ITP ou espèce..."
                  value={recherche}
                  onChange={(e) => setRecherche(e.target.value)}
                  className="w-full"
                />
              </div>
              <Select value={filtreTypePlanche} onValueChange={setFiltreTypePlanche}>
                <SelectTrigger className="w-full md:w-56">
                  <Filter className="h-4 w-4 mr-2" />
                  <SelectValue placeholder="Type planche" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tous types</SelectItem>
                  {nbPlanches > 0 && (
                    <SelectItem value="mes-planches">
                      Compatibles avec mes planches ({nbPlanches})
                    </SelectItem>
                  )}
                  <SelectItem value="Plein champ">Plein champ</SelectItem>
                  <SelectItem value="Sous abri">Sous abri</SelectItem>
                  <SelectItem value="Serre">Serre</SelectItem>
                  <SelectItem value="Tunnel">Tunnel</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {nbPlanches > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">
                Vos planches : {typesPlanchesUser.length > 0 ? typesPlanchesUser.join(", ") : "type non précisé"}.
                {" "}Le filtre « Compatibles avec mes planches » masque les itinéraires qui demandent un abri ou
                un plein champ dont vous ne disposez pas.
              </p>
            )}

            <div className="mt-3 flex items-center gap-4 text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                <div className="w-4 h-3 bg-orange-400 rounded"></div>
                <span>Semis</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-4 h-3 bg-green-500 rounded"></div>
                <span>Croissance</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-4 h-3 bg-purple-500 rounded"></div>
                <span>Récolte</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Tableau Gantt */}
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CardTitle>
                {erreurChargement ? "Itinéraires" : `${itpsFiltres.length} itinéraires`}
              </CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                {itpsFiltres.length > ganttPageSize && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={safePageIndex === 0}
                      onClick={() => setPageIndex((page) => Math.max(0, page - 1))}
                    >
                      Précédent
                    </Button>
                    <span className="text-xs text-muted-foreground">
                      Page {safePageIndex + 1}/{ganttPageCount}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={safePageIndex >= ganttPageCount - 1}
                      onClick={() =>
                        setPageIndex((page) => Math.min(ganttPageCount - 1, page + 1))
                      }
                    >
                      Suivant
                    </Button>
                  </>
                )}
                <Button variant="outline" size="sm" disabled>
                  <Download className="h-4 w-4 mr-2" />
                  Export PDF
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-96 w-full" />
            ) : erreurChargement ? (
              <div className="text-center py-12 text-muted-foreground space-y-3" role="alert">
                <p>Les itinéraires n&apos;ont pas pu être chargés.</p>
                <Button variant="outline" size="sm" onClick={() => setRechargement((n) => n + 1)}>
                  Réessayer
                </Button>
              </div>
            ) : itpsFiltres.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground">
                {horsReference ? (
                  <div className="max-w-md mx-auto space-y-2">
                    <p className="font-medium text-slate-700">
                      Pas encore de calendrier de référence pour votre zone ({climat?.label}).
                    </p>
                    <p className="text-sm">
                      Les itinéraires métropolitains ne sont pas transposables ici (saisons
                      différentes, hémisphère parfois inversé). Créez vos propres itinéraires
                      calés sur vos saisons locales — ils enrichiront le référentiel de la communauté.
                    </p>
                  </div>
                ) : (
                  <p>Aucun ITP trouvé avec ces filtres</p>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b">
                      <th className="text-left p-2 bg-muted font-medium sticky left-0 z-10 min-w-[200px]">
                        ITP / Espèce
                      </th>
                      <th className="text-left p-2 bg-muted font-medium min-w-[100px]">Type</th>
                      {MOIS_COURTS.map((m) => (
                        <th key={m} className="text-center p-1 bg-muted font-medium text-xs w-[60px]">
                          {m}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {itpsAffiches.map((itp) => (
                      <GanttRow
                        key={itp.id}
                        itp={itp}
                        onEdit={handleEdit}
                        decalage={
                          decalageItpPourLecteur(
                            itp,
                            (climat?.zone ?? null) as ZoneClimat | null,
                            currentUserId
                          ) + reglageFin
                        }
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Aide */}
        <Card className="mt-4 bg-blue-50 border-blue-200">
          <CardContent className="py-3">
            <p className="text-sm text-blue-800">
              <strong>Comment lire ce calendrier :</strong> les barres montrent les périodes de semis
              (orange), croissance (vert) et récolte (violet). Les dates sont recalées selon votre zone
              climatique, à partir du climat propre à chaque source
              {reglageFin !== 0 ? " (réglage fin appliqué)" : ""} ; l&apos;itinéraire de référence
              reste inchangé. Cliquez sur une ligne pour le modifier.
            </p>
          </CardContent>
        </Card>
      </main>

      {/* Dialog d'édition */}
      <ItpEditDialog
        itp={editingItp}
        decalage={
          editingItp
            ? decalageItpPourLecteur(
                editingItp,
                (climat?.zone ?? null) as ZoneClimat | null,
                currentUserId
              ) + reglageFin
            : 0
        }
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
        onSaved={handleSaved}
      />
    </div>
  )
}
