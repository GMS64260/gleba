"use client"

import { saisieInvalide } from "@/lib/saisie/saisies-invalides"
import { compterDescendance } from "@/lib/elevage/descendance"
import { useDevise } from "@/hooks/use-devise"

/**
 * Page detail animal - Fiche complete avec timeline chronologique
 */

import * as React from "react"
import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import { AppHeader } from "@/components/shell/AppHeader"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { useToast } from "@/hooks/use-toast"
import {
  ArrowLeft,
  Stethoscope,
  Egg,
  Scissors,
  Baby,
  Calendar,
  Weight,
  MapPin,
  Heart,
} from "lucide-react"
import { GenealogyTree } from "@/components/elevage/GenealogyTree"
import { StatutsSanitairesAnimal } from "@/components/elevage/StatutsSanitairesAnimal"
import { capacites } from "@/lib/elevage/filiere-ui"
import { coerceFiliere } from "@/lib/elevage/filiere"
import { libelleTypeSoin } from "@/lib/elevage/types-soin"
import { formatNombre, formatMontantDevise, todayLocalISO } from "@/lib/format-utils"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { ListeRepliable } from "@/components/ui/liste-repliable"
import { useDerniereDemande } from "@/hooks/use-derniere-demande"
import { lireNombreSaisi } from "@/lib/saisie/nombre"
import { jourCivilStocke, jourAffiche } from "@/lib/jour-civil"

const STATUT_COLORS: Record<string, string> = {
  actif: "bg-green-100 text-green-800",
  vendu: "bg-blue-100 text-blue-800",
  abattu: "bg-red-100 text-red-800",
  mort: "bg-slate-100 text-slate-800",
  reforme: "bg-orange-100 text-orange-800",
}

interface AnimalDetail {
  id: number
  identifiant: string | null
  nom: string | null
  race: string | null
  sexe: string | null
  dateNaissance: string | null
  dateArrivee: string | null
  statut: string
  dateSortie: string | null
  causeSortie: string | null
  provenance: string | null
  statutSanitaire: string[]
  prixAchat: number | null
  poidsActuel: number | null
  couleur: string | null
  notes: string | null
  pereIdentifiant: string | null
  // PROMPT 28 / ticket QA cmrz0i5oj — mère externe (hors cheptel), symétrique de
  // pereIdentifiant. Sans ce champ la fiche affichait « Mère inconnue » alors que
  // la mère externe était bien enregistrée.
  mereIdentifiant: string | null
  especeAnimale: {
    id: string
    nom: string
    type: string
    filiere: string | null
    couleur: string | null
    ponteAnnuelle: number | null
    poidsAdulte: number | null
    consommationJour: number | null
  }
  lot: { id: number; nom: string | null } | null
  mere: {
    id: number
    nom: string | null
    identifiant: string | null
    sexe: string | null
    mere: { id: number; nom: string | null; identifiant: string | null } | null
    pere: { id: number; nom: string | null; identifiant: string | null } | null
  } | null
  pere: {
    id: number
    nom: string | null
    identifiant: string | null
    sexe: string | null
    mere: { id: number; nom: string | null; identifiant: string | null } | null
    pere: { id: number; nom: string | null; identifiant: string | null } | null
  } | null
  enfants: {
    id: number
    nom: string | null
    identifiant: string | null
    sexe: string | null
    dateNaissance: string | null
    statut: string
    ficheNaissance?: { naissanceId: number } | null
  }[]
  naissancesMere: {
    id: number
    date: string
    nombreNes: number
    nombreVivants: number
    nombreMales: number | null
    nombreFemelles: number | null
  }[]
  // QA caprin cms1vhs9l — reproduction restituée sur la fiche
  sailliesFemelle?: {
    id: string
    date: string
    type: string
    statut: string
    dateMiseBasAttendue: string
    dateTarissementPrevue: string | null
    male: { id: number; nom: string | null; identifiant: string | null } | null
    pereExterneRef: string | null
  }[]
  productionsOeufs: {
    id: number
    date: string
    quantite: number
    casses: number | null
  }[]
  soins: {
    id: number
    date: string
    type: string
    description: string | null
    produit: string | null
    dose: string | null
    motif: string | null
    notes: string | null
    datePrevue: string | null
    cout: number | null
    fait: boolean
    finAttenteLait: string | null
    finAttenteViande: string | null
    finAttenteOeufs: string | null
    // Ticket cmsoglwee — soin posé sur le LOT de l'animal, fusionné par l'API
    // dans la fiche du membre (alerte délai + timeline).
    viaLot?: boolean
  }[]
  abattages: {
    id: number
    date: string
    poidsVif: number | null
    poidsCarcasse: number | null
    destination: string
  }[]
}

