"use client"

/**
 * PROMPT DEV 2 Bug #11 — Modale "Compléter toutes les planches".
 *
 * Marc 2026-05-14 : 12/12 planches sans Sol, Rétention, Type, Îlot, Rotation.
 * Sans ces données, les modules Rotations, Irrigation, ITPs sol-spécifique
 * affichent du vide silencieux. Cette modale permet de tout compléter d'un
 * coup avec des défauts intelligents.
 */

import * as React from "react"
import { Wand2, Save } from "lucide-react"

import { ListesNonLues } from "@/components/ui/listes-non-lues"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useToast } from "@/hooks/use-toast"
import { CODE_FICHE_CHANGEE } from "@/lib/api/etat-vu"

type Planche = {
  id: string
  nom: string
  ilot: string | null
  type: string | null
  typeSol: string | null
  retentionEau: string | null
  rotationId: string | null
}

type Rotation = { id: string; active: boolean }

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  planches: Planche[]
  rotations: Rotation[]
  rotationsLues?: { nonLues: string[]; enCours: boolean; reessayer: () => void }
  onComplete: () => void
}

// Valeurs proposées (cohérentes avec /maraichage/planches/page.tsx).
const TYPES = ["Plein champ", "Serre", "Tunnel", "Châssis"]
const SOLS = ["Limoneux", "Argileux", "Sableux", "Mixte"]
const RETENTIONS = ["Faible", "Moyenne", "Élevée"]

// Défauts intelligents pour pré-remplir les vides en un clic.
const DEFAULTS = {
  type: "Plein champ",
  typeSol: "Limoneux",
  retentionEau: "Moyenne",
}

type Row = {
  id: string
  nom: string
  type: string | null
  typeSol: string | null
  retentionEau: string | null
  ilot: string | null
  rotationId: string | null
}

const CHAMPS = ["type", "typeSol", "retentionEau", "ilot", "rotationId"] as const
type Champ = (typeof CHAMPS)[number]

/** Cellule corrigée sur un autre poste depuis l'ouverture de la grille. */
type Ecart = { id: string; nom: string; champ: Champ; valeur: string | null }

/** Sous la cellule : la valeur enregistrée ailleurs, et laquelle des deux garder. */
function ChoixValeur({ ecart, saisie, garder }: { ecart: Ecart | undefined; saisie: string | null; garder: (laquelle: "enregistree" | "saisie") => void }) {
  if (!ecart) return null
  const bouton = "min-h-9 w-full rounded border border-amber-500 bg-white px-2 py-1 text-left text-xs hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600"
  return (
    <div className="mt-1 min-w-36 space-y-1 rounded border border-amber-300 bg-amber-50 p-1.5 text-xs text-amber-950">
      <p>Modifié ailleurs&nbsp;: <strong>{ecart.valeur ?? "vide"}</strong></p>
      <button type="button" className={bouton} onClick={() => garder("enregistree")}>Garder {ecart.valeur ? `«\u00a0${ecart.valeur}\u00a0»` : "la cellule vide"}</button>
      <button type="button" className={bouton} onClick={() => garder("saisie")}>{saisie ? `Mettre «\u00a0${saisie}\u00a0»` : "Vider la cellule"}</button>
    </div>
  )
}

