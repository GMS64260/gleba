"use client"

/**
 * Tableau d'informations planche avec édition inline
 * Click sur cellule → modifiable directement
 */

import * as React from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { InlineEditField } from "./InlineEditField"
import { libelleIrrigation } from "@/lib/planches/libelle-irrigation"
import { comparerTexte } from "@/lib/recherche/texte"
import { Droplets, Ruler, MapPin, Loader2, Satellite, Pencil, RotateCw } from "lucide-react"
import { alertDialog } from "@/lib/global-dialog"
import { CODE_FICHE_CHANGEE } from "@/lib/api/etat-vu"
import { lireNombreSaisi } from "@/lib/saisie/nombre"
import { formatNombre } from "@/lib/format-utils"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { useExploitation } from "@/hooks/use-exploitation"

interface Planche {
  id: string
  nom?: string | null
  ilot: string | null
  surface: number | null
  largeur: number | null
  longueur: number | null
  type: string | null
  irrigation: string | null
  typeSol: string | null
  retentionEau: string | null
  notes: string | null
  argile?: number | null
  limon?: number | null
  sable?: number | null
  phSol?: number | null
  carboneOrg?: number | null
  parcelleGeoId?: string | null
  /** Rotation affectée (identifiant de la rotation) et année de départ du cycle. */
  rotationId?: string | null
  annee?: number | null
  parcelleGeo?: {
    id?: string
    nom?: string
    surface?: number | null
    centroidLat?: number | null
    centroidLng?: number | null
  } | null
}

interface PlancheInfoTableProps {
  planche: Planche
  onUpdate: () => void
  /**
   * Appelé après un renommage réussi. L'URL de la fiche est bâtie sur le nom
   * de la planche : sans navigation, la page pointerait sur un nom qui
   * n'existe plus.
   */
  onRenamed?: (nouveauNom: string) => void
}

const TYPES_SOL = ['Argileux', 'Limoneux', 'Sableux', 'Mixte']
const RETENTION_EAU = ['Faible', 'Moyenne', 'Élevée']
const PLANCHE_TYPES = ['Serre', 'Plein champ', 'Tunnel', 'Chassis']
const PLANCHE_IRRIGATION = ['Goutte-a-goutte', 'Aspersion', 'Manuel', 'Aucun']

