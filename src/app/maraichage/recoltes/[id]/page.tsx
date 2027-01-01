"use client"

/**
 * Page d'édition d'une récolte
 */

import { LienSuiviLot } from "@/components/blocage/LienSuiviLot"
import { jourCivilStocke } from "@/lib/jour-civil"
import * as React from "react"
import { ChampDecimalNombre } from "@/components/ui/champ-decimal"
import Link from "next/link"
import { useRouter, useParams } from "next/navigation"
import { ArrowLeft, BarChart3, Save, Trash2 } from "lucide-react"
import { useForm } from "react-hook-form"
import { format } from "date-fns"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { useToast } from "@/hooks/use-toast"
import { confirmDialog } from "@/lib/global-dialog"
import { CODE_PEREMPTION_AVANT_VENTE } from "@/lib/recolte/peremption"
import { CODE_STOCK_MIS_DE_COTE } from "@/lib/elevage/lait-indisponible"
import { lireConflitVersion, useVersionFiche } from "@/hooks/use-version-fiche"
import { EtiquettesCaisses } from "@/components/etiquettes/EtiquettesCaisses"
import { BoutonPartagerRecolte } from "@/components/avis/PartagerRecolte"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import {
  libelleUniteQuantite,
  UNITES_QUANTITE,
  type UniteQuantite,
} from "@/lib/recolte/projection"
import { usePeutEcrire, ZoneSaisie } from "@/components/exploitation/ZoneSaisie"
import { avecEtatVu, vueRecolte } from "@/lib/api/etat-vu"

interface RecolteFormData {
  date: string
  quantite: number
  /** Jour « AAAA-MM-JJ », vide sans péremption. */
  datePeremption: string
  notes: string | null
}