// Timeline event type
interface TimelineEvent {
  date: string
  type: "soin" | "production" | "naissance" | "abattage" | "saillie" | "sortie"
  icon: React.ComponentType<{ className?: string }>
  iconColor: string
  bgColor: string
  title: string
  detail: string
  /** Texte saisi (observations d'un soin), affiché en entier. */
  notes?: string | null
}

export default function AnimalDetailPage() {
  const devise = useDevise()
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  const { data: session } = useSession()
  const { id } = useParams()
  const router = useRouter()
  const { toast } = useToast()
  const [animal, setAnimal] = React.useState<AnimalDetail | null>(null)
  const [isLoading, setIsLoading] = React.useState(true)

  React.useEffect(() => {
    async function fetchAnimal() {
      setIsLoading(true)
      try {
        const res = await fetch(`/api/elevage/animaux/${id}`)
        if (res.ok) {
          const result = await res.json()
          setAnimal(result.data)
        } else {
          toast({ variant: "destructive", title: "Animal non trouvé" })
          router.push("/elevage?tab=animaux")
        }
      } catch {
        toast({ variant: "destructive", title: "Erreur de chargement" })
      } finally {
        setIsLoading(false)
      }
    }
    if (id) fetchAnimal()
  }, [id, router, toast])

  // Une pesée recale le poids actuel de l'animal : la tuile Poids le relit,
  // sans squelette ni retour à la liste si cette relecture échoue.
  const relirePoids = React.useCallback(async () => {
    const res = await fetch(`/api/elevage/animaux/${id}`).catch(() => null)
    const relu = res?.ok ? (await res.json().catch(() => null))?.data : null
    if (relu) setAnimal((a) => (a && a.id === relu.id ? { ...a, poidsActuel: relu.poidsActuel } : a))
  }, [id])

  // Calculer age
  const getAge = (dateNaissance: string | null) => {
    if (!dateNaissance) return null
    const born = new Date(dateNaissance)
    const now = new Date()
    const months = (now.getFullYear() - born.getFullYear()) * 12 + (now.getMonth() - born.getMonth())
    if (months < 1) {
      const days = Math.floor((now.getTime() - born.getTime()) / (1000 * 60 * 60 * 24))
      return `${days}j`
    }
    if (months < 12) return `${months} mois`
    const years = Math.floor(months / 12)
    const remainMonths = months % 12
    return remainMonths > 0 ? `${years}a ${remainMonths}m` : `${years} an${years > 1 ? 's' : ''}`
  }

  // Construire timeline
  const buildTimeline = (a: AnimalDetail): TimelineEvent[] => {
    const events: TimelineEvent[] = []
    // Surfaces de rente (ponte, abattage) masquées pour un animal de compagnie/
    // équin/NAC (feedback Guillaume 2026-07-25).
    const capsA = capacites(coerceFiliere(a.especeAnimale.filiere))

    a.soins.forEach(s => {
      events.push({
        date: s.date,
        type: "soin",
        icon: Stethoscope,
        iconColor: "text-blue-600",
        bgColor: "bg-blue-100",
        title: libelleTypeSoin(s.type),
        // Ticket cmsoglwee \u2014 mention discr\u00e8te des soins h\u00e9rit\u00e9s du lot.
        // QA cmv2emln0 — dose, motif et observations du soin : une visite de
        // ruche n'affichait que « Autre », deux visites du jour étaient
        // indiscernables. Un soin à faire dit son échéance (datePrevue), pas
        // sa date de saisie.
        detail: [
          s.produit,
          s.dose,
          s.motif,
          s.description,
          s.cout ? formatMontant(s.cout) : null,
          s.fait ? null : `prévu le ${jourAffiche(s.datePrevue ?? s.date)}`,
          s.viaLot ? "soin de lot" : null,
        ].filter(Boolean).join(" - "),
        notes: s.notes,
      })
    })

    if (capsA.ponte) a.productionsOeufs.forEach(p => {
      events.push({
        date: p.date,
        type: "production",
        icon: Egg,
        iconColor: "text-yellow-600",
        bgColor: "bg-yellow-100",
        title: `${p.quantite} oeufs`,
        detail: p.casses ? `dont ${p.casses} casses` : "",
      })
    })

    a.naissancesMere.forEach(n => {
      events.push({
        date: n.date,
        type: "naissance",
        icon: Baby,
        iconColor: "text-pink-600",
        bgColor: "bg-pink-100",
        title: `${n.nombreNes} né(s), ${n.nombreVivants} vivant(s)`,
        detail: [n.nombreMales ? `${n.nombreMales}M` : null, n.nombreFemelles ? `${n.nombreFemelles}F` : null].filter(Boolean).join(" / "),
      })
    })

    // QA caprin cms1vhs9l — les saillies font partie de l'histoire de l'animal.
    a.sailliesFemelle?.forEach(s => {
      events.push({
        date: s.date,
        type: "saillie",
        icon: Heart,
        iconColor: "text-rose-600",
        bgColor: "bg-rose-100",
        title: `${s.type} — ${s.statut}`,
        detail: [
          s.male ? (s.male.nom || s.male.identifiant) : s.pereExterneRef,
          s.statut === "Gestante" ? `mise-bas attendue le ${jourAffiche(s.dateMiseBasAttendue)}` : null,
        ].filter(Boolean).join(" - "),
      })
    })

    if (capsA.abattage) a.abattages.forEach(ab => {
      events.push({
        date: ab.date,
        type: "abattage",
        icon: Scissors,
        iconColor: "text-red-600",
        bgColor: "bg-red-100",
        title: `Abattage - ${ab.destination}`,
        detail: [ab.poidsVif ? `${formatNombre(ab.poidsVif, 3)}kg vif` : null, ab.poidsCarcasse ? `${formatNombre(ab.poidsCarcasse, 3)}kg carc.` : null].filter(Boolean).join(" / "),
      })
    })

    // TICKET cmsoggk23 — l'événement de sortie (décès, vente, réforme…) était
    // absent de la timeline : la fiche d'un animal mort affichait « Aucun
    // événement enregistré » alors que date et cause sont en base.
    if (a.dateSortie) {
      events.push({
        date: a.dateSortie,
        type: "sortie",
        icon: ArrowLeft,
        iconColor: "text-gray-600",
        bgColor: "bg-gray-100",
        title: a.statut === "mort" ? "Décès" : "Sortie du cheptel",
        detail: a.causeSortie || "",
      })
    }

    events.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    return events
  }

  if (!session) {
    return <div className="min-h-screen flex items-center justify-center"><p>Chargement...</p></div>
  }

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      {/* Header global */}
      <AppHeader current="elevage" />

      <main className="container mx-auto px-4 py-6 max-w-[1200px]">
        {/* Retour */}
        <Button variant="ghost" size="sm" onClick={() => router.push("/elevage?tab=animaux")} className="mb-4 -ml-2">
          <ArrowLeft className="h-4 w-4 mr-1" />
          Retour élevage
        </Button>

        {isLoading ? (
          <div className="space-y-4">
            <Skeleton className="h-24 w-full" />
            <div className="grid gap-4 md:grid-cols-3"><Skeleton className="h-32" /><Skeleton className="h-32" /><Skeleton className="h-32" /></div>
            <Skeleton className="h-64 w-full" />
          </div>
        ) : animal ? (
          <div className="space-y-6">
            {/* Header animal */}
            <div className="flex items-start gap-4">
              <div className="w-14 h-14 rounded-full flex items-center justify-center text-white text-2xl font-bold"
                style={{ backgroundColor: animal.especeAnimale.couleur || '#f59e0b' }}>
                {animal.sexe === 'femelle' ? '\u2640' : animal.sexe === 'male' ? '\u2642' : '?'}
              </div>
              <div className="flex-1">
                <h1 className="text-2xl font-bold">
                  {animal.nom || animal.identifiant || `Animal #${animal.id}`}
                </h1>
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <Badge className={STATUT_COLORS[animal.statut] || ''}>{animal.statut}</Badge>
                  <span className="text-sm text-muted-foreground">{animal.especeAnimale.nom}</span>
                  {animal.race && <span className="text-sm text-muted-foreground">- {animal.race}</span>}
                  {animal.identifiant && <span className="text-xs font-mono bg-slate-100 px-2 py-0.5 rounded">{animal.identifiant}</span>}
                </div>
              </div>
              {/* Bug #19 — Boutons d'action contextuels manquaient ;
                  on les renvoie vers la liste Animaux pour les modaux
                  existants (édition, soin via Alimentation > Soins). */}
              <div className="flex flex-col gap-2 items-end">
                <Link
                  href={`/elevage?tab=alimentation&sub=soins&animalId=${animal.id}`}
                  className="text-xs inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-blue-50 text-blue-700 hover:bg-blue-100"
                >
                  + Soin
                </Link>
                <Link
                  href={`/elevage?tab=animaux&edit=${animal.id}`}
                  className="text-xs inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-slate-100 text-slate-700 hover:bg-slate-200"
                >
                  Modifier
                </Link>
              </div>
            </div>

            {/* Délai d'attente — remise en vente lait/viande/œufs (feedback éleveur 2026-07-24).
                Concept de rente : masqué pour compagnie/équin/NAC (2026-07-25). */}
            {capacites(coerceFiliere(animal.especeAnimale.filiere)).delaisAttente && (() => {
              const auj = new Date(new Date().toDateString()).getTime()
              const faits = animal.soins.filter((s) => s.fait)
              const futurs = (arr: (string | null)[]) =>
                arr.filter((d): d is string => !!d).map((d) => new Date(d).getTime()).filter((t) => t >= auj)
              const laitTs = futurs(faits.map((s) => s.finAttenteLait))
              const viandeTs = futurs(faits.map((s) => s.finAttenteViande))
              const oeufsTs = futurs(faits.map((s) => s.finAttenteOeufs))
              if (laitTs.length === 0 && viandeTs.length === 0 && oeufsTs.length === 0) return null
              const remise = (ts: number) => {
                const x = new Date(ts)
                x.setDate(x.getDate() + 1)
                return jourAffiche(x)
              }
              return (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
                  <div className="font-semibold text-amber-800">⚠️ Délai d&apos;attente vétérinaire en cours</div>
                  <div className="mt-1 text-amber-900 flex flex-wrap gap-x-6 gap-y-1">
                    {laitTs.length > 0 && (
                      <span>🥛 Lait vendable à partir du <b>{remise(Math.max(...laitTs))}</b></span>
                    )}
                    {viandeTs.length > 0 && (
                      <span>🥩 Viande à partir du <b>{remise(Math.max(...viandeTs))}</b></span>
                    )}
                    {oeufsTs.length > 0 && (
                      <span>🥚 Œufs pondus vendables à partir du <b>{remise(Math.max(...oeufsTs))}</b></span>
                    )}
                  </div>
                </div>
              )
            })()}

            <StatutsSanitairesAnimal
              animalId={animal.id}
              legacyStatuses={animal.statutSanitaire}
            />

            {/* Cards info */}
            <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
              <Card>
                <CardHeader className="pb-1 pt-3 px-4">
                  <CardDescription className="text-xs flex items-center gap-1"><Calendar className="h-3 w-3" />Age</CardDescription>
                  <CardTitle className="text-lg">{getAge(animal.dateNaissance) || '-'}</CardTitle>
                </CardHeader>
                <CardContent className="pb-3 px-4">
                  <p className="text-xs text-muted-foreground">
                    {animal.dateNaissance ? `Né(e) le ${jourAffiche(animal.dateNaissance)}` : 'Date inconnue'}
                  </p>
                </CardContent>
              </Card>

              {/* Bug cmp8sf92p (Marc 2026-05-16) — afficher "-" en gros et
                  "Adulte : 65 kg" en petit était trompeur. On préfère le poids
                  actuel si saisi, sinon le poids adulte de l'espèce comme valeur
                  principale avec un préfixe ≈ pour signaler l'estimation. */}
              <Card>
                <CardHeader className="pb-1 pt-3 px-4">
                  <CardDescription className="text-xs flex items-center gap-1"><Weight className="h-3 w-3" />Poids</CardDescription>
                  <CardTitle className="text-lg">
                    {animal.poidsActuel
                      ? `${formatNombre(animal.poidsActuel, 3)} kg`
                      : animal.especeAnimale.poidsAdulte
                        ? `≈ ${formatNombre(animal.especeAnimale.poidsAdulte, 3)} kg`
                        : '-'}
                  </CardTitle>
                </CardHeader>
                <CardContent className="pb-3 px-4">
                  <p className="text-xs text-muted-foreground">
                    {animal.poidsActuel
                      ? (animal.especeAnimale.poidsAdulte ? `Adulte : ${formatNombre(animal.especeAnimale.poidsAdulte, 3)} kg` : '')
                      : (animal.especeAnimale.poidsAdulte ? "Estimation espèce (poids adulte)" : 'Aucun poids saisi')}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-1 pt-3 px-4">
                  <CardDescription className="text-xs flex items-center gap-1"><MapPin className="h-3 w-3" />Lot</CardDescription>
                  <CardTitle className="text-lg">{animal.lot?.nom || 'Aucun'}</CardTitle>
                </CardHeader>
                <CardContent className="pb-3 px-4">
                  <p className="text-xs text-muted-foreground">
                    {animal.provenance ? `Provenance : ${animal.provenance}` : ''}
                  </p>
                </CardContent>
              </Card>

              {(() => {
                // Bug cmp8sdg9b (Marc 2026-05-16) — la carte Généalogie comptait
                // uniquement les enfants référencés individuellement en table
                // Animal, ignorant les naissances déclarées (table NaissanceAnimale).
                // On somme les deux et on libelle "descendants" pour lever
                // l'ambiguïté avec la mère.
                const enfantsRef = animal.enfants.length
                const totalNes = animal.naissancesMere.reduce((s, n) => s + n.nombreVivants, 0)
                // Une fiche née d'une autre naissance s'ajoute aux petits des
                // portées déclarées (règle : `compterDescendance`).
                const totalDescendants = compterDescendance(animal.enfants, animal.naissancesMere)
                return (
                  <Card>
                    <CardHeader className="pb-1 pt-3 px-4">
                      <CardDescription className="text-xs flex items-center gap-1"><Heart className="h-3 w-3" />Descendance</CardDescription>
                      <CardTitle className="text-lg">{totalDescendants} descendant{totalDescendants > 1 ? 's' : ''}</CardTitle>
                    </CardHeader>
                    <CardContent className="pb-3 px-4">
                      <p className="text-xs text-muted-foreground">
                        {enfantsRef > 0 && `${enfantsRef} fiche${enfantsRef > 1 ? 's' : ''} · `}
                        {totalNes > 0 ? `${totalNes} né${totalNes > 1 ? 's' : ''}` : (enfantsRef > 0 ? '' : 'Aucune naissance enregistrée')}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {animal.mere
                          ? `Mère : ${animal.mere.nom || animal.mere.identifiant || `#${animal.mere.id}`}`
                          : animal.mereIdentifiant
                            ? `Mère : ${animal.mereIdentifiant} (externe)`
                            : 'Mère inconnue'}
                      </p>
                    </CardContent>
                  </Card>
                )
              })()}
            </div>

            {/* Arbre genealogique */}
            {(animal.mere || animal.mereIdentifiant || animal.pere || animal.pereIdentifiant || animal.enfants.length > 0) && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Heart className="h-4 w-4 text-pink-600" />
                    Généalogie
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <GenealogyTree animal={animal} />
                </CardContent>
              </Card>
            )}

            {/* QA caprin cms1vhs9l — reproduction en un coup d'oeil : gestation
                en cours (mise-bas prévue + tarissement), saillies et mises-bas.
                Avant : il fallait ouvrir 3 onglets pour reconstituer l'état. */}
            {animal.sexe === 'femelle' && ((animal.sailliesFemelle?.length ?? 0) > 0 || animal.naissancesMere.length > 0) && (() => {
              const saillies = animal.sailliesFemelle ?? []
              const derniereMb = animal.naissancesMere[0] ? new Date(animal.naissancesMere[0].date).getTime() : null
              const gestation = saillies.find((s) =>
                s.statut === 'Gestante' && (derniereMb == null || new Date(s.date).getTime() > derniereMb))
              return (
                <Card className={gestation ? 'border-pink-300' : undefined}>
                  <CardHeader>
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Heart className="h-4 w-4 text-rose-600" />
                      Reproduction
                      {gestation ? (
                        <Badge className="bg-pink-100 text-pink-800 border-pink-300">Gestante</Badge>
                      ) : animal.naissancesMere.length > 0 ? (
                        <Badge variant="outline">{animal.naissancesMere.length} mise{animal.naissancesMere.length > 1 ? 's' : ''}-bas</Badge>
                      ) : null}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {gestation && (
                      <div className="rounded-md bg-pink-50 border border-pink-200 p-3 text-sm space-y-1">
                        <p>
                          <span className="font-medium">Mise-bas prévue le {jourAffiche(gestation.dateMiseBasAttendue)}</span>
                          {' '}({gestation.type} du {jourAffiche(gestation.date)}
                          {gestation.male ? ` avec ${gestation.male.nom || gestation.male.identifiant}` : gestation.pereExterneRef ? ` avec ${gestation.pereExterneRef}` : ''})
                        </p>
                        {gestation.dateTarissementPrevue && (
                          <p className="text-pink-800">Tarissement à prévoir le {jourAffiche(gestation.dateTarissementPrevue)} (J-60)</p>
                        )}
                      </div>
                    )}
                    {saillies.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-slate-500 uppercase mb-1">Saillies</p>
                        <ul className="text-sm space-y-0.5">
                          <ListeRepliable elements={saillies} limite={6} nom="saillies" enveloppe={(bouton) => <li>{bouton}</li>}>{(s) => (
                            <li key={s.id} className="flex flex-wrap items-center gap-x-2 text-slate-700">
                              <span>{jourAffiche(s.date)}</span>
                              <span className="text-slate-500">{s.type}</span>
                              {(s.male || s.pereExterneRef) && (
                                <span className="text-slate-500">{s.male ? (s.male.nom || s.male.identifiant) : s.pereExterneRef}</span>
                              )}
                              <Badge variant="outline" className="text-[10px]">{s.statut}</Badge>
                            </li>
                          )}</ListeRepliable>
                        </ul>
                      </div>
                    )}
                    {animal.naissancesMere.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-slate-500 uppercase mb-1">Mises-bas</p>
                        <ul className="text-sm space-y-0.5">
                          <ListeRepliable elements={animal.naissancesMere} limite={6} nom="mises-bas" enveloppe={(bouton) => <li>{bouton}</li>}>{(n) => (
                            <li key={n.id} className="text-slate-700">
                              {jourAffiche(n.date)} : {n.nombreNes} né{n.nombreNes > 1 ? 's' : ''}, {n.nombreVivants} vivant{n.nombreVivants > 1 ? 's' : ''}
                              {n.nombreMales != null || n.nombreFemelles != null ? ` (${n.nombreMales || 0}M/${n.nombreFemelles || 0}F)` : ''}
                            </li>
                          )}</ListeRepliable>
                        </ul>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )
            })()}

            {/* GAP P1 — Pesées & croissance (GMQ) */}
            <PeseesCard animalId={animal.id} dateNaissance={animal.dateNaissance} onChange={relirePoids} />

            {/* Timeline chronologique */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Historique</CardTitle>
                <CardDescription>Soins, productions, naissances, abattages</CardDescription>
              </CardHeader>
              <CardContent>
                {(() => {
                  const timeline = buildTimeline(animal)
                  if (timeline.length === 0) {
                    return <p className="text-sm text-muted-foreground text-center py-4">Aucun événement enregistré</p>
                  }
                  return (
                    <div className="space-y-3 max-h-[500px] overflow-y-auto">
                      {timeline.map((event, idx) => (
                        <div key={idx} className="flex items-start gap-3">
                          <div className={`w-8 h-8 rounded-full ${event.bgColor} flex items-center justify-center flex-shrink-0 mt-0.5`}>
                            <event.icon className={`h-4 w-4 ${event.iconColor}`} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium">{event.title}</span>
                              <span className="text-xs text-muted-foreground">
                                {jourAffiche(event.date)}
                              </span>
                            </div>
                            {event.detail && (
                              <p className="text-xs text-muted-foreground mt-0.5 break-words">{event.detail}</p>
                            )}
                            {event.notes && (
                              <p className="text-xs text-slate-700 mt-0.5 whitespace-pre-wrap break-words">{event.notes}</p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                })()}
              </CardContent>
            </Card>

            {/* Notes */}
            {animal.notes && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Notes</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm whitespace-pre-wrap">{animal.notes}</p>
                </CardContent>
              </Card>
            )}
          </div>
        ) : (
          <div className="text-center py-12">
            <p className="text-muted-foreground">Animal non trouvé</p>
          </div>
        )}
      </main>
    </div>
  )
}

// ============================================================
// GAP P1 — Pesées & croissance (historique de poids + GMQ)
// ============================================================
type PeseeRow = { id: string; date: string; poidsKg: number; gmq: number | null; notes: string | null }

function PeseesCard({ animalId, dateNaissance, onChange }: { animalId: number; dateNaissance?: string | null; onChange: () => void }) {
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const [data, setData] = React.useState<PeseeRow[]>([])
  const [gmqGlobal, setGmqGlobal] = React.useState<number | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [date, setDate] = React.useState(() => todayLocalISO())
  const [poids, setPoids] = React.useState("")
  const [saving, setSaving] = React.useState(false)
  const [nonLu, setNonLu] = React.useState(false)
  const derniereDemande = useDerniereDemande()

  const reload = React.useCallback(() => {
    const actuelle = derniereDemande()
    setLoading(true)
    fetch(`/api/elevage/pesees?animalId=${animalId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("lecture"))))
      .then((j) => { if (actuelle()) { setData(j.data || []); setGmqGlobal(j.gmqGlobal ?? null); setNonLu(false) } })
      .catch(() => { if (actuelle()) setNonLu(true) })
      .finally(() => { if (actuelle()) setLoading(false) })
  }, [animalId, derniereDemande])
  React.useEffect(() => { reload() }, [reload])

  const zoneSaisie = React.useRef<HTMLDivElement>(null)
  const ajouter = async () => {
    if (saisieInvalide(zoneSaisie.current)) return
    const p = lireNombreSaisi(poids)
    if (p === null || !(p > 0)) { toast({ variant: "destructive", title: "Poids invalide", description: "Exemple de saisie : 42,5" }); return }
    setSaving(true)
    try {
      const res = await fetch("/api/elevage/pesees", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ animalId, date, poidsKg: p }),
      })
      if (res.ok) { setPoids(""); toast({ title: "Pesée enregistrée" }); reload(); onChange() }
      else { const j = await res.json().catch(() => ({})); toast({ variant: "destructive", title: "Pesée non enregistrée", description: j.error }) }
    } catch {
      toast({ variant: "destructive", title: "Pesée non confirmée", description: "La réponse n'est pas arrivée : relisez la liste avant de recommencer." })
      reload()
    } finally {
      setSaving(false)
    }
  }
  const supprimer = async (id: string) => {
    if (!window.confirm("Supprimer cette pesée ?")) return
    const res = await fetch(`/api/elevage/pesees?id=${id}`, { method: "DELETE" })
    if (res.ok) { toast({ title: "Pesée supprimée" }); reload(); onChange() }
    else { const j = await res.json().catch(() => ({})); toast({ variant: "destructive", title: "Suppression impossible", description: j.error }) }
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <Weight className="h-4 w-4 text-slate-500" /> Pesées &amp; croissance
          {gmqGlobal != null && (
            <Badge variant="outline" className="ml-auto">GMQ global {gmqGlobal > 0 ? "+" : ""}{gmqGlobal} g/j</Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {peutEcrire && <div ref={zoneSaisie} className="flex flex-wrap items-end gap-2">
          <div><Label htmlFor="pesee-date" className="text-xs">Date</Label><Input id="pesee-date" type="date" required min={jourCivilStocke(dateNaissance) ?? undefined} max={todayLocalISO()} value={date} onChange={(e) => setDate(e.target.value)} className="h-9 w-40" /></div>
          <div><Label htmlFor="pesee-poids" className="text-xs">Poids (kg)</Label><ChampNombre id="pesee-poids" step="any" min="0" value={poids} onChange={(e) => setPoids(e.target.value)} className="h-9 w-28" placeholder="0" /></div>
          <Button size="sm" onClick={ajouter} disabled={saving}>Ajouter</Button>
        </div>}
        {loading ? (
          <Skeleton className="h-16 w-full" />
        ) : nonLu ? (
          <p role="alert" className="text-sm text-amber-800">Les pesées n’ont pas pu être lues. <button type="button" className="underline" onClick={reload}>Réessayer</button></p>
        ) : data.length === 0 ? (
          <p className="text-sm text-slate-500">Aucune pesée enregistrée. Ajoutez-en pour suivre la croissance (gain moyen quotidien).</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="border-b">
                <tr><th className="p-1.5 text-left">Date</th><th className="p-1.5 text-right">Poids</th><th className="p-1.5 text-right">GMQ</th><th className="p-1.5"></th></tr>
              </thead>
              <tbody>
                {[...data].reverse().map((p) => (
                  <tr key={p.id} className="border-b hover:bg-slate-50">
                    <td className="p-1.5">{jourAffiche(p.date)}</td>
                    <td className="p-1.5 text-right font-medium">{formatNombre(p.poidsKg, 3)} kg</td>
                    <td className="p-1.5 text-right text-slate-500">{p.gmq != null ? `${p.gmq > 0 ? "+" : ""}${p.gmq} g/j` : "—"}</td>
                    <td className="p-1.5 text-right">{peutEcrire && <button onClick={() => supprimer(p.id)} className="text-red-500 hover:text-red-700" title="Supprimer" aria-label={`Supprimer la pesée du ${jourAffiche(p.date)}`}>&times;</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
