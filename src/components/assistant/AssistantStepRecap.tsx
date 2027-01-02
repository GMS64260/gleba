"use client"

/**
 * Etape 4 : Recapitulatif et creation
 * - Resume des choix (planche, culture, dates, quantites)
 * - Alertes (stock, associations, irrigation)
 * - Creation de la planche et culture via API
 */

import { besoinSemisDirectGrammes } from "@/lib/semences/calcul"
import * as React from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertTriangle,
  Calendar,
  Check,
  Grid3X3,
  Heart,
  Leaf,
  LayoutGrid,
  Loader2,
  Sprout,
} from "lucide-react"
import { format } from "date-fns"
import { fr } from "date-fns/locale"
import { necesiteIrrigation } from "@/lib/assistant-helpers"
import { corpsCultureSemer, libelleDonneesManquantes, plantsSemer } from "./corps-culture-semer"
import type { AssistantState } from "./AssistantDialog"
import { verifierStock, type VerificationStock } from "./stock-assistant"
import { manqueSemis } from "@/lib/semences/manque-semis"
import { AlerteManqueSemis } from "@/components/semences/AlerteManqueSemis"
import { libelleStockEstime } from "@/lib/semences/stock-effectif"
import { accorderGraines } from "@/lib/stocks/affichage-stock-variete"
import { useToast } from "@/hooks/use-toast"
import { envoiIncertain } from '@/lib/creation-cliente'
import { nomAffichableItp } from "@/lib/itp-label"
import { avertissementsReponse } from "@/lib/cultures/avertissements-reponse"
import { confirmDialog } from "@/lib/global-dialog"
import { formatNombre } from "@/lib/format-utils"
import { DEJA_ENREGISTRE, ENTETE_CREATION_EN_COURS } from "@/lib/creation-cliente"

interface AssistantStepRecapProps {
  state: AssistantState
  /** La planche demandée vient d'être créée : l'assistant continue sur elle. */
  onPlancheCreee: (plancheId: string) => void
  onSuccess: (plancheId?: string, cultureId?: number) => void
}

interface AssociationReco {
  id: string
  nom: string
  description?: string
}