export function PlancheInfoTable({ planche, onUpdate, onRenamed }: PlancheInfoTableProps) {
  const lectureSeule = !useExploitation().peutEcrire
  const [ilotOptions, setIlotOptions] = React.useState<{value: string, label: string}[]>([])
  const [parcelles, setParcelles] = React.useState<{id: string, nom: string}[]>([])
  const [rotations, setRotations] = React.useState<{ id: string; nbAnnees?: number | null }[]>([])
  const [soilLoading, setSoilLoading] = React.useState(false)
  const [soilEstimate, setSoilEstimate] = React.useState<{
    argile: number; limon: number; sable: number; ph: number | null; carboneOrg: number | null
    typeSol: string; retentionEau: string
  } | null>(null)

  const lireListes = React.useCallback(() => lireListesDeChoix({
    "les îlots": {
      url: "/api/planches?pageSize=500",
      recevoir: (json) => {
        const planches = lignesDe<{ ilot?: string | null }>(json)
        const unique = [...new Set(planches.map((p) => p.ilot).filter(Boolean))] as string[]
        setIlotOptions(unique.sort(comparerTexte).map(v => ({ value: v, label: v })))
      },
    },
    "les parcelles": {
      url: "/api/carte",
      recevoir: (json) => setParcelles(lignesDe<{ id: string; nom: string }>(json).map((p) => ({ id: p.id, nom: p.nom }))),
    },
    // QA 2026-09-28 — l'onglet Rotation renvoyait vers « Année de départ du
    // cycle de rotation » dans Informations, qui n'existait plus (ancien
    // composant PlancheInfo). Rotation et année de départ s'éditent ici.
    "les rotations": {
      url: "/api/rotations?pageSize=200",
      recevoir: (json) => setRotations(lignesDe<{ id: string; nbAnnees?: number | null }>(json).map((r) => ({ id: r.id, nbAnnees: r.nbAnnees ?? null }))),
    },
  }), [])
  const listes = useListesDeChoix(lireListes)

  const hasGPS = !!(planche.parcelleGeo?.centroidLat && planche.parcelleGeo?.centroidLng)

  // Coordonnées affichées, relues à la réponse : une estimation demandée pour
  // une autre parcelle (ou une autre planche) n'est plus proposée à celle-ci.
  const coordonneesAffichees = React.useRef("")
  coordonneesAffichees.current = `${planche.id}:${planche.parcelleGeo?.centroidLat}:${planche.parcelleGeo?.centroidLng}`
  // Une estimation reçue ne survit pas au changement de planche ou de parcelle : « Appliquer » écrirait le sol de l'ancienne.
  const coordonnees = coordonneesAffichees.current
  React.useEffect(() => { setSoilEstimate(null) }, [coordonnees])
  const fetchSoilEstimate = async () => {
    if (!hasGPS) return
    const demandePour = coordonneesAffichees.current
    setSoilLoading(true)
    setSoilEstimate(null)
    try {
      const lat = planche.parcelleGeo!.centroidLat
      const lng = planche.parcelleGeo!.centroidLng
      const res = await fetch(`/api/sol/soilgrids?lat=${lat}&lng=${lng}`)
      const json = await res.json()
      if (coordonneesAffichees.current !== demandePour) return
      if (!res.ok) throw new Error(json.error)
      setSoilEstimate({
        argile: json.donnees.argile,
        limon: json.donnees.limon,
        sable: json.donnees.sable,
        ph: json.donnees.ph,
        carboneOrg: json.donnees.carboneOrg,
        typeSol: json.calculs.typeSol,
        retentionEau: json.calculs.retentionEau,
      })
    } catch (e) {
      await alertDialog((e instanceof Error && e.message) || "Impossible de récupérer les données sol pour ces coordonnées.")
    } finally {
      setSoilLoading(false)
    }
  }

  const applySoilEstimate = async () => {
    if (!soilEstimate) return
    try {
      const res = await fetch(`/api/planches/${encodeURIComponent(planche.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          typeSol: soilEstimate.typeSol,
          retentionEau: soilEstimate.retentionEau,
          argile: soilEstimate.argile,
          limon: soilEstimate.limon,
          sable: soilEstimate.sable,
          // Non fournis par SoilGrids : la valeur saisie reste.
          phSol: soilEstimate.ph ?? undefined,
          carboneOrg: soilEstimate.carboneOrg ?? undefined,
          // Une analyse saisie au bureau pendant l'estimation n'est pas remplacée sans être vue.
          lu: { typeSol: planche.typeSol, retentionEau: planche.retentionEau, argile: planche.argile, limon: planche.limon, sable: planche.sable, phSol: planche.phSol, carboneOrg: planche.carboneOrg },
        }),
      })
      if (!res.ok) {
        const payload = await res.json().catch(() => null)
        if (payload?.code !== CODE_FICHE_CHANGEE) throw new Error("Erreur")
        onUpdate()
        await alertDialog(payload.error)
        return
      }
      setSoilEstimate(null)
      onUpdate()
    } catch {
      await alertDialog("Erreur lors de la sauvegarde")
    }
  }

  const handleUpdate = async (field: string, value: string | number | null) => {
    try {
      const res = await fetch(`/api/planches/${encodeURIComponent(planche.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        // La valeur affichée part aussi : corrigée ailleurs depuis, elle n'est pas remplacée sans être vue.
        body: JSON.stringify({ [field]: value, lu: { [field]: planche[field as keyof typeof planche] } }),
      })

      if (!res.ok) {
        // Le renommage peut légitimement échouer sur un doublon : afficher le
        // message de l'API plutôt qu'une erreur générique.
        const payload = await res.json().catch(() => null)
        if (payload?.code === CODE_FICHE_CHANGEE) onUpdate()
        throw new Error(payload?.error || 'Erreur sauvegarde')
      }

      if (field === 'nom') onRenamed?.(String(value ?? ''))
      onUpdate()
    } catch (error) {
      console.error('Erreur:', error)
      await alertDialog(error instanceof Error ? error.message : 'Erreur lors de la sauvegarde')
    }
  }

  return (
    <div className="space-y-4">
      {/* Un membre en consultation ne peut rien enregistrer : la fiche ne
          l'invite pas à modifier (le serveur refuserait de toute façon). */}
      {lectureSeule ? (
        <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
          Fiche en lecture seule : votre accès à cette exploitation est en consultation.
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-800">
          <Pencil className="h-4 w-4 shrink-0" />
          Cette fiche est modifiable : cliquez sur une valeur, puis validez avec Entrée ou la coche.
        </div>
      )}
      <ListesNonLues listes={listes} />
      {/* Dimensions */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Ruler className="h-4 w-4" />
            Dimensions
          </CardTitle>
        </CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <tbody className="divide-y">
              <tr>
                <td className="py-2 text-muted-foreground w-1/3">Nom</td>
                <td className="py-2 font-medium">
                  <InlineEditField
                  lectureSeule={lectureSeule}
                    value={planche.nom ?? null}
                    onSave={async (v) => {
                      const nouveau = (v ?? '').trim()
                      if (!nouveau) {
                        await alertDialog('Le nom de la planche ne peut pas être vide.')
                        return
                      }
                      if (nouveau === planche.nom) return
                      await handleUpdate('nom', nouveau)
                    }}
                    placeholder="Nom de la planche"
                  />
                </td>
              </tr>
              <tr>
                <td className="py-2 text-muted-foreground w-1/3">Largeur</td>
                <td className="py-2 font-medium">
                  <InlineEditField
                  lectureSeule={lectureSeule}
                    value={planche.largeur}
                    onSave={(v) => handleUpdate('largeur', v ? parseFloat(v) : null)}
                    type="number"
                    unit=" m"
                    placeholder="-"
                  />
                </td>
              </tr>
              <tr>
                <td className="py-2 text-muted-foreground">Longueur</td>
                <td className="py-2 font-medium">
                  <InlineEditField
                  lectureSeule={lectureSeule}
                    value={planche.longueur}
                    onSave={(v) => handleUpdate('longueur', v ? parseFloat(v) : null)}
                    type="number"
                    unit=" m"
                    placeholder="-"
                  />
                </td>
              </tr>
              <tr>
                <td className="py-2 text-muted-foreground">Surface</td>
                <td className="py-2">
                  {planche.surface ? (
                    <Badge variant="secondary">{formatNombre(planche.surface, 1)} m²</Badge>
                  ) : (
                    <span className="text-muted-foreground">Auto-calculée</span>
                  )}
                </td>
              </tr>
              <tr>
                <td className="py-2 text-muted-foreground">Îlot</td>
                <td className="py-2 font-medium">
                  <InlineEditField
                  lectureSeule={lectureSeule}
                    value={planche.ilot}
                    onSave={(v) => handleUpdate('ilot', v)}
                    type="combobox"
                    comboboxOptions={ilotOptions}
                    placeholder="Ex: Nord, Serre, Jardin..."
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Infrastructure */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <MapPin className="h-4 w-4" />
            Infrastructure
          </CardTitle>
        </CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <tbody className="divide-y">
              <tr>
                <td className="py-2 text-muted-foreground w-1/3">Type</td>
                <td className="py-2 font-medium">
                  <InlineEditField
                  lectureSeule={lectureSeule}
                    value={planche.type}
                    onSave={(v) => handleUpdate('type', v)}
                    type="select"
                    options={PLANCHE_TYPES}
                    placeholder="Non défini"
                  />
                </td>
              </tr>
              <tr>
                <td className="py-2 text-muted-foreground">Irrigation</td>
                <td className="py-2 font-medium">
                  <InlineEditField
                  lectureSeule={lectureSeule}
                    value={planche.irrigation}
                    onSave={(v) => handleUpdate('irrigation', v)}
                    type="select"
                    options={PLANCHE_IRRIGATION}
                    libelle={libelleIrrigation}
                    placeholder="Non défini"
                  />
                </td>
              </tr>
              <tr>
                <td className="py-2 text-muted-foreground">Parcelle</td>
                <td className="py-2 font-medium">
                  <select
                    disabled={lectureSeule}
                    aria-label="Parcelle"
                    value={planche.parcelleGeoId || ""}
                    onChange={async (e) => {
                      await handleUpdate('parcelleGeoId', e.target.value || null)
                    }}
                    className="bg-transparent border-0 p-0 text-sm font-medium cursor-pointer hover:text-green-600"
                  >
                    <option value="">Aucune</option>
                    {/* La parcelle enregistrée se lit même quand la liste manque :
                        la fiche affichait « Aucune » après un échec de lecture. */}
                    {planche.parcelleGeoId && !parcelles.some((p) => p.id === planche.parcelleGeoId) && (
                      <option value={planche.parcelleGeoId}>{planche.parcelleGeo?.nom ?? "Parcelle enregistrée"}</option>
                    )}
                    {parcelles.map(p => (
                      <option key={p.id} value={p.id}>{p.nom}</option>
                    ))}
                  </select>
                </td>
              </tr>
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Rotation — QA 2026-09-28 : l'ancrage du cycle se règle ici, comme
          l'annonce l'onglet Rotation. */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <RotateCw className="h-4 w-4" />
            Rotation
          </CardTitle>
        </CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <tbody className="divide-y">
              <tr>
                <td className="py-2 text-muted-foreground w-1/3">Rotation affectée</td>
                <td className="py-2 font-medium">
                  <select
                    disabled={lectureSeule}
                    aria-label="Rotation affectée"
                    value={planche.rotationId || ""}
                    onChange={async (e) => {
                      await handleUpdate('rotationId', e.target.value || null)
                    }}
                    className="bg-transparent border-0 p-0 text-sm font-medium cursor-pointer hover:text-green-600"
                  >
                    <option value="">Aucune</option>
                    {planche.rotationId && !rotations.some((r) => r.id === planche.rotationId) && (
                      <option value={planche.rotationId}>{planche.rotationId}</option>
                    )}
                    {rotations.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.id}{r.nbAnnees ? ` (${r.nbAnnees} ans)` : ""}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
              <tr>
                <td className="py-2 text-muted-foreground">Année de départ du cycle de rotation</td>
                <td className="py-2 font-medium">
                  <InlineEditField
                  lectureSeule={lectureSeule}
                    value={planche.annee ?? null}
                    onSave={async (v) => {
                      // `parseInt` tronquait « 2027.5 » en 2027 : l'ancrage de la
                      // rotation reculait d'un an sans rien dire (D338).
                      const annee = v ? lireNombreSaisi(v) : null
                      if (annee !== null && (!Number.isInteger(annee) || annee < 2000 || annee > 2100)) {
                        await alertDialog("Année invalide : indiquez une année entière entre 2000 et 2100.")
                        return
                      }
                      await handleUpdate('annee', annee)
                    }}
                    type="number"
                    step="1"
                    placeholder="Non défini"
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    Année où cette planche est à l&apos;étape 1 de sa rotation. Sans elle, la phase du cycle est arbitraire.
                  </p>
                </td>
              </tr>
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Qualité du sol */}
      <Card className="border-blue-200 bg-blue-50/30">
        <CardHeader>
          <div className="flex items-center justify-between w-full">
            <CardTitle className="text-base flex items-center gap-2">
              <Droplets className="h-4 w-4 text-blue-600" />
              Qualité du sol
              <Badge variant="outline" className="ml-2 text-xs">Influence irrigation</Badge>
            </CardTitle>
            {hasGPS && !lectureSeule && (
              <button
                onClick={fetchSoilEstimate}
                disabled={soilLoading}
                className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 disabled:opacity-50 px-2 py-1 rounded hover:bg-blue-50 transition-colors"
                title="Estimer les propriétés du sol depuis les données satellite SoilGrids (résolution 250m)"
              >
                {soilLoading ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Satellite className="h-3 w-3" />
                )}
                <span>Estimer depuis GPS</span>
              </button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {/* Panneau estimation SoilGrids */}
          {soilEstimate && !lectureSeule && (
            <div className="mb-3 p-3 bg-blue-50 border border-blue-200 rounded-lg">
              <div className="flex items-center gap-2 mb-2">
                <Satellite className="h-4 w-4 text-blue-600" />
                <span className="text-sm font-medium text-blue-800">Estimation SoilGrids (250m)</span>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs mb-2">
                <span className="text-slate-600">Argile : <strong>{formatNombre(soilEstimate.argile, 1)} %</strong></span>
                <span className="text-slate-600">pH : <strong>{soilEstimate.ph === null ? "non fourni" : formatNombre(soilEstimate.ph, 1)}</strong></span>
                <span className="text-slate-600">Limon : <strong>{formatNombre(soilEstimate.limon, 1)} %</strong></span>
                <span className="text-slate-600">C. organique : <strong>{soilEstimate.carboneOrg === null ? "non fourni" : `${formatNombre(soilEstimate.carboneOrg, 1)} %`}</strong></span>
                <span className="text-slate-600">Sable : <strong>{formatNombre(soilEstimate.sable, 1)} %</strong></span>
                <span className="text-slate-600">Type : <strong>{soilEstimate.typeSol}</strong></span>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={applySoilEstimate}
                  className="text-xs bg-blue-600 text-white px-3 py-1 rounded hover:bg-blue-700 transition-colors"
                >
                  Appliquer
                </button>
                <button
                  onClick={() => setSoilEstimate(null)}
                  className="text-xs text-slate-500 px-3 py-1 rounded hover:bg-slate-100 transition-colors"
                >
                  Ignorer
                </button>
              </div>
            </div>
          )}

          <table className="w-full text-sm">
            <tbody className="divide-y">
              <tr>
                <td className="py-2 text-muted-foreground w-1/3">Type de sol</td>
                <td className="py-2 font-medium">
                  <InlineEditField
                  lectureSeule={lectureSeule}
                    value={planche.typeSol}
                    onSave={(v) => handleUpdate('typeSol', v)}
                    type="select"
                    options={TYPES_SOL}
                    placeholder="Non renseigné"
                  />
                </td>
              </tr>
              <tr>
                <td className="py-2 text-muted-foreground">Rétention eau</td>
                <td className="py-2 font-medium">
                  <InlineEditField
                  lectureSeule={lectureSeule}
                    value={planche.retentionEau}
                    onSave={(v) => handleUpdate('retentionEau', v)}
                    type="select"
                    options={RETENTION_EAU}
                    placeholder="Non renseigné"
                  />
                </td>
              </tr>
            </tbody>
          </table>

          {planche.retentionEau && (
            <div className="mt-3 p-2 bg-blue-100 rounded text-xs text-blue-800">
              {planche.retentionEau === 'Faible' && '💧 Sol léger : il garde peu d’eau. Arrosez plus souvent, par plus petites quantités.'}
              {planche.retentionEau === 'Moyenne' && '💦 Sol équilibré : rythme d’arrosage habituel.'}
              {planche.retentionEau === 'Élevée' && '💙 Sol lourd : il garde l’eau. Espacez les arrosages.'}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Notes */}
      {planche.notes && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Notes</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground whitespace-pre-wrap">{planche.notes}</p>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