export function CompleterTerrainDialog({
  open,
  onOpenChange,
  planches,
  rotations,
  rotationsLues,
  onComplete,
}: Props) {
  const { toast } = useToast()
  const [rows, setRows] = React.useState<Row[]>([])
  // Ce que la grille montrait à l'ouverture : chaque cellule modifiée part avec
  // cette valeur, et une cellule corrigée entre-temps au bureau n'est pas
  // remplacée sans que la personne ait vu les deux (fiche du 2027-01-02).
  const [lues, setLues] = React.useState<Row[]>([])
  const [ecarts, setEcarts] = React.useState<Ecart[]>([])
  const [isSaving, setIsSaving] = React.useState(false)

  // Re-synchroniser À L'OUVERTURE seulement. Le parent passe un tableau
  // recalculé à chaque rendu : en dépendre remettait les lignes à leur valeur
  // d'origine dès que la page se redessinait, et le toast de « Appliquer les
  // défauts » la redessine (équipe debug, D68 : sol et rétention restaient
  // vides, « Rien à enregistrer »).
  const etaitOuverte = React.useRef(false)
  React.useEffect(() => {
    const ouverture = open && !etaitOuverte.current
    etaitOuverte.current = open
    if (!ouverture) return
    const lignes = planches.map((p) => ({
      id: p.id,
      nom: p.nom,
      type: p.type,
      typeSol: p.typeSol,
      retentionEau: p.retentionEau,
      ilot: p.ilot,
      rotationId: p.rotationId,
    }))
    setRows(lignes)
    setLues(lignes)
    setEcarts([])
  }, [open, planches])

  const rotationsActives = rotations.filter((r) => r.active)

  const applyDefaultsToAll = () => {
    setRows((prev) =>
      prev.map((r) => ({
        ...r,
        type: r.type ?? DEFAULTS.type,
        typeSol: r.typeSol ?? DEFAULTS.typeSol,
        retentionEau: r.retentionEau ?? DEFAULTS.retentionEau,
      }))
    )
    toast({
      title: "Défauts appliqués",
      description: "Les cellules vides ont été pré-remplies. Ajustez par planche puis enregistrez.",
    })
  }

  const updateCell = (rowId: string, field: keyof Row, value: string | null) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, [field]: value || null } : r)))
  }

  const ecartDe = (id: string, champ: Champ) => ecarts.find((e) => e.id === id && e.champ === champ)
  const trancher = (id: string, champ: Champ, laquelle: "enregistree" | "saisie") => {
    const ecart = ecartDe(id, champ)
    if (!ecart) return
    if (laquelle === "enregistree") updateCell(id, champ, ecart.valeur)
    setEcarts((prev) => prev.filter((e) => e !== ecart))
  }

  const garderEnregistrees = () => {
    setRows((prev) => prev.map((r) => ecarts.filter((e) => e.id === r.id).reduce((ligne, e) => ({ ...ligne, [e.champ]: e.valeur }), r)))
    setEcarts([])
  }

  /** Saisie dans une cellule en question : la personne a vu l'autre valeur, la sienne vaut réponse. */
  const saisir = (id: string, champ: Champ, valeur: string) => {
    updateCell(id, champ, valeur)
    setEcarts((prev) => prev.filter((e) => e.id !== id || e.champ !== champ))
  }

  const handleSave = async () => {
    setIsSaving(true)
    // On envoie uniquement les diff (réduit la charge + traçabilité).
    const updates = rows.flatMap((r) => {
      const lue = lues.find((p) => p.id === r.id)
      const changes = lue ? CHAMPS.filter((c) => r[c] !== lue[c]) : []
      return lue && changes.length > 0
        ? [{ id: r.id, ...Object.fromEntries(changes.map((c) => [c, r[c]])), lu: Object.fromEntries(changes.map((c) => [c, lue[c]])) }]
        : []
    })

    if (updates.length === 0) {
      toast({ title: "Rien à enregistrer", description: "Aucune modification détectée." })
      setIsSaving(false)
      return
    }

    try {
      const res = await fetch("/api/planches/bulk-update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updates }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        if (err.code === CODE_FICHE_CHANGEE && Array.isArray(err.ecarts)) {
          // La saisie reste ; la valeur enregistrée ailleurs devient la valeur lue, et la question se pose cellule par cellule.
          const trouves = err.ecarts as Ecart[]
          setLues((prev) => prev.map((p) => trouves.filter((e) => e.id === p.id).reduce((ligne, e) => ({ ...ligne, [e.champ]: e.valeur }), p)))
          setEcarts(trouves)
          onComplete()
          return
        }
        throw new Error(err.error || "Échec de l'enregistrement")
      }
      const data = await res.json()
      toast({
        title: `${data.updated} planche(s) mise(s) à jour`,
        description: data.refused > 0 ? `${data.refused} refusée(s)` : undefined,
      })
      onComplete()
      onOpenChange(false)
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: err instanceof Error ? err.message : "Erreur inconnue",
      })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[90dvh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle>Compléter le terrain en masse</DialogTitle>
          <DialogDescription>
            Renseignez Type / Sol / Rétention / Îlot / Rotation pour toutes vos planches en une seule fois.
            Les valeurs par défaut sont des points de départ raisonnables : ajustez par planche si besoin.
          </DialogDescription>
        </DialogHeader>
        {rotationsLues && <ListesNonLues listes={rotationsLues} />}

        <div className="flex flex-wrap items-center gap-2 py-2">
          <Button type="button" variant="outline" size="sm" onClick={applyDefaultsToAll}>
            <Wand2 className="h-4 w-4 mr-2" />
            Appliquer les défauts aux cellules vides
          </Button>
          <span className="text-xs text-muted-foreground">
            Défauts : Type=« Plein champ » · Sol=« Limoneux » · Rétention=« Moyenne »
          </span>
        </div>

        {ecarts.length > 0 && (
          <div role="alert" className="space-y-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            <p>
              Rien n’est encore enregistré : {ecarts.length > 1 ? `${ecarts.length} valeurs ont été modifiées` : "une valeur a été modifiée"} sur
              un autre poste depuis l’ouverture de cette grille ({[...new Set(ecarts.map((e) => e.nom))].join(", ")}). Choisissez la valeur à garder, puis enregistrez.
            </p>
            {ecarts.length > 1 && (
              <Button type="button" variant="outline" size="sm" className="h-auto min-h-9 whitespace-normal text-left" onClick={garderEnregistrees}>
                Garder toutes les valeurs enregistrées ailleurs
              </Button>
            )}
          </div>
        )}

        <div className="flex-1 overflow-auto border rounded-md">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 sticky top-0 z-10">
              <tr className="text-left">
                <th className="px-2 py-2 font-medium">Planche</th>
                <th className="px-2 py-2 font-medium">Type</th>
                <th className="px-2 py-2 font-medium">Sol</th>
                <th className="px-2 py-2 font-medium">Rétention</th>
                <th className="px-2 py-2 font-medium">Îlot</th>
                <th className="px-2 py-2 font-medium">Rotation</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className={`border-t hover:bg-slate-50 ${ecarts.some((e) => e.id === row.id) ? "align-top" : ""}`}>
                  <td className="px-2 py-1.5 font-medium">{row.nom}</td>
                  <td className="px-2 py-1.5">
                    <select
                      className="w-full text-xs border rounded px-1 py-0.5 bg-white"
                      value={row.type ?? ""}
                      onChange={(e) => saisir(row.id, "type", e.target.value)}
                    >
                      <option value="">—</option>
                      {TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <ChoixValeur ecart={ecartDe(row.id, "type")} saisie={row.type} garder={(v) => trancher(row.id, "type", v)} />
                  </td>
                  <td className="px-2 py-1.5">
                    <select
                      className="w-full text-xs border rounded px-1 py-0.5 bg-white"
                      value={row.typeSol ?? ""}
                      onChange={(e) => saisir(row.id, "typeSol", e.target.value)}
                    >
                      <option value="">—</option>
                      {SOLS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <ChoixValeur ecart={ecartDe(row.id, "typeSol")} saisie={row.typeSol} garder={(v) => trancher(row.id, "typeSol", v)} />
                  </td>
                  <td className="px-2 py-1.5">
                    <select
                      className="w-full text-xs border rounded px-1 py-0.5 bg-white"
                      value={row.retentionEau ?? ""}
                      onChange={(e) => saisir(row.id, "retentionEau", e.target.value)}
                    >
                      <option value="">—</option>
                      {RETENTIONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <ChoixValeur ecart={ecartDe(row.id, "retentionEau")} saisie={row.retentionEau} garder={(v) => trancher(row.id, "retentionEau", v)} />
                  </td>
                  <td className="px-2 py-1.5">
                    <input
                      type="text"
                      placeholder="Ex: A, B…"
                      className="w-full text-xs border rounded px-1 py-0.5 bg-white"
                      value={row.ilot ?? ""}
                      onChange={(e) => saisir(row.id, "ilot", e.target.value)}
                    />
                    <ChoixValeur ecart={ecartDe(row.id, "ilot")} saisie={row.ilot} garder={(v) => trancher(row.id, "ilot", v)} />
                  </td>
                  <td className="px-2 py-1.5">
                    <select
                      className="w-full text-xs border rounded px-1 py-0.5 bg-white"
                      value={row.rotationId ?? ""}
                      onChange={(e) => saisir(row.id, "rotationId", e.target.value)}
                    >
                      <option value="">—</option>
                      {row.rotationId && !rotationsActives.some((r) => r.id === row.rotationId) && <option value={row.rotationId}>{row.rotationId}</option>}
                      {rotationsActives.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.id}
                        </option>
                      ))}
                    </select>
                    <ChoixValeur ecart={ecartDe(row.id, "rotationId")} saisie={row.rotationId} garder={(v) => trancher(row.id, "rotationId", v)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
            Annuler
          </Button>
          <Button onClick={handleSave} disabled={isSaving || ecarts.length > 0}>
            <Save className="h-4 w-4 mr-2" />
            {isSaving ? "Enregistrement…" : `Enregistrer (${rows.length} ${rows.length > 1 ? "planches" : "planche"})`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
