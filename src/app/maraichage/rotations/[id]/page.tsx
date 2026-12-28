"use client"

/**
 * Page edition d'une Rotation
 */

import * as React from "react"
import Link from "next/link"
import { useRouter, useParams } from "next/navigation"
import { useSession } from "next-auth/react"
import { ArrowLeft, RefreshCw, Save, Plus, Trash2, LayoutGrid } from "lucide-react"
import { useForm, useFieldArray } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"

import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { renumeroterEtapes } from "@/lib/rotations/numerotation"
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { lignesDe, lireListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { decoderSegment } from "@/lib/segment-adresse"
import { nomAffichableItpAvecFenetre } from "@/lib/itp-label"
import { confirmDialog } from "@/lib/global-dialog"
import { MESSAGE_FICHE_NON_ENREGISTREE, envoyerFiche, useVersionFiche } from "@/hooks/use-version-fiche"
import { updateRotationSchema, type UpdateRotationInput } from "@/lib/validations"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import { usePeutEcrire, ZoneSaisie } from "@/components/exploitation/ZoneSaisie"

interface ITP {
  id: string
  nom: string | null
  // Origine : le libellé d'un membre est rendu tel quel (cf. nomAffichableItp).
  userId: string | null
  especeId: string | null
  semaineImplantationDebut: number | null
  semaineImplantationFin: number | null
  semaineSemis: number | null
  semainePlantation: number | null
  espece: {
    id: string
    nom: string | null
    couleur: string | null
    famille: { id: string } | null
  } | null
}

interface Planche {
  id: string
  ilot: string | null
  longueur: number | null
  largeur: number | null
}

interface RotationData {
  id: string
  active: boolean
  nbAnnees: number | null
  notes: string | null
  details: {
    id: number
    annee: number
    itpId: string | null
    itp: ITP | null
  }[]
  planches: Planche[]
  _count: { planches: number }
}

export default function EditRotationPage() {
  const router = useRouter()
  const params = useParams()
  const id = decoderSegment(params.id as string)
  const { toast } = useToast()
  const { data: session } = useSession()
  // Référentiel global : seul un administrateur peut modifier ou supprimer le
  // plan (la route répond 403 aux autres) ; rattacher ses planches reste ouvert.
  const peutModifier = session?.user?.role === "ADMIN"
  const peutEcrire = usePeutEcrire()

  const [isLoading, setIsLoading] = React.useState(true)
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const versionFiche = useVersionFiche()
  const [itps, setItps] = React.useState<ITP[]>([])
  const [rotationData, setRotationData] = React.useState<RotationData | null>(null)
  // PROMPT 12 — gestion du rattachement multi-planches
  const [allPlanches, setAllPlanches] = React.useState<Array<{ id: string; nom: string; ilot: string | null; rotationId: string | null }>>([])
  // Un échec ne doit pas se lire comme « aucune planche ».
  const [planchesIllisibles, setPlanchesIllisibles] = React.useState(false)
  const [selectedPlancheIds, setSelectedPlancheIds] = React.useState<Set<string>>(new Set())
  const [isSavingPlanches, setIsSavingPlanches] = React.useState(false)

  const form = useForm<UpdateRotationInput>({
    resolver: zodResolver(updateRotationSchema),
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "details",
  })

  // Non lus, les itinéraires se disent et se relancent, sans fermer la fiche.
  const [listesNonLues, setListesNonLues] = React.useState<string[]>([])
  const lireItps = React.useCallback(() => lireListesDeChoix({
    "itinéraires techniques": { url: "/api/itps?pageSize=1000&applicable=1&sortBy=confiance", recevoir: (json) => setItps(lignesDe<ITP>(json)) },
  }).then(setListesNonLues), [])

  // Charger les données
  React.useEffect(() => {
    async function loadData() {
      try {
        const [rotationRes, planchesRes] = await Promise.all([
          fetch(`/api/rotations/${encodeURIComponent(id)}`),
          fetch("/api/planches?pageSize=500"),
          lireItps(),
        ])

        setPlanchesIllisibles(!planchesRes.ok)
        if (planchesRes.ok) {
          const planchesData = await planchesRes.json()
          const planchesList = (planchesData?.data || []) as typeof allPlanches
          setAllPlanches(planchesList)
        }

        if (!rotationRes.ok) {
          throw new Error("Rotation introuvable")
        }

        const rotation: RotationData = await rotationRes.json()
        versionFiche.retenir(rotation)
        setRotationData(rotation)
        // PROMPT 12 — pré-cocher les planches déjà rattachées.
        setSelectedPlancheIds(new Set(rotation.planches.map((p) => p.id)))
        planchesLuesRef.current = new Set(rotation.planches.map((p) => p.id))

        // Remplir le formulaire
        form.reset({
          active: rotation.active,
          nbAnnees: rotation.nbAnnees,
          notes: rotation.notes,
          details: rotation.details.length > 0
            ? renumeroterEtapes(rotation.details.map(d => ({ annee: d.annee, itpId: d.itpId })))
            : [{ annee: 1, itpId: null }],
        })
      } catch {
        toast({
          variant: "destructive",
          title: "Erreur",
          description: "Impossible de charger la rotation",
        })
        router.push("/maraichage/rotations")
      } finally {
        setIsLoading(false)
      }
    }
    loadData()
  }, [id, form, toast, router, versionFiche, lireItps])

  // Planches rattachées telles que le serveur les a rendues en dernier. Seules
  // les cases changées depuis partent : deux onglets qui cochent chacun une
  // planche ne se défont plus l'un l'autre (D158).
  const planchesLuesRef = React.useRef<Set<string>>(new Set())

  const handleSavePlanches = async () => {
    setIsSavingPlanches(true)
    try {
      const lues = planchesLuesRef.current
      const ajouts = [...selectedPlancheIds].filter((plancheId) => !lues.has(plancheId))
      const retraits = [...lues].filter((plancheId) => !selectedPlancheIds.has(plancheId))
      const res = await fetch(`/api/rotations/${encodeURIComponent(id)}/planches`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ajouts, retraits }),
      })
      if (!res.ok) throw new Error()
      const data: { count: number; planches: Planche[] } = await res.json()
      // L'écran repart de l'état du serveur, rattachements d'un autre onglet compris.
      planchesLuesRef.current = new Set(data.planches.map((p) => p.id))
      setSelectedPlancheIds(new Set(data.planches.map((p) => p.id)))
      toast({ title: `${data.count} planche(s) rattachée(s) à la rotation` })
      // Refresh rotationData planches
      if (rotationData) setRotationData({ ...rotationData, planches: data.planches, _count: { planches: data.count } })
    } catch {
      toast({ variant: "destructive", title: "Erreur lors du rattachement" })
    } finally {
      setIsSavingPlanches(false)
    }
  }

  const togglePlanche = (plancheId: string) => {
    setSelectedPlancheIds((prev) => {
      const next = new Set(prev)
      if (next.has(plancheId)) next.delete(plancheId)
      else next.add(plancheId)
      return next
    })
  }

  const onSubmit = async (data: UpdateRotationInput) => {
    if (!peutModifier) return
    setIsSubmitting(true)
    try {
      // Une rotation au plan incomplet ne peut pas rester active : on normalise
      // avant l'envoi pour éviter un état "active + plan vide" incohérent.
      // Les étapes partent numérotées par leur rang, comme l'écran les affiche
      // (« Année 1, 2, 3 ») : après un retrait, la ligne gardait son ancienne
      // année et le plan partait en [2, 3, 3].
      const details = renumeroterEtapes(data.details ?? [])
      const planComplet = details.length > 0 && details.some((d) => d.itpId)
      const payload = {
        ...data,
        details,
        nbAnnees: details.length || null,
        active: Boolean(data.active) && planComplet,
      }

      const response = await envoyerFiche(versionFiche, payload, (envoi) => fetch(`/api/rotations/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(envoi),
      }), confirmDialog)
      if (!response) throw new Error(MESSAGE_FICHE_NON_ENREGISTREE)

      if (!response.ok) {
        const error = await response.json()
        // Le superRefine Zod retourne details.fieldErrors par champ.
        const fieldErrors = error?.details?.fieldErrors as Record<string, string[]> | undefined
        const messages = fieldErrors
          ? Object.values(fieldErrors).flat().join(" · ")
          : error.error
        throw new Error(messages || "Erreur lors de la mise à jour")
      }

      toast({
        title: "Rotation mise à jour",
        description: `La rotation "${id}" a été modifiée`,
      })
      router.push("/maraichage/rotations")
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur lors de la mise à jour",
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDelete = async () => {
    if (!rotationData) return

    // La route porte le refus (planches de TOUS les comptes, rotation globale)
    // et son message ; la fiche l'affiche tel quel (2026-10-20 : elle refusait
    // seule d'après les planches du compte et taisait le refus du serveur).
    if (!(await confirmDialog(`Supprimer la rotation "${id}" ?`))) return

    try {
      const response = await fetch(`/api/rotations/${encodeURIComponent(id)}`, {
        method: "DELETE",
      })

      if (!response.ok) {
        const payload = await response.json().catch(() => null)
        toast({
          variant: "destructive",
          title: response.status === 409 ? "Impossible de supprimer" : "Erreur",
          description: payload?.error || "Impossible de supprimer la rotation",
        })
        return
      }

      toast({
        title: "Rotation supprimée",
        description: `La rotation "${id}" a été supprimée`,
      })
      router.push("/maraichage/rotations")
    } catch {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: "Erreur réseau : la rotation n'a pas été supprimée.",
      })
    }
  }

  const addYear = () => {
    const nextYear = fields.length + 1
    append({ annee: nextYear, itpId: null })
  }

  // Le cycle suit le nombre d'étapes : il n'a pas de champ à l'écran, et
  // ajouter ou retirer une année laissait l'ancien cycle, donc un plan dit
  // « incomplet » et une rotation désactivée sans que rien ne le dise.
  const nbEtapesPlan = fields.length
  React.useEffect(() => {
    if (isLoading) return
    form.setValue("nbAnnees", nbEtapesPlan > 0 ? nbEtapesPlan : null)
  }, [nbEtapesPlan, isLoading, form])

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader current="maraichage" showLune />
        <PageToolbar>
          <Skeleton className="h-8 w-64" />
        </PageToolbar>
        <main className="container mx-auto px-4 py-6 max-w-3xl space-y-6">
          <Skeleton className="h-48 w-full" />
          <Skeleton className="h-64 w-full" />
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      <AppHeader current="maraichage" showLune />
      <PageToolbar>
        <div className="flex items-center gap-4">
          <Link href="/maraichage/rotations">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Rotations
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <RefreshCw className="h-6 w-6 text-orange-600" />
            <h1 className="text-xl font-bold">{id}</h1>
          </div>
        </div>
        {rotationData && (
          <Badge variant="outline">
            <LayoutGrid className="h-3 w-3 mr-1" />
            {rotationData._count.planches} planche(s)
          </Badge>
        )}
      </PageToolbar>

      {/* Content */}
      <main className="container mx-auto px-4 py-6 max-w-3xl">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            {/* Le texte du bas arrivait après la saisie : la fiche se dit verrouillée dès le haut. */}
            <ZoneSaisie espace="space-y-6" permis={peutModifier} phrase={`Ce plan de rotation est partagé entre toutes les fermes : il se consulte seulement.${peutEcrire ? " Cochez plus bas les planches qui le suivent." : ""}`}>
            {/* Identification */}
            <Card>
              <CardHeader>
                <CardTitle>Identification</CardTitle>
                <CardDescription>État de la rotation</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="p-3 bg-slate-100 rounded-md">
                  <span className="text-sm text-slate-500">Identifiant: </span>
                  <span className="font-medium">{id}</span>
                </div>

                <FormField
                  control={form.control}
                  name="active"
                  render={({ field }) => {
                    // Bug #1 — Active désactivable uniquement si plan complet.
                    const details = form.watch("details") ?? []
                    const planComplet = details.length > 0 && details.some((d) => d.itpId)
                    const cycleCoherent =
                      !form.watch("nbAnnees") || form.watch("nbAnnees") === details.length
                    const peutActiver = planComplet && cycleCoherent
                    return (
                      <FormItem className="flex items-center justify-between rounded-lg border p-4">
                        <div className="space-y-0.5">
                          <FormLabel className="text-base">Active</FormLabel>
                          <FormDescription>
                            {peutActiver
                              ? "Rotation utilisable pour la planification"
                              : "Plan incomplet : impossible d'activer cette rotation"}
                          </FormDescription>
                        </div>
                        <FormControl>
                          <Switch
                            // Plan incomplet → toggle forcé OFF et grisé, cohérent
                            // avec le message "impossible d'activer cette rotation".
                            checked={field.value && peutActiver}
                            onCheckedChange={(checked) => {
                              if (checked && !peutActiver) {
                                toast({
                                  variant: "destructive",
                                  title: "Plan incomplet",
                                  description:
                                    "Ajoutez au moins une étape avec un ITP et vérifiez que le cycle correspond.",
                                })
                                return
                              }
                              field.onChange(checked)
                            }}
                            disabled={!peutActiver}
                          />
                        </FormControl>
                      </FormItem>
                    )
                  }}
                />
              </CardContent>
            </Card>

            {/* Plan de rotation */}
            <Card>
              <CardHeader>
                <CardTitle>Plan de rotation</CardTitle>
                <CardDescription>
                  ITP pour chaque année du cycle
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <ListesNonLues listes={{ nonLues: listesNonLues, enCours: false, reessayer: () => void lireItps() }} />
                {fields.map((field, index) => (
                  <div key={field.id} className="flex items-center gap-2 p-3 bg-slate-50 rounded-lg sm:gap-4">
                    <Badge variant="outline" className="shrink-0">
                      Année {index + 1}
                    </Badge>
                    <FormField
                      control={form.control}
                      name={`details.${index}.itpId`}
                      render={({ field }) => (
                        <FormItem className="min-w-0 flex-1">
                          <Select
                            onValueChange={(value) => field.onChange(value === "_none" ? null : value)}
                            value={field.value || "_none"}
                          >
                            <FormControl>
                              {/* Libellé long (itinéraire, fenêtre, espèce) : il passe à la ligne
                                  au lieu d'élargir la page sur téléphone. */}
                              <SelectTrigger className="h-auto min-h-9 whitespace-normal text-left [&>span]:line-clamp-none">
                                <SelectValue placeholder="Sélectionner un ITP" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="_none">
                                <span className="text-muted-foreground">Aucun (jachere)</span>
                              </SelectItem>
                              {itps.map((itp) => (
                                <SelectItem key={itp.id} value={itp.id}>
                                  <div className="flex items-center gap-2">
                                    {itp.espece?.couleur && (
                                      <div
                                        className="w-2 h-2 rounded-full"
                                        style={{ backgroundColor: itp.espece.couleur }}
                                      />
                                    )}
                                    {nomAffichableItpAvecFenetre(itp)}
                                    {itp.espece && (
                                      <span className="text-muted-foreground">
                                        ({itp.espece.nom ?? itp.espece.id})
                                      </span>
                                    )}
                                  </div>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    {peutModifier && fields.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => remove(index)}
                        aria-label={`Retirer l'année ${index + 1}`}
                        className="shrink-0 text-red-500 hover:text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                ))}

                {peutModifier && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={addYear}
                    className="w-full"
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    Ajouter une année
                  </Button>
                )}
              </CardContent>
            </Card>

            {/* Notes */}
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
                          placeholder="Notes, objectifs de la rotation..."
                          className="min-h-[100px]"
                          {...field}
                          value={field.value ?? ""}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            </ZoneSaisie>

            {/* Rattacher ses planches suit le droit d'écrire ordinaire, pas celui du plan. */}
            <ZoneSaisie espace="space-y-6">
            {/* Planches utilisant cette rotation (PROMPT 12 — gestion multi-planches) */}
            <Card>
              <CardHeader>
                <CardTitle>Planches associées</CardTitle>
                <CardDescription>
                  {selectedPlancheIds.size} planche(s) cochée(s) · cochez les planches sur lesquelles appliquer cette rotation
                </CardDescription>
              </CardHeader>
              <CardContent>
                {(() => {
                  const cycle = form.watch("nbAnnees") ?? rotationData?.nbAnnees ?? null
                  const nbEtapes = form.watch("details")?.length ?? rotationData?.details.length ?? 0
                  if (cycle && nbEtapes > 0 && cycle !== nbEtapes) {
                    return (
                      <div className="mb-3 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800">
                        ⚠ Le cycle déclaré ({cycle} ans) ne correspond pas au nombre d&apos;étapes saisies ({nbEtapes}).
                        Ajoutez une étape manquante ou ajustez le cycle.
                      </div>
                    )
                  }
                  return null
                })()}
                {planchesIllisibles ? (
                  <p role="alert" className="text-sm text-red-700">
                    Vos planches n&apos;ont pas pu être chargées. Rechargez la page pour réessayer.
                  </p>
                ) : allPlanches.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Aucune planche disponible.</p>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto rounded border p-2">
                    {allPlanches.map((p) => {
                      const checked = selectedPlancheIds.has(p.id)
                      const usedElsewhere = !checked && p.rotationId && p.rotationId !== id
                      return (
                        <label
                          key={p.id}
                          className="flex items-center gap-2 text-sm cursor-pointer hover:bg-slate-50 px-2 py-1 rounded"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePlanche(p.id)}
                            disabled={isSavingPlanches}
                            className="h-4 w-4"
                          />
                          <span className="font-medium">{p.nom}</span>
                          {p.ilot && <span className="text-muted-foreground text-xs">({p.ilot})</span>}
                          {usedElsewhere && (
                            <Badge variant="outline" className="text-[10px] text-amber-700 border-amber-300">
                              déjà sur {p.rotationId}
                            </Badge>
                          )}
                          <Link
                            href={`/maraichage/planches/${encodeURIComponent(p.id)}`}
                            className="ml-auto text-xs text-blue-600 hover:underline"
                            onClick={(e) => e.stopPropagation()}
                          >
                            voir
                          </Link>
                        </label>
                      )
                    })}
                  </div>
                )}
                <div className="mt-3 flex justify-end">
                  <Button
                    type="button"
                    onClick={handleSavePlanches}
                    disabled={isSavingPlanches}
                    size="sm"
                  >
                    {isSavingPlanches ? "Sauvegarde…" : "Enregistrer les planches"}
                  </Button>
                </div>
              </CardContent>
            </Card>
            </ZoneSaisie>

            {/* Actions */}
            {peutModifier ? (
            <div className="flex justify-between">
              <Button
                type="button"
                variant="destructive"
                onClick={handleDelete}
                /* Pas de bouton grisé muet : le refus vient de la route. */
                disabled={!rotationData}
              >
                <Trash2 className="h-4 w-4 mr-2" />
                Supprimer
              </Button>
              <div className="flex gap-4">
                <Link href="/maraichage/rotations">
                  <Button variant="outline" type="button">
                    Annuler
                  </Button>
                </Link>
                <Button type="submit" disabled={isSubmitting}>
                  <Save className="h-4 w-4 mr-2" />
                  {isSubmitting ? "Enregistrement..." : "Enregistrer"}
                </Button>
              </div>
            </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">
                  Les plans de rotation sont un référentiel partagé, géré par l&apos;équipe Gleba
                  {peutEcrire ? " : vous pouvez y rattacher vos planches, pas modifier le plan." : "."}
                </p>
                <Link href="/maraichage/rotations">
                  <Button variant="outline" type="button">
                    Retour
                  </Button>
                </Link>
              </div>
            )}
          </form>
        </Form>
      </main>
    </div>
  )
}