export default function EditRecoltePage() {
  const peutEcrire = usePeutEcrire()
  const router = useRouter()
  const params = useParams()
  const recolteId = params.id as string
  const { toast } = useToast()
  const [isLoading, setIsLoading] = React.useState(true)
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  // Un refus du serveur (récolte redatée avant la plantation, cmv2r19al) reste
  // affiché sous le formulaire : un toast passait inaperçu (cmsp5927v).
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  const [recolteInfo, setRecolteInfo] = React.useState<{
    especeId: string
    especeNom?: string
    /** null : lot d'inventaire, né d'un comptage du stock. */
    cultureId: number | null
    /** Quantité enregistrée, celle des étiquettes (pas la saisie en cours). */
    quantite: number
    /**
     * Unité FIGÉE sur la récolte à sa saisie (kg, tige, pièce, botte ; null =
     * kg). La quantité se modifie dans cette unité : « Quantité (kg) » en dur
     * faisait lire 19 tiges comme 19 kilos. Le PUT ne l'envoie pas (la route
     * ne la reçoit jamais du client) et la conserve.
     */
    unite: UniteQuantite
    /** Ce que la fiche montrait du lot, joint à sa suppression. */
    vue: string
    vendue: boolean
  } | null>(null)

  const versionFiche = useVersionFiche()
  const form = useForm<RecolteFormData>({
    defaultValues: {
      date: format(new Date(), "yyyy-MM-dd"),
      quantite: 0,
      datePeremption: "",
      notes: null,
    },
  })

  // La fiche telle que le serveur la rend : au chargement, et de nouveau quand
  // une suppression est refusée parce qu'elle a changé ailleurs.
  const montrer = React.useCallback((data: Parameters<typeof vueRecolte>[0] & Record<string, any>) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    versionFiche.retenir(data)
    setRecolteInfo({
      especeId: data.especeId,
      especeNom: data.espece?.nom ?? data.especeId,
      cultureId: data.cultureId,
      quantite: data.stockDisponibleCommercial ?? data.quantite ?? 0,
      unite:
        typeof data.unite === "string" && (UNITES_QUANTITE as readonly string[]).includes(data.unite)
          ? (data.unite as UniteQuantite)
          : "kg",
      vue: vueRecolte(data),
      vendue: data.statut === "vendu",
    })
    form.reset({
      // Jour civil de la date stockée (minuit UTC = jour saisi). La lecture
      // locale la faisait reculer d'un jour à l'ouest d'UTC (Antilles,
      // Guyane) : enregistrer la fiche sans y toucher redatait la récolte.
      date: jourCivilStocke(data.date) ?? format(new Date(), "yyyy-MM-dd"),
      quantite: data.quantite || 0,
      datePeremption: jourCivilStocke(data.datePeremption) ?? "",
      notes: data.notes || null,
    })
  }, [form, versionFiche])

  // Charger les données
  React.useEffect(() => {
    // Une réponse arrivée après qu'on a quitté cette fiche, ou relancé sa lecture, ne s'affiche pas.
    let actif = true
    fetch(`/api/recoltes/${recolteId}`)
      .then((res) => {
        if (!res.ok) throw new Error("Récolte non trouvée")
        return res.json()
      })
      .then((data) => {
        if (!actif) return
        montrer(data)
        setIsLoading(false)
      })
      .catch((error) => {
        if (!actif) return
        toast({
          variant: "destructive",
          title: "Erreur",
          description: error.message,
        })
        router.push("/maraichage/recoltes")
      })
    return () => { actif = false }
  }, [recolteId, montrer, router, toast])

  const onSubmit = async (data: RecolteFormData, event?: React.BaseSyntheticEvent, confirmations: { confirmerPeremption?: true; confirmerMisDeCote?: true } = {}): Promise<void> => {
    // QA cmv2r0qua — filet FormData, comme la saisie : la date visible dans le
    // champ gagne sur l'état du formulaire, qu'un remplissage sans onChange
    // laissait à l'ancienne valeur.
    const formulaire = event?.target instanceof HTMLFormElement ? event.target : null
    const champDate = formulaire?.elements.namedItem("date") as HTMLInputElement | null
    if (champDate?.validity?.badInput) {
      toast({
        variant: "destructive",
        title: "Date de récolte incomplète",
        description: "Saisissez jj/mm/aaaa ou utilisez le calendrier.",
      })
      return
    }
    const dateSoumise = champDate?.value.trim() || data.date
    setSubmitError(null)
    if (!dateSoumise) {
      setSubmitError("Indiquez la date de la récolte.")
      return
    }
    setIsSubmitting(true)
    try {
      const response = await fetch(`/api/recoltes/${recolteId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(versionFiche.joindre({
          ...data,
          date: new Date(dateSoumise).toISOString(),
          // La péremption se corrige avec la date : le serveur refuse une
          // récolte datée après elle, et aucun autre écran ne la modifie.
          datePeremption: data.datePeremption ? new Date(data.datePeremption).toISOString() : null,
          ...confirmations,
        })),
      })

      // Fiche modifiée ailleurs depuis son ouverture : rien n'est enregistré, la
      // saisie reste à l'écran, et l'on choisit d'insister ou de recharger.
      const conflit = await lireConflitVersion(response)
      if (conflit) {
        if (await confirmDialog(`${conflit.message} Enregistrer quand même vos valeurs à la place de celles enregistrées entre-temps ? Sinon, annulez puis rechargez la page pour voir la fiche à jour.`)) {
          versionFiche.adopter(conflit.versionActuelle)
          // La date contrôlée plus haut repart telle quelle : le renvoi n'a plus
          // l'événement du formulaire pour la relire.
          return await onSubmit({ ...data, date: dateSoumise }, undefined, confirmations)
        }
        setSubmitError("Récolte modifiée ailleurs : rien n'a été enregistré. Rechargez la page pour voir la fiche à jour.")
        return
      }

      if (!response.ok) {
        const error = await response.json().catch(() => null)
        // Péremption ramenée avant la vente du lot : la vente reste, la correction se confirme en la voyant.
        if (response.status === 409 && error?.code === CODE_PEREMPTION_AVANT_VENTE && !confirmations.confirmerPeremption) {
          if (await confirmDialog(String(error.error), { title: "Péremption avant la vente", confirmLabel: "Confirmer cette date", cancelLabel: "Revoir la date", variant: "warning" })) {
            return await onSubmit({ ...data, date: dateSoumise }, undefined, { ...confirmations, confirmerPeremption: true })
          }
          setSubmitError("Date de péremption non modifiée : elle placerait la vente de ce lot après sa date limite.")
          return
        }
        // Une part du lot attend une commande que cette correction ne lui laisse plus : on choisit en le sachant.
        if (response.status === 422 && error?.code === CODE_STOCK_MIS_DE_COTE && !confirmations.confirmerMisDeCote) {
          if (await confirmDialog(String(error.error), { title: "Mis de côté pour une commande", confirmLabel: "Corriger quand même", cancelLabel: "Revoir la saisie", variant: "warning" })) {
            return await onSubmit({ ...data, date: dateSoumise }, undefined, { ...confirmations, confirmerMisDeCote: true })
          }
          setSubmitError("Rien n’a été enregistré : une commande compte encore sur ce lot.")
          return
        }
        const message = error?.error || "Erreur lors de la mise à jour"
        setSubmitError(message)
        throw new Error(message)
      }

      const rendu = await response.json().catch(() => null)
      const clients: string[] = Array.isArray(rendu?.caissesARefaire) ? rendu.caissesARefaire : []
      toast({
        title: "Récolte modifiée",
        description: clients.length > 1
          ? `Caisses à refaire pour ${clients.join(", ")} : ces commandes sont repassées « à préparer ».`
          : clients.length ? `Caisse à refaire pour ${clients[0]} : la commande est repassée « à préparer ».` : undefined,
      })
      router.push("/maraichage/recoltes")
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

  const handleDelete = async () => {
    if (!recolteInfo) return
    if (!(await confirmDialog(recolteInfo.vendue ? "Supprimer cette récolte et sa vente ? La recette correspondante est retirée de vos comptes." : "Supprimer cette récolte ?"))) return

    try {
      const response = await fetch(avecEtatVu(`/api/recoltes/${recolteId}`, recolteInfo.vue), {
        method: "DELETE",
      })

      if (response.status === 409) {
        // Corrigée ou vendue ailleurs depuis l'ouverture de la fiche : elle est
        // relue ici, sans quoi chaque nouvel essai repartait de l'ancienne
        // empreinte et butait sur le même refus.
        const refus = await response.json().catch(() => null)
        const relue = await fetch(`/api/recoltes/${recolteId}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
        if (relue) montrer(relue)
        toast({
          variant: "destructive",
          title: "Suppression refusée",
          description: relue
            ? "Cette récolte a changé depuis l’ouverture de sa fiche : rien n’a été supprimé. La fiche vient d’être relue, vérifiez-la puis recommencez."
            : refus?.error || "Cette récolte a changé : rechargez la page avant de recommencer.",
          duration: 15_000,
        })
        return
      }
      if (!response.ok) {
        const error = await response.json().catch(() => null)
        throw new Error(error?.error || "Erreur lors de la suppression")
      }

      toast({
        title: "Récolte supprimée",
      })
      router.push("/maraichage/recoltes")
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: error instanceof Error ? error.message : "Erreur inconnue",
      })
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50">
        <AppHeader current="maraichage" showLune />
        <PageToolbar>
          <Skeleton className="h-8 w-64" />
        </PageToolbar>
        <main className="container mx-auto px-4 py-6 max-w-md">
          <Skeleton className="h-64 w-full" />
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      {/* Header */}
      <AppHeader current="maraichage" showLune />
      <PageToolbar>
        <div className="flex items-center gap-4">
          <Link href="/maraichage/recoltes">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Retour
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <BarChart3 className="h-6 w-6 text-blue-600" />
            <h1 className="text-xl font-bold">{peutEcrire ? "Modifier récolte" : "Récolte"} #{recolteId}</h1>
          </div>
        </div>
        {peutEcrire && <Button variant="destructive" size="sm" onClick={handleDelete}>
          <Trash2 className="h-4 w-4 mr-2" />
          Supprimer
        </Button>}
      </PageToolbar>

      {/* Form */}
      <main className="container mx-auto px-4 py-6 max-w-md">
        <div className="mb-4 flex flex-wrap justify-end gap-2">
          {recolteInfo && (
            <EtiquettesCaisses
              api={`/api/recoltes/${recolteId}`}
              quantite={recolteInfo.quantite}
              nom={recolteInfo.especeNom ?? recolteInfo.especeId}
              className="min-h-10"
            />
          )}
          <BoutonPartagerRecolte recolteId={Number(recolteId)} />
          <LienSuiviLot type="recolte" id={recolteId} nom={recolteInfo?.especeNom ?? "de récolte"}>Suivi et blocage du lot</LienSuiviLot>
        </div>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} onChange={() => setSubmitError(null)} className="space-y-6">
            <ZoneSaisie espace="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Détails de la récolte</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {recolteInfo && (
                  <div className="p-3 bg-muted rounded-md space-y-1">
                    <p className="text-sm">
                      <span className="text-muted-foreground">Espèce:</span>{" "}
                      <span className="font-medium">{recolteInfo.especeNom ?? recolteInfo.especeId}</span>
                    </p>
                    <p className="text-sm">
                      <span className="text-muted-foreground">Culture:</span>{" "}
                      <span className="font-medium">
                        {recolteInfo.cultureId != null ? `#${recolteInfo.cultureId}` : "aucune (lot né d'un comptage du stock)"}
                      </span>
                    </p>
                  </div>
                )}

                <FormField
                  control={form.control}
                  name="date"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Date</FormLabel>
                      <FormControl>
                        {/* QA cmv2r0qua — resynchronisation au blur : la date
                            affichée est celle enregistrée (filet relu à l'envoi). */}
                        <Input
                          type="date"
                          {...field}
                          onBlur={(e) => {
                            field.onBlur()
                            const valeur = e.currentTarget.value
                            if (valeur && valeur !== field.value) field.onChange(valeur)
                          }}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="datePeremption"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Péremption (facultative)</FormLabel>
                      <FormControl>
                        <Input type="date" min={form.watch("date") || undefined} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="quantite"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Quantité ({libelleUniteQuantite(recolteInfo?.unite ?? "kg")})</FormLabel>
                      <FormControl>
                        {/* D393 — « 2,50 » accepté quelle que soit la langue du navigateur. */}
                        <ChampDecimalNombre
                          name={field.name}
                          ref={field.ref}
                          onBlur={field.onBlur}
                          value={field.value}
                          onNombre={(n) => field.onChange(n ?? 0)}
                        />
                      </FormControl>
                      {recolteInfo && (
                        <p className="text-xs text-muted-foreground" data-testid="modifier-recolte-unite">
                          Unité figée à la saisie de la récolte : {libelleUniteQuantite(recolteInfo.unite)}.
                          Changer l&apos;unité de l&apos;espèce ne modifie pas les récoltes déjà saisies.
                        </p>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="notes"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Notes</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder="Notes..."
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

            </ZoneSaisie>

            {submitError && (
              <p role="alert" className="text-sm text-red-600">{submitError}</p>
            )}

            <div className="flex justify-end gap-4">
              <Link href="/maraichage/recoltes">
                <Button type="button" variant="outline">{peutEcrire ? "Annuler" : "Retour"}</Button>
              </Link>
              {peutEcrire && <Button type="submit" disabled={isSubmitting}>
                <Save className="h-4 w-4 mr-2" />
                {isSubmitting ? "Enregistrement..." : "Enregistrer"}
              </Button>}
            </div>
          </form>
        </Form>
      </main>
    </div>
  )
}
