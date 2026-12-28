"use client"

/**
 * Page edition d'une association de plantes
 */

import * as React from "react"
import Link from "next/link"
import { useRouter, useParams } from "next/navigation"
import { ArrowLeft, Heart, Save, Plus, Trash2, Loader2 } from "lucide-react"
import { useSession } from "next-auth/react"
import { useForm, useFieldArray } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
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
import { updateAssociationSchema, type UpdateAssociationInput } from "@/lib/validations/association"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"

interface Espece {
  id: string
  nom?: string | null
  familleId: string | null
}

interface Famille {
  id: string
}

interface AssociationData {
  id: string
  nom: string
  description: string | null
  notes: string | null
  type: "favorable" | "incompatible" | "neutre"
  details: {
    id: number
    especeId: string | null
    familleId: string | null
    groupe: string | null
    requise: boolean
    notes: string | null
  }[]
}

export default function EditAssociationPage() {
  const router = useRouter()
  const params = useParams()
  const { toast } = useToast()
  // Référentiel commun : écriture réservée à l'administration (routes en
  // `requireAdminApi`). Un autre compte consulte sans pouvoir enregistrer,
  // au lieu de remplir un formulaire qui finit en « Accès interdit ».
  const { data: session, status } = useSession()
  const lectureSeule = status !== "loading" && session?.user?.role !== "ADMIN"
  const [isLoading, setIsLoading] = React.useState(true)
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [especes, setEspeces] = React.useState<Espece[]>([])
  const [familles, setFamilles] = React.useState<Famille[]>([])
  const [association, setAssociation] = React.useState<AssociationData | null>(null)

  const id = params.id as string

  const form = useForm<UpdateAssociationInput>({
    resolver: zodResolver(updateAssociationSchema),
    defaultValues: {
      nom: "",
      description: null,
      notes: null,
      type: "favorable",
      details: [],
    },
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "details",
  })

  // Listes de choix : non lues, elles se disent et se relancent, sans fermer la fiche.
  const [listesNonLues, setListesNonLues] = React.useState<string[]>([])
  const lireListes = React.useCallback(() => lireListesDeChoix({
    "espèces": { url: "/api/especes?pageSize=500", recevoir: (json) => setEspeces(lignesDe<Espece>(json)) },
    "familles botaniques": { url: "/api/familles", recevoir: (json) => setFamilles(lignesDe<Famille>(json)) },
  }).then(setListesNonLues), [])

  // Charger les données
  React.useEffect(() => {
    async function loadData() {
      try {
        const [associationRes] = await Promise.all([
          fetch(`/api/associations/${id}`),
          lireListes(),
        ])

        if (!associationRes.ok) {
          throw new Error("Association non trouvee")
        }

        const associationData = await associationRes.json()
        setAssociation(associationData)

        // Mettre a jour le formulaire
        form.reset({
          nom: associationData.nom,
          description: associationData.description,
          notes: associationData.notes,
          type: associationData.type || "favorable",
          details: associationData.details.map((d: AssociationData["details"][number]) => ({
            id: d.id,
            especeId: d.especeId,
            familleId: d.familleId,
            groupe: d.groupe,
            requise: d.requise,
            notes: d.notes,
          })),
        })

      } catch {
        toast({
          variant: "destructive",
          title: "Erreur",
          description: "Impossible de charger l'association",
        })
        router.push("/maraichage/associations")
      } finally {
        setIsLoading(false)
      }
    }
    loadData()
  }, [id, form, router, toast, lireListes])

  const onSubmit = async (data: UpdateAssociationInput) => {
    setIsSubmitting(true)
    try {
      // Filtrer les details vides
      const filteredDetails = data.details?.filter(
        (d) => d.especeId || d.familleId || d.groupe
      )

      // Seuls les champs changés dans CET onglet partent : la route garde un
      // champ absent, et remplace TOUTES les lignes dès qu'elle en reçoit. Un
      // onglet resté ouvert rétablissait une espèce retirée ailleurs en ne
      // corrigeant que la description (équipe debug, D230).
      const ligne = (d: { especeId?: string | null; familleId?: string | null; groupe?: string | null; requise?: boolean | null; notes?: string | null }) =>
        ({ especeId: d.especeId || null, familleId: d.familleId || null, groupe: d.groupe || null, requise: d.requise === true, notes: d.notes || null })
      let corps: Record<string, unknown> = { ...data, details: filteredDetails }
      if (association) {
        corps = {}
        if (data.nom !== association.nom) corps.nom = data.nom
        if ((data.description || null) !== (association.description || null)) corps.description = data.description
        if ((data.notes || null) !== (association.notes || null)) corps.notes = data.notes
        if ((data.type ?? "favorable") !== (association.type || "favorable")) corps.type = data.type
        if (JSON.stringify((filteredDetails ?? []).map(ligne)) !== JSON.stringify(association.details.map(ligne))) corps.details = filteredDetails
        if (Object.keys(corps).length === 0) {
          toast({ title: "Aucune modification à enregistrer" })
          return
        }
      }

      const response = await fetch(`/api/associations/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corps),
      })

      if (!response.ok) {
        const error = await response.json()
        throw new Error(error.error || "Erreur lors de la mise à jour")
      }

      toast({
        title: "Association mise à jour",
        description: `L'association "${data.nom}" a été modifiée avec succès`,
      })
      router.push("/maraichage/associations")
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue",
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader current="maraichage" showLune />
        <PageToolbar>
          <Skeleton className="h-8 w-64" />
        </PageToolbar>
        <main className="container mx-auto px-4 py-6 max-w-3xl">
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
          <Link href="/maraichage/associations">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Retour
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <Heart className="h-6 w-6 text-pink-600" />
            <h1 className="text-xl font-bold">{lectureSeule ? "Association" : "Modifier"} : {association?.nom}</h1>
          </div>
        </div>
      </PageToolbar>

      {/* Content */}
      <main className="container mx-auto px-4 py-6 max-w-3xl">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)}>
            {lectureSeule && (
              <p role="status" className="mb-6 rounded-lg border border-pink-200 bg-pink-50 p-4 text-sm text-pink-800">
                Les associations forment un référentiel commun à toutes les exploitations, géré par
                l&apos;administration : vous pouvez le consulter, pas le modifier.
              </p>
            )}
            {/* `disabled` sur le fieldset neutralise tous les champs et boutons qu'il contient. */}
            <fieldset disabled={lectureSeule} className="space-y-6 min-w-0 border-0 p-0 m-0">
            {/* Informations générales */}
            <Card>
              <CardHeader>
                <CardTitle>Informations générales</CardTitle>
                <CardDescription>
                  Nom et description de l&apos;association
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="nom"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nom *</FormLabel>
                      <FormControl>
                        <Input placeholder="Ex: Tomates-Basilic" {...field} />
                      </FormControl>
                      <FormDescription>
                        Nom unique pour identifier cette association
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="type"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Type *</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value || "favorable"}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Sélectionner..." />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="favorable">Favorable (compagnonnage)</SelectItem>
                          <SelectItem value="incompatible">Incompatible (à éviter)</SelectItem>
                          <SelectItem value="neutre">Neutre</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormDescription>
                        Détermine si l&apos;association est favorable ou à éviter
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Description</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder="Description de l'association..."
                          {...field}
                          value={field.value || ""}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            {/* Details - Especes/Familles */}
            <Card>
              <CardHeader>
                <CardTitle>Plantes associées</CardTitle>
                <CardDescription>
                  Ajoutez les espèces ou familles qui font partie de cette association.
                  Cochez &quot;Pivot&quot; pour l&apos;espèce centrale de la règle : elle est reliée à
                  chacune des autres, qui ne sont pas reliées entre elles. Sans pivot, toutes les
                  plantes de la liste sont reliées deux à deux.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <ListesNonLues listes={{ nonLues: listesNonLues, enCours: false, reessayer: () => void lireListes() }} />
                {fields.length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    Aucune plante associée. Cliquez sur &quot;Ajouter une plante&quot; pour commencer.
                  </p>
                )}

                {fields.map((field, index) => (
                  <div key={field.id} className="flex gap-2 items-start p-3 bg-slate-50 rounded-lg">
                    <div className="flex-1 grid grid-cols-1 md:grid-cols-3 gap-2">
                      <FormField
                        control={form.control}
                        name={`details.${index}.especeId`}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs">Espèce</FormLabel>
                            <Select
                              onValueChange={(v) => field.onChange(v === "_none_" ? null : v)}
                              value={field.value || "_none_"}
                            >
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Choisir..." />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="_none_">Aucune</SelectItem>
                                {especes.map((e) => (
                                  <SelectItem key={e.id} value={e.id}>
                                    {e.nom ?? e.id}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name={`details.${index}.familleId`}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs">Famille</FormLabel>
                            <Select
                              onValueChange={(v) => field.onChange(v === "_none_" ? null : v)}
                              value={field.value || "_none_"}
                            >
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Choisir..." />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="_none_">Aucune</SelectItem>
                                {familles.map((f) => (
                                  <SelectItem key={f.id} value={f.id}>
                                    {f.id}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name={`details.${index}.groupe`}
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs">Groupe (libre)</FormLabel>
                            <FormControl>
                              <Input
                                placeholder="Ex: Liliacees"
                                {...field}
                                value={field.value || ""}
                              />
                            </FormControl>
                          </FormItem>
                        )}
                      />
                    </div>

                    <FormField
                      control={form.control}
                      name={`details.${index}.requise`}
                      render={({ field }) => (
                        <FormItem className="flex items-center gap-2 pt-6">
                          <FormControl>
                            <Checkbox
                              checked={field.value}
                              onCheckedChange={field.onChange}
                            />
                          </FormControl>
                          <FormLabel className="text-xs !mt-0">Pivot</FormLabel>
                        </FormItem>
                      )}
                    />

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="mt-6"
                      onClick={() => remove(index)}
                      aria-label="Retirer cette plante"
                    >
                      <Trash2 className="h-4 w-4 text-red-500" />
                    </Button>
                  </div>
                ))}

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    append({ especeId: null, familleId: null, groupe: null, requise: false, notes: null })
                  }
                >
                  <Plus className="h-4 w-4 mr-2" />
                  Ajouter une plante
                </Button>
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
                          placeholder="Notes complementaires..."
                          {...field}
                          value={field.value || ""}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            {/* Actions */}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => router.push("/maraichage/associations")}
              >
                Annuler
              </Button>
              <Button type="submit" disabled={isSubmitting || lectureSeule}>
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <Save className="h-4 w-4 mr-2" />
                )}
                {isSubmitting ? "Enregistrement..." : "Enregistrer"}
              </Button>
            </div>
            </fieldset>
          </form>
        </Form>
      </main>
    </div>
  )
}