export function AssistantStepRecap({ state, onPlancheCreee, onSuccess }: AssistantStepRecapProps) {
  const { toast } = useToast()
  const [loading, setLoading] = React.useState(false)
  const [associations, setAssociations] = React.useState<AssociationReco[]>([])
  const [stockCheck, setStockCheck] = React.useState<VerificationStock | null>(null)

  const { planche, culture, espece, itp, variete } = state

  // Ticket QA cmvnpkkhp (2026-10-25) — le nombre affiché est celui envoyé,
  // calculé sur les valeurs envoyées (`corps-culture-semer.ts`).
  const plants = plantsSemer(state)
  const quantitePlants = plants.quantite

  const especeSemee = espece || culture.espece
  const manque = variete && especeSemee
    ? manqueSemis({
        espece: especeSemee,
        itp: itp ?? culture.itp,
        variete,
        surfaceM2: (planche.largeur ?? 0) * (culture.longueur ?? planche.longueur ?? 0),
        nbPlants: quantitePlants,
        semisPrevu: !!culture.dateSemis || !culture.datePlantation,
        plantationPrevue: !!culture.datePlantation,
      })
    : null

  // Verifier le stock (graines OU plants selon la variete)
  React.useEffect(() => {
    if (!variete) {
      setStockCheck(null)
      return
    }

    const grainesParPlant = itp?.nbGrainesPlant || culture.itp?.nbGrainesPlant || 0

    // Semis direct dosé à la surface (radis, carotte, mâche…) : le besoin est
    // surface × dose, comme dans « Semences nécessaires ». Compté en graines
    // par plant, il passait pour couvert par 1 g (D101).
    const largeur = planche.largeur ?? 0
    const longueur = culture.longueur ?? planche.longueur ?? 0
    const besoinDirect = grainesParPlant > 0
      ? null
      : besoinSemisDirectGrammes({
          modeSemis: espece?.modeSemis,
          uniteDose: espece?.uniteDose,
          doseItp: itp?.doseSemis ?? culture.itp?.doseSemis,
          doseEspece: espece?.doseSemis,
          surfaceM2: largeur * longueur,
        })
    setStockCheck(
      verifierStock({
        variete, grainesParPlant, besoinDirectG: besoinDirect, quantitePlants, especeNom: espece?.nom,
      }),
    )
  }, [
    variete, quantitePlants, itp?.nbGrainesPlant, culture.itp?.nbGrainesPlant,
    itp?.doseSemis, culture.itp?.doseSemis, espece?.nom, espece?.modeSemis, espece?.uniteDose, espece?.doseSemis,
    planche.largeur, planche.longueur, culture.longueur,
  ])

  // Charger les associations recommandees
  React.useEffect(() => {
    // Les associations d'une espèce quittée ne restent pas sous la nouvelle.
    let perimee = false
    setAssociations([])
    async function fetchAssociations() {
      const especeId = espece?.id || culture.especeId
      if (!especeId) return
      try {
        // Favorables seulement : « Ail × Pois (incompatible) » sortait comme recommandée.
        const res = await fetch(`/api/associations?especeId=${encodeURIComponent(especeId)}&type=favorable`)
        if (res.ok) {
          const data = await res.json()
          const associationsList = Array.isArray(data) ? data : (data.data || [])
          if (!perimee) setAssociations(associationsList.slice(0, 3))
        }
      } catch (e) {
        console.error('Error fetching associations:', e)
      }
    }
    fetchAssociations()
    return () => { perimee = true }
  }, [espece?.id, culture.especeId])

  // Creer la planche et/ou la culture
  const handleCreate = async () => {
    setLoading(true)
    let plancheToutJusteCreee: string | null = null
    try {
      // Le mode décide : en « Nouvelle planche », l'identifiant d'une planche
      // choisie plus tôt (ou restauré d'un brouillon) n'est jamais repris, sinon
      // la culture partait sur l'ancienne planche (équipe debug, D285).
      let plancheId = state.mode === 'new-planche' ? undefined : (state.selectedPlancheId || planche.id)

      // 1. Creer la planche si nouvelle
      if (state.mode === 'new-planche') {
        const basePlancheData = {
          largeur: planche.largeur,
          longueur: planche.longueur,
          surface: planche.surface,
          ilot: planche.ilot || null,
          type: planche.type || null,
          irrigation: planche.irrigation || null,
          typeSol: planche.typeSol || null,
          retentionEau: planche.retentionEau || null,
        }

        // Creer la planche (names are now per-user unique, no need for suffix retry)
        const plancheName = planche.nom || 'Planche'
        const plancheRes = await fetch('/api/planches', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...basePlancheData, nom: plancheName }),
        })

        if (plancheRes.ok) {
          const newPlanche = await plancheRes.json()
          plancheId = newPlanche.id // cuid for FK
          // Si la culture est refusée ensuite, un nouvel essai se fait sur cette
          // planche au lieu de buter sur son nom, déjà pris.
          plancheToutJusteCreee = plancheName
          onPlancheCreee(newPlanche.id)
          toast({
            title: "Planche créée",
            description: `La planche "${plancheName}" a été créée`,
          })
        } else if (plancheRes.status === 409) {
          const refus = await plancheRes.json().catch(() => null)
          // Un premier envoi déjà enregistré, ou encore en cours : son message, pas « nom déjà pris ».
          if (refus?.code === DEJA_ENREGISTRE || plancheRes.headers?.has(ENTETE_CREATION_EN_COURS)) throw new Error(refus?.error)
          // « Nouvelle planche » ne se rattache jamais en silence à une planche
          // existante du même nom (nom repris d'un choix précédent) : la culture
          // partait sur l'ancienne planche (équipe debug, D285).
          throw new Error(`Une planche porte déjà le nom « ${plancheName} ». Donnez un autre nom à la nouvelle planche, ou choisissez « Planche existante ».`)
        } else {
          const err = await plancheRes.json()
          throw new Error(err.error || 'Erreur de création de la planche')
        }
      }

      // 2. Creer la culture
      const especeRef = espece || culture.espece
      const aIrriguer = especeRef ? necesiteIrrigation(especeRef) : false

      const cultureBody = corpsCultureSemer(state, { plancheId: plancheId || null, aIrriguer })

      const envoyer = (confirmRotation: boolean) => fetch('/api/cultures', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...cultureBody, confirmRotation }),
      })
      let cultureRes = await envoyer(false)
      let err = cultureRes.ok ? null : await cultureRes.json().catch(() => ({}))

      // Culture hors rotation : le serveur demande un accord, il ne refuse pas.
      if (cultureRes.status === 409 && err?.rotationViolation) {
        const accord = await confirmDialog(`${err.rotationViolation.message}\n\nCréer la culture quand même ?`, {
          title: 'Rotation non respectée', confirmLabel: 'Créer quand même', variant: 'warning',
        })
        if (!accord) return
        cultureRes = await envoyer(true)
        err = cultureRes.ok ? null : await cultureRes.json().catch(() => ({}))
      }

      if (err) {
        const errorMsg = err.error || 'Erreur de création de la culture'
        // QA cmv2r1v63 — un refus de largeur porte ses ajustements lisibles :
        // les dire plutôt que de vider l'objet `details` (largeurs brutes).
        const suggestions: string[] = Array.isArray(err.suggestions) ? err.suggestions : []
        if (suggestions.length > 0) throw new Error([errorMsg, ...suggestions].join(' · '))
        const details = err.details ? JSON.stringify(err.details) : ''
        throw new Error(`${errorMsg}${details ? ' - ' + details : ''}`)
      }

      const newCulture = await cultureRes.json()

      // Un seul message est visible à la fois : ce qui est à vérifier passe devant.
      const aVerifier = avertissementsReponse(newCulture)
      if (aVerifier.length > 0) {
        toast({ title: "Culture créée, à vérifier", description: aVerifier.join(" · "), duration: 15000 })
      } else {
        toast({
          title: "Culture créée",
          description: `La culture de ${espece?.nom || espece?.id || culture.especeId} a été créée`,
        })
      }

      onSuccess(plancheId || undefined, newCulture.id)
    } catch (error) {
      console.error('Error creating:', error)
      // Réponse non reçue : la culture est peut-être créée (fiche du 2026-12-31, semis compté deux fois).
      const sansReponse = envoiIncertain(error)
      const raison = sansReponse
        ? "La culture est peut-être enregistrée : vérifiez la liste des cultures avant de recommencer. Un nouvel essai avec les mêmes valeurs ne créera pas une seconde culture sans vous le demander, même après avoir rechargé la page."
        : error instanceof Error ? error.message : 'Erreur lors de la création'
      toast({
        variant: "destructive",
        title: sansReponse ? "Réponse non reçue" : "Erreur",
        description: plancheToutJusteCreee
          ? sansReponse ? `La planche « ${plancheToutJusteCreee} » est créée. ${raison}` : `La planche « ${plancheToutJusteCreee} » est créée, mais pas la culture : ${raison}`
          : raison,
        ...(sansReponse ? { duration: 30_000 } : {}),
      })
    } finally {
      setLoading(false)
    }
  }

  // Display helpers
  const especeId = espece?.nom ?? espece?.id ?? culture.especeId ?? '-'
  const itpId = itp ? nomAffichableItp(itp) : (culture.itpId ?? '-')
  const varieteId = variete?.nom ?? variete?.id ?? culture.varieteId ?? 'Non definie'
  const especeRef = espece || culture.espece

  return (
    <div className="space-y-4">
      {/* Resume Planche */}
      {(state.mode === 'new-planche' || planche.id || state.selectedPlancheId) && (
        <Card>
          <CardHeader className="py-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <LayoutGrid className="h-4 w-4 text-amber-600" />
              Planche
              {state.mode === 'new-planche' && (
                <Badge variant="secondary" className="text-xs">Nouvelle</Badge>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="py-2">
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div>
                <span className="text-muted-foreground">Nom:</span>{' '}
                <span className="font-medium">{planche.nom || planche.id || state.selectedPlancheId}</span>
              </div>
              {planche.surface && (
                <div>
                  <span className="text-muted-foreground">Surface:</span>{' '}
                  <span className="font-medium">{formatNombre(planche.surface, 1)} m²</span>
                </div>
              )}
              {planche.ilot && (
                <div>
                  <span className="text-muted-foreground">Îlot :</span>{' '}
                  <span className="font-medium">{planche.ilot}</span>
                </div>
              )}
              {planche.type && (
                <div>
                  <span className="text-muted-foreground">Type:</span>{' '}
                  <span className="font-medium">{planche.type}</span>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Resume Culture */}
      <Card>
        <CardHeader className="py-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Sprout className="h-4 w-4 text-green-600" />
            Culture
          </CardTitle>
        </CardHeader>
        <CardContent className="py-2 space-y-3">
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div>
              <span className="text-muted-foreground">Espèce:</span>{' '}
              <span className="font-medium">{especeId}</span>
            </div>
            <div>
              <span className="text-muted-foreground">ITP:</span>{' '}
              <span className="font-medium">{itpId}</span>
            </div>
            <div>
              <span className="text-muted-foreground">Variété:</span>{' '}
              <span className="font-medium">{varieteId}</span>
            </div>
            <div>
              <span className="text-muted-foreground">Année:</span>{' '}
              <span className="font-medium">{culture.annee}</span>
            </div>
          </div>

          {/* Dates */}
          <div className="flex items-center gap-4 pt-2 border-t">
            <Calendar className="h-4 w-4 text-muted-foreground" />
            <div className="flex gap-4 text-sm">
              <div>
                <span className="text-muted-foreground">Semis:</span>{' '}
                <span className="font-medium">
                  {culture.dateSemis ? format(culture.dateSemis, "dd/MM", { locale: fr }) : '-'}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">Plant.:</span>{' '}
                <span className="font-medium">
                  {culture.datePlantation ? format(culture.datePlantation, "dd/MM", { locale: fr }) : '-'}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">Rec.:</span>{' '}
                <span className="font-medium">
                  {culture.dateRecolte ? format(culture.dateRecolte, "dd/MM", { locale: fr }) : '-'}
                </span>
              </div>
            </div>
          </div>

          {/* Quantites */}
          <div className="flex items-center gap-4 text-sm">
            <Grid3X3 className="h-4 w-4 text-muted-foreground" />
            <span>
              {plants.nbRangs ?? '-'} rangs × {plants.longueur != null ? formatNombre(plants.longueur, 2) : '-'} m
              ({plants.espacement != null ? formatNombre(plants.espacement, 1) : '-'} cm d&apos;écart)
              {quantitePlants != null
                ? ` = ~${quantitePlants} plants`
                : plants.manquants.length > 0
                  ? ` : nombre de plants à préciser (${libelleDonneesManquantes(plants.manquants)})`
                  : ' : la longueur ne loge aucun plant à cet espacement'}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Graines manquantes ; plants et bulbes gardent l'alerte de stock */}
      {manque && <AlerteManqueSemis manque={manque} />}
      {!manque && stockCheck && !stockCheck.suffisant && (
        <Alert variant={stockCheck.unite.endsWith('-non-converti') ? 'default' : 'destructive'}>
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>
            {stockCheck.unite.endsWith('-non-converti')
              ? 'Stock non vérifiable'
              : 'Stock insuffisant'}
          </AlertTitle>
          <AlertDescription>
            {stockCheck.unite === 'graines-non-converti' ? (
              <>
                Stock actuel : {formatNombre(stockCheck.stockActuel, 3)} g de semences. Besoin estimé :{" "}
                {stockCheck.besoin.toFixed(0)} graines — le nombre de graines par gramme
                n&apos;est pas renseigné sur cette variété, la comparaison n&apos;est donc pas
                possible.
              </>
            ) : stockCheck.unite === 'poids-non-converti' ? (
              <>
                Stock actuel : {formatNombre(stockCheck.stockActuel)} {accorderGraines(stockCheck.stockActuel)}. Besoin estimé :{" "}
                {formatNombre(stockCheck.besoin, stockCheck.besoin < 10 ? 1 : 0)} g. Le nombre de graines par gramme
                n&apos;est pas renseigné sur cette variété, la comparaison n&apos;est donc pas possible.
              </>
            ) : stockCheck.unite === 'graines' ? (
              <>
                Stock actuel : {formatNombre(stockCheck.stockActuel)} {accorderGraines(stockCheck.stockActuel)}. Besoin estimé :{" "}
                {formatNombre(Math.ceil(stockCheck.besoin))} {accorderGraines(Math.ceil(stockCheck.besoin))}.
              </>
            ) : stockCheck.nbGrainesEstime ? (
              <>
                Stock actuel : {libelleStockEstime(stockCheck.stockActuel, stockCheck.nbGrainesEstime)}. Besoin estimé :{" "}
                {formatNombre(stockCheck.besoin, stockCheck.besoin < 10 ? 1 : 0)} g.
              </>
            ) : (
              <>
                Stock actuel : {formatNombre(stockCheck.stockActuel, 3)}
                {stockCheck.unite === 'g' ? ' g' : ' plants'} — besoin estimé :{" "}
                {stockCheck.unite === 'g'
                  ? formatNombre(stockCheck.besoin, stockCheck.besoin < 10 ? 1 : 0)
                  : formatNombre(stockCheck.besoin)}
                {stockCheck.unite === 'g' ? ' g' : ' plants'}
              </>
            )}
          </AlertDescription>
        </Alert>
      )}

      {/* Associations recommandees */}
      {associations.length > 0 && (
        <Card className="bg-pink-50 border-pink-200">
          <CardHeader className="py-2 px-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <Heart className="h-4 w-4 text-pink-600" />
              Associations recommandées
            </CardTitle>
          </CardHeader>
          <CardContent className="py-2 px-3">
            <div className="flex flex-wrap gap-2">
              {associations.map(a => (
                <Badge key={a.id} variant="outline" className="text-pink-700 border-pink-300">
                  {a.nom}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Irrigation auto */}
      {especeRef && necesiteIrrigation(especeRef) && (
        <Alert>
          <Leaf className="h-4 w-4" />
          <AlertTitle>Irrigation automatique</AlertTitle>
          <AlertDescription>
            Cette espèce a un besoin en eau élevé. La culture sera marquée « à irriguer ».
          </AlertDescription>
        </Alert>
      )}

      {/* Bouton creation */}
      <div className="pt-4">
        <Button
          onClick={handleCreate}
          disabled={loading}
          className="w-full"
          size="lg"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Création en cours…
            </>
          ) : (
            <>
              <Check className="h-4 w-4 mr-2" />
              Créer la culture
            </>
          )}
        </Button>
      </div>
    </div>
  )
}
