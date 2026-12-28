"use client"

/**
 * Page creation d'une nouvelle Rotation
 */

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, RefreshCw, Save, Plus, Trash2 } from "lucide-react"
import { useForm, useFieldArray } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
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
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { nomAffichableItpAvecFenetre } from "@/lib/itp-label"
import { createRotationSchema, type CreateRotationInput } from "@/lib/validations"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import { renumeroterEtapes } from "@/lib/rotations/numerotation"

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

export default function NewRotationPage() {
  const router = useRouter()
  const { toast } = useToast()
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  const [itps, setItps] = React.useState<ITP[]>([])

  const listes = useListesDeChoix(React.useCallback(() => lireListesDeChoix({
    "itinéraires techniques": { url: "/api/itps?pageSize=1000&applicable=1&sortBy=confiance", recevoir: (json) => setItps(lignesDe<ITP>(json)) },
  }), []))

  const form = useForm<CreateRotationInput>({
    resolver: zodResolver(createRotationSchema),
    defaultValues: {
      // Bug #1 — active: false par défaut. Le superRefine refusera une
      // rotation Active sans plan complet, et l'utilisateur active ensuite
      // une fois les étapes saisies.
      id: "",
      active: false,
      nbAnnees: null,
      notes: null,
      details: [{ annee: 1, itpId: null }],
    },
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "details",
  })

  const onSubmit = async (data: CreateRotationInput) => {
    setIsSubmitting(true)
    setSubmitError(null)
    try {
      const response = await fetch("/api/rotations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Étapes numérotées par leur rang, comme l'écran les affiche : après un
        // retrait, la ligne gardait son ancienne année ([2, 3, 3]).
        body: JSON.stringify({ ...data, details: renumeroterEtapes(data.details ?? []) }),
      })

      if (!response.ok) {
        const error = await response.json()
        const fieldErrors = error?.details?.fieldErrors as Record<string, string[]> | undefined
        const messages = fieldErrors
          ? Object.values(fieldErrors).flat().join(" · ")
          : error.error
        // QA cmsp5fzf8 — un refus (403 sur ce référentiel partagé) n'apparaissait
        // que dans un toast éphémère : la création semblait avoir fonctionné.
        const message =
          response.status === 403
            ? "Les plans de rotation sont un référentiel partagé entre tous les comptes : leur création est réservée à l'équipe Gleba. Écrivez-nous pour ajouter un plan."
            : messages || "Erreur lors de la création"
        setSubmitError(message)
        throw new Error(message)
      }

      toast({
        title: "Rotation créée",
        description: `La rotation "${data.id}" a été créée avec succès`,
      })
      router.push("/maraichage/rotations")
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur lors de la création",
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const addYear = () => {
    const nextYear = fields.length + 1
    append({ annee: nextYear, itpId: null })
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
            <h1 className="text-xl font-bold">Nouvelle rotation</h1>
          </div>
        </div>
      </PageToolbar>

      {/* Content */}
      <main className="container mx-auto px-4 py-6 max-w-3xl">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} onChange={() => setSubmitError(null)} className="space-y-6">
            {/* Identification */}
            <Card>
              <CardHeader>
                <CardTitle>Identification</CardTitle>
                <CardDescription>Nom et état de la rotation</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="id"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nom de la rotation *</FormLabel>
                      <FormControl>
                        <Input placeholder="Ex: Rotation-A, Solanacees-4ans" {...field} />
                      </FormControl>
                      <FormDescription>
                        Identifiant unique de la rotation
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="active"
                  render={({ field }) => {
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
                              : "Plan incomplet : ajoutez au moins une étape avec un ITP avant d'activer"}
                          </FormDescription>
                        </div>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={(checked) => {
                              if (checked && !peutActiver) {
                                toast({
                                  variant: "destructive",
                                  title: "Plan incomplet",
                                  description:
                                    "Ajoutez au moins une étape avec un ITP avant d'activer la rotation.",
                                })
                                return
                              }
                              field.onChange(checked)
                            }}
                            disabled={!peutActiver && !field.value}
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
                  Définissez l&apos;ITP pour chaque année du cycle
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <ListesNonLues listes={listes} suite="" />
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
                    {fields.length > 1 && (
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

                <Button
                  type="button"
                  variant="outline"
                  onClick={addYear}
                  className="w-full"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  Ajouter une année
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

            {/* Actions */}
            <div className="flex justify-end gap-4">
              <Link href="/maraichage/rotations">
                <Button variant="outline" type="button">
                  Annuler
                </Button>
              </Link>
              {submitError && (
                <p role="alert" className="mr-auto text-sm text-red-600">{submitError}</p>
              )}
              <Button type="submit" disabled={isSubmitting}>
                <Save className="h-4 w-4 mr-2" />
                {isSubmitting ? "Creation..." : "Créer la rotation"}
              </Button>
            </div>
          </form>
        </Form>
      </main>
    </div>
  )
}
