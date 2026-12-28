"use client"

/**
 * Page de création d'une nouvelle planche
 */

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, LayoutGrid, Save } from "lucide-react"
import { useForm } from "react-hook-form"
import { useSettings } from "@/hooks/use-settings"
import { zodResolver } from "@hookform/resolvers/zod"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Combobox } from "@/components/ui/combobox"
import { Textarea } from "@/components/ui/textarea"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useToast } from "@/hooks/use-toast"
import { createPlancheSchema, type CreatePlancheInput } from "@/lib/validations"
import { comparerTexte } from "@/lib/recherche/texte"
import { TYPES_PLANCHE, TYPES_IRRIGATION, PRESETS_DIMENSIONS_PLANCHE } from "@/lib/assistant-helpers"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { parcelleParDefautPlanche } from "@/lib/planches/parcelle-par-defaut"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { formatNombre } from "@/lib/format-utils"

// Sentinelle Radix : un SelectItem ne peut pas porter une valeur vide.
const AUCUNE_PARCELLE = "__aucune__"

export default function NewPlanchePage() {
  const router = useRouter()
  const { toast } = useToast()
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [ilotOptions, setIlotOptions] = React.useState<{value: string, label: string}[]>([])
  // `null` tant que la liste n'est pas lue (ou illisible) : ne pas annoncer « aucune parcelle ».
  const [parcelles, setParcelles] = React.useState<{id: string, nom: string, usage: string | null, couches?: string[]}[] | null>(null)

  const form = useForm<CreatePlancheInput>({
    resolver: zodResolver(createPlancheSchema),
    defaultValues: {
      nom: "",
      largeur: 0.8,
      longueur: 10,
      ilot: null,
      notes: null,
      type: null,
      irrigation: null,
      typeSol: null,
      retentionEau: null,
      parcelleGeoId: null,
    },
  })

  const listes = useListesDeChoix(React.useCallback(() => lireListesDeChoix({
    "îlots": {
      url: "/api/planches?pageSize=500",
      recevoir: (json) => {
        const unique = [...new Set(lignesDe<{ ilot?: string | null }>(json).map((p) => p.ilot).filter(Boolean))] as string[]
        setIlotOptions(unique.sort(comparerTexte).map(v => ({ value: v, label: v })))
      },
    },
    "parcelles": {
      url: "/api/carte",
      recevoir: (json) => {
        const liste = lignesDe<{ id: string; nom: string; usage: string | null; couches?: string[] }>(json)
        setParcelles(liste)
        // La seule parcelle possible est déjà choisie : laissée vide, la planche
        // restait hors de la parcelle sans que rien ne le dise.
        if (!form.getFieldState('parcelleGeoId').isDirty) form.setValue('parcelleGeoId', parcelleParDefautPlanche(liste))
      },
    },
  }), [form]))

  // Dimensions par défaut de Paramètres > Plan du jardin, comme l'ajout depuis
  // le plan : la liste partait toujours de 0,8 × 10 m. Les réglages se lisent
  // après le montage ; une dimension déjà saisie n'est pas remplacée.
  const reglagesPlan = useSettings()
  React.useEffect(() => {
    if (!form.getFieldState('largeur').isDirty) form.setValue('largeur', reglagesPlan.defaultPlancheLargeur)
    if (!form.getFieldState('longueur').isDirty) form.setValue('longueur', reglagesPlan.defaultPlancheLongueur)
  }, [form, reglagesPlan.defaultPlancheLargeur, reglagesPlan.defaultPlancheLongueur])

  // Suggérer un nom automatique basé sur le nombre de planches existantes
  React.useEffect(() => {
    async function fetchPlancheCount() {
      try {
        const res = await fetch('/api/planches?pageSize=1')
        if (res.ok) {
          const data = await res.json()
          const count = data.total || 0
          // Ne remplir que si le champ est encore vide
          if (!form.getValues('nom')) {
            form.setValue('nom', `Planche ${count + 1}`)
          }
        }
      } catch (e) {
        console.error('Error fetching planche count:', e)
      }
    }
    fetchPlancheCount()
  }, [form])

  // Appliquer un preset de dimensions
  const applyPreset = (preset: typeof PRESETS_DIMENSIONS_PLANCHE[number]) => {
    // Choix de l'exploitant : les réglages lus ensuite ne le remplacent pas.
    form.setValue('largeur', preset.largeur, { shouldDirty: true })
    form.setValue('longueur', preset.longueur, { shouldDirty: true })
  }

  const largeur = form.watch("largeur")
  const longueur = form.watch("longueur")
  const surface = (largeur || 0) * (longueur || 0)

  const onSubmit = async (data: CreatePlancheInput) => {
    setIsSubmitting(true)
    try {
      const response = await fetch("/api/planches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...data,
          surface: (data.largeur || 0) * (data.longueur || 0),
        }),
      })

      if (!response.ok) {
        const error = await response.json()
        throw new Error(error.error || "Erreur lors de la création")
      }

      toast({
        title: "Planche créée",
        description: `La planche "${data.nom}" a été créée avec succès`,
      })
      router.push("/maraichage/planches")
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

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      <AppHeader current="maraichage" showLune />
      <PageToolbar>
        <div className="flex items-center gap-4">
          <Link href="/maraichage/planches">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Retour
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <LayoutGrid className="h-6 w-6 text-amber-600" />
            <h1 className="text-xl font-bold">Nouvelle planche</h1>
          </div>
        </div>
      </PageToolbar>

      {/* Form */}
      <main className="container mx-auto px-4 py-6 max-w-xl">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Identification</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="nom"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nom de la planche *</FormLabel>
                      <FormControl>
                        <Input placeholder="Ex: P01, A-1, Nord-1..." {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="ilot"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Îlot / Zone</FormLabel>
                      <FormControl>
                        <Combobox
                          value={field.value || ""}
                          onValueChange={(v) => field.onChange(v || null)}
                          options={ilotOptions}
                          placeholder="Ex: Nord, Serre, Jardin..."
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <ListesNonLues listes={listes} suite="La planche peut être créée ; sa parcelle se choisira ensuite sur sa fiche." />
                {parcelles?.length === 0 && (
                  <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                    Aucune parcelle enregistrée : la météo et l&apos;arrosage ne pourront pas suivre cette planche.{" "}
                    <Link href="/parcelles" className="font-medium underline underline-offset-2">Créer une parcelle</Link>
                  </p>
                )}

                {parcelles && parcelles.length > 0 && (
                  <FormField
                    control={form.control}
                    name="parcelleGeoId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Parcelle</FormLabel>
                        <Select
                          value={field.value || AUCUNE_PARCELLE}
                          onValueChange={(value) => field.onChange(value === AUCUNE_PARCELLE ? null : value)}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Aucune parcelle" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value={AUCUNE_PARCELLE}>Aucune parcelle</SelectItem>
                            {parcelles.map((p) => (
                              <SelectItem key={p.id} value={p.id}>
                                {p.nom}{p.usage ? ` (${p.usage})` : ''}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Dimensions</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Presets de dimensions */}
                <div className="space-y-2">
                  <div className="text-sm font-medium">Dimensions rapides</div>
                  <div className="flex flex-wrap gap-2">
                    {PRESETS_DIMENSIONS_PLANCHE.map((preset) => (
                      <Button
                        key={preset.label}
                        type="button"
                        variant={
                          form.watch('largeur') === preset.largeur && form.watch('longueur') === preset.longueur
                            ? 'default'
                            : 'outline'
                        }
                        size="sm"
                        onClick={() => applyPreset(preset)}
                      >
                        {preset.label}
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="largeur"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Largeur (m)</FormLabel>
                        <FormControl>
                          <ChampNombre
                            step="any"
                            min="0"
                            {...field}
                            value={field.value ?? ""}
                            onChange={(e) =>
                              field.onChange(
                                e.target.value ? parseFloat(e.target.value) : null
                              )
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="longueur"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Longueur (m)</FormLabel>
                        <FormControl>
                          <ChampNombre
                            step="any"
                            min="0"
                            {...field}
                            value={field.value ?? ""}
                            onChange={(e) =>
                              field.onChange(
                                e.target.value ? parseFloat(e.target.value) : null
                              )
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="p-4 bg-slate-100 rounded-lg text-center">
                  <div className="text-sm text-muted-foreground">Surface calculée</div>
                  <div className="text-2xl font-bold">{formatNombre(surface, 1)} m²</div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Infrastructure</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="type"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Type</FormLabel>
                        <Select
                          value={field.value || ""}
                          onValueChange={(value) => field.onChange(value || null)}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Sélectionner..." />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {TYPES_PLANCHE.map((t) => (
                              <SelectItem key={t.value} value={t.value}>
                                {t.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="irrigation"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Irrigation</FormLabel>
                        <Select
                          value={field.value || ""}
                          onValueChange={(value) => field.onChange(value || null)}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Sélectionner..." />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {TYPES_IRRIGATION.map((t) => (
                              <SelectItem key={t.value} value={t.value}>
                                {t.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Qualité du sol</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="typeSol"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Type de sol</FormLabel>
                        <Select
                          value={field.value || ""}
                          onValueChange={(value) => {
                            field.onChange(value || null)
                            form.setValue("retentionEau", null)
                          }}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Non renseigné" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="Argileux">Argileux (lourd)</SelectItem>
                            <SelectItem value="Limoneux">Limoneux (équilibré)</SelectItem>
                            <SelectItem value="Sableux">Sableux (léger)</SelectItem>
                            <SelectItem value="Mixte">Mixte</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="retentionEau"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Rétention eau</FormLabel>
                        <Select
                          value={field.value || ""}
                          onValueChange={(value) => field.onChange(value || null)}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Non renseigné" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="Faible">Faible (arroser+)</SelectItem>
                            <SelectItem value="Moyenne">Moyenne</SelectItem>
                            <SelectItem value="Élevée">Élevée (arroser-)</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Sol sableux (léger) = arrosage fréquent. Sol argileux (lourd) = arrosage espacé.
                </p>
              </CardContent>
            </Card>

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
                          placeholder="Notes sur cette planche..."
                          rows={3}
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

            <div className="flex justify-end gap-4">
              <Link href="/maraichage/planches">
                <Button variant="outline">Annuler</Button>
              </Link>
              <Button type="submit" disabled={isSubmitting}>
                <Save className="h-4 w-4 mr-2" />
                {isSubmitting ? "Enregistrement..." : "Enregistrer"}
              </Button>
            </div>
          </form>
        </Form>
      </main>
    </div>
  )
}
