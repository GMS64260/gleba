"use client"

/**
 * Page de création d'une nouvelle espece
 */

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, Leaf, Save } from "lucide-react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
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
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useToast } from "@/hooks/use-toast"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import { createEspeceSchema, ESPECE_TYPES, type CreateEspeceInput } from "@/lib/validations"
// Ticket FB-E33FAA (2026-08-18) : cet écran énumérait ESPECE_TYPES (sept
// valeurs) mais les labellisait avec une carte LOCALE de six entrées. `ornement`
// n'y figurant pas, le menu déroulant rendait une option VIDE — sélectionnable,
// sans un mot pour dire ce qu'elle crée. Les libellés viennent désormais du
// référentiel (`libelleTypeEspece`), et chaque option porte l'effet du type.
import { uniteQuantiteRecolte } from "@/lib/recolte/projection"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import {
  ESPECE_TYPE_DESCRIPTIONS,
  UNITE_RENDEMENT,
  UNITE_RENDEMENT_DESCRIPTIONS,
  UNITE_RENDEMENT_LABELS,
  libelleTypeEspece,
  uniteRendementParType,
} from "@/lib/validations/espece"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { ReperesFumureChamps } from "@/components/especes/ReperesFumureChamps"

export default function NewEspecePage() {
  const router = useRouter()
  const { toast } = useToast()
  const [familles, setFamilles] = React.useState<{ id: string }[]>([])
  const [isSubmitting, setIsSubmitting] = React.useState(false)

  const form = useForm<CreateEspeceInput>({
    resolver: zodResolver(createEspeceSchema),
    defaultValues: {
      id: "",
      type: "legume",
      familleId: null,
      nomLatin: null,
      rendement: null,
      vivace: false,
      besoinN: null,
      besoinP: null,
      besoinK: null,
      besoinEau: null,
      besoinNKgHa: null,
      besoinP2o5KgHa: null,
      besoinK2oKgHa: null,
      besoinRendementRef: null,
      aPlanifier: true,
      couleur: null,
      description: null,
      etalement: null,
      densite: null,
    },
  })

  // Le type affiché dans la liste arrive par l'adresse (« Ajouter » depuis Fleurs) :
  // non lu, la nouvelle fleur naissait légume, en kg/m².
  React.useEffect(() => {
    const type = new URLSearchParams(window.location.search).get("type")
    const connu = ESPECE_TYPES.find((t) => t === type)
    if (connu) form.setValue("type", connu)
  }, [form])

  // Type courant : pilote l'unité de rendement affichée ET enregistrée.
  const typeChoisi = form.watch("type")
  // L'unité de rendement est un CHOIX, le type n'en donne que le défaut. Une
  // fleur coupée se compte en tiges/m², un radis en bottes/m², une salade à la
  // pièce : le kilo était la seule unité possible jusqu'au 2026-08-20, ce qui
  // rendait la planification inutilisable pour ces productions.
  const uniteChoisie = form.watch("uniteRendement")
  const uniteEffective = uniteChoisie ?? uniteRendementParType(typeChoisi)

  const listes = useListesDeChoix(React.useCallback(() => lireListesDeChoix({
    "familles botaniques": { url: "/api/familles", recevoir: (json) => setFamilles(lignesDe<{ id: string }>(json)) },
  }), []))

  const onSubmit = async (data: CreateEspeceInput) => {
    setIsSubmitting(true)
    try {
      // L’unité est DÉRIVÉE du type au moment de l’envoi, jamais tenue dans un
      // état parallèle : rien à resynchroniser, donc rien à désynchroniser.
      // Sans ce champ, la colonne `unite_rendement` (NOT NULL, défaut kg_m2)
      // recevait kg/m² pour un arbre fruitier comme pour un engrais vert, et le
      // référentiel réaffichait ensuite ce rendement sous une unité fausse.
      const response = await fetch("/api/especes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...data,
          // Le choix explicite prime ; sans choix, le défaut du type.
          uniteRendement: data.uniteRendement ?? uniteRendementParType(data.type),
        }),
      })

      if (!response.ok) {
        const error = await response.json()
        throw new Error(error.error || "Erreur lors de la création")
      }

      toast({
        title: "Espèce créée",
        description: `L'espèce "${data.id}" a été créée avec succès`,
      })
      router.push("/maraichage/especes")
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
      {/* Header */}
      <AppHeader current="maraichage" showLune />
      <PageToolbar>
        <div className="flex items-center gap-4">
          <Link href="/maraichage/especes">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Retour
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <Leaf className="h-6 w-6 text-emerald-600" />
            <h1 className="text-xl font-bold">Nouvelle espèce</h1>
          </div>
        </div>
      </PageToolbar>

      {/* Form */}
      <main className="container mx-auto px-4 py-6 max-w-2xl">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Informations générales</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  control={form.control}
                  name="id"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nom de l&apos;espèce *</FormLabel>
                      <FormControl>
                        <Input placeholder="Ex: Tomate" {...field} />
                      </FormControl>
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
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Sélectionner un type" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {/*
                            Un seul libellé par option, et rien de plus : le
                            SelectItem de shadcn enveloppe TOUS ses enfants dans
                            `SelectPrimitive.ItemText`, que Radix reporte dans le
                            déclencheur. Une description en second ligne ici se
                            retrouverait donc affichée dans le champ fermé. Elle
                            vit sous le champ, pour le type sélectionné.
                          */}
                          {ESPECE_TYPES.map((type) => (
                            <SelectItem key={type} value={type}>
                              {libelleTypeEspece(type)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {/*
                        Le type n'est pas une étiquette : il décide de l'écran qui
                        listera l'espèce, de l'unité de son rendement, de sa
                        présence dans les stocks de maraîchage et de sa catégorie
                        boutique. D'où une liste fermée — et d'où l'obligation de
                        le DIRE, avec l'endroit où demander un type manquant
                        (même règle que le ticket FB-2DX9QI, qui avait vu
                        l'assistant refuser une fonction sans jamais nommer
                        /communaute).
                      */}
                      <FormDescription>
                        <span className="block font-medium text-slate-700">
                          {ESPECE_TYPE_DESCRIPTIONS[typeChoisi]}
                        </span>
                        Cette liste est fermée : chaque type pilote l&apos;écran où
                        l&apos;espèce apparaît, l&apos;unité de son rendement et ses stocks.
                        Il manque un type à votre production ?{" "}
                        <Link href="/communaute?tab=propositions" className="underline">
                          demandez-le à la communauté
                        </Link>
                        {" "}— en attendant, choisissez le type dont la conduite est la plus
                        proche et précisez votre usage dans les notes.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <ListesNonLues listes={listes} suite="La famille se choisit aussi plus tard, sur la fiche." />
                <FormField
                  control={form.control}
                  name="familleId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Famille botanique</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value || undefined}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Sélectionner une famille" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {familles.map((f) => (
                            <SelectItem key={f.id} value={f.id}>
                              {f.id}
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
                  name="nomLatin"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nom latin</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Ex: Solanum lycopersicum"
                          {...field}
                          value={field.value || ""}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="flex gap-4">
                  <FormField
                    control={form.control}
                    name="vivace"
                    render={({ field }) => (
                      <FormItem className="flex items-center gap-2">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                        <FormLabel className="!mt-0">Vivace</FormLabel>
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="aPlanifier"
                    render={({ field }) => (
                      <FormItem className="flex items-center gap-2">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                        <FormLabel className="!mt-0">À planifier</FormLabel>
                      </FormItem>
                    )}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Caractéristiques agronomiques</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
                  <FormField
                    control={form.control}
                    name="rendement"
                    render={({ field }) => (
                      <FormItem>
                        {/*
                          L'unité n'est plus écrite en dur — elle étiquetait
                          « kg/m² » les rendements par arbre et les biomasses en
                          t/ha (mensonge d'étiquette de QA cmsqlu3os) — et n'est
                          plus déduite du seul type : elle se choisit dans le
                          menu voisin. C'est cette unité qui part en base.
                        */}
                        <FormLabel>
                          Rendement ({UNITE_RENDEMENT_LABELS[uniteEffective]})
                        </FormLabel>
                        <FormControl>
                          <ChampNombre
                            step="any"
                            placeholder="Ex: 5"
                            {...field}
                            value={field.value ?? ""}
                            onChange={(e) =>
                              field.onChange(
                                e.target.value ? parseFloat(e.target.value) : null
                              )
                            }
                          />
                        </FormControl>
                        <FormDescription>
                          {UNITE_RENDEMENT_DESCRIPTIONS[uniteEffective]}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="uniteRendement"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Unité</FormLabel>
                        <Select
                          onValueChange={field.onChange}
                          value={field.value ?? uniteEffective}
                        >
                          <FormControl>
                            <SelectTrigger className="sm:w-[150px]">
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {UNITE_RENDEMENT.map((unite) => (
                              <SelectItem key={unite} value={unite}>
                                {UNITE_RENDEMENT_LABELS[unite]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormDescription>
                          {uniteQuantiteRecolte(uniteEffective) === "kg"
                            ? "Kilos, tiges, pièces ou bottes."
                            : "Les totaux en kilos (récoltes attendues, graphique mensuel) n'additionnent pas cette unité."}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="etalement"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Étalement à maturité (m)</FormLabel>
                        <FormControl>
                          <ChampNombre
                            step="0.05"
                            placeholder="Ex: 0.6"
                            {...field}
                            value={field.value ?? ""}
                            onChange={(e) =>
                              field.onChange(
                                e.target.value ? parseFloat(e.target.value) : null
                              )
                            }
                          />
                        </FormControl>
                        <FormDescription>
                          Diamètre occupé par une plante adulte — dessinée à l&apos;échelle sur le plan 2D
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="densite"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Densité (plants/m²)</FormLabel>
                        <FormControl>
                          <ChampNombre
                            step="0.1"
                            placeholder="Ex: 4"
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

                <div className="grid grid-cols-4 gap-4">
                  <FormField
                    control={form.control}
                    name="besoinN"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Besoin N (1-5)</FormLabel>
                        <FormControl>
                          <ChampNombre entier
                            min="1"
                            max="5"
                            {...field}
                            value={field.value ?? ""}
                            onChange={(e) =>
                              field.onChange(
                                e.target.value ? parseInt(e.target.value) : null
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
                    name="besoinP"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Besoin P (1-5)</FormLabel>
                        <FormControl>
                          <ChampNombre entier
                            min="1"
                            max="5"
                            {...field}
                            value={field.value ?? ""}
                            onChange={(e) =>
                              field.onChange(
                                e.target.value ? parseInt(e.target.value) : null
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
                    name="besoinK"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Besoin K (1-5)</FormLabel>
                        <FormControl>
                          <ChampNombre entier
                            min="1"
                            max="5"
                            {...field}
                            value={field.value ?? ""}
                            onChange={(e) =>
                              field.onChange(
                                e.target.value ? parseInt(e.target.value) : null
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
                    name="besoinEau"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Besoin eau (1-5)</FormLabel>
                        <FormControl>
                          <ChampNombre entier
                            min="1"
                            max="5"
                            {...field}
                            value={field.value ?? ""}
                            onChange={(e) =>
                              field.onChange(
                                e.target.value ? parseInt(e.target.value) : null
                              )
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <ReperesFumureChamps control={form.control} />

                <FormField
                  control={form.control}
                  name="couleur"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Couleur (hex)</FormLabel>
                      <FormControl>
                        <div className="flex gap-2">
                          <Input
                            type="color"
                            className="w-12 h-10 p-1"
                            value={field.value || "#22c55e"}
                            onChange={(e) => field.onChange(e.target.value)}
                          />
                          <Input
                            placeholder="#22c55e"
                            {...field}
                            value={field.value || ""}
                          />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Notes</CardTitle>
              </CardHeader>
              <CardContent>
                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormControl>
                        <Textarea
                          placeholder="Notes, conseils de culture..."
                          rows={4}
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
              <Link href="/maraichage/especes">
                {/* Sans type, ce bouton serait celui de la touche Entrée : la saisie serait perdue. */}
                <Button type="button" variant="outline">Annuler</Button>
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
