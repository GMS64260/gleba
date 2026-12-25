"use client"

import { useDevise } from "@/hooks/use-devise"

/**
 * Calculateur de ration caprine — PROMPT 25.
 *
 * Besoins UFL/PDI d'une chèvre (poids, lait, TB, gestation) vs apports d'une
 * ration composée des aliments de l'exploitation (valeurs INRA saisies sur
 * l'aliment). Affiche la couverture, le facteur limitant PDIN/PDIE et le coût.
 */

import * as React from "react"
import { Scale, Info, Save, FolderOpen, Trash2 } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { useToast } from "@/hooks/use-toast"
import { refusDansDialogue, useVersionFiche } from "@/hooks/use-version-fiche"
import { besoinsMonogastrique, besoinsRuminant, bilanRation, bilanRationMonogastrique, type ProfilEspeceRation, type StadeGestation, type LigneRation } from "@/lib/elevage/ration"
import { symboleDevise, formatMontantDevise, formatNombre } from "@/lib/format-utils"
import { ChampNombre } from "@/components/ui/champ-decimal"

type Aliment = {
  id: string
  nom: string
  ufl: number | null
  pdin: number | null
  pdie: number | null
  uel: number | null
  prix: number | null
  energie: number | null
  proteines: number | null
}

type LotOption = { id: number; nom: string | null; especeAnimale?: { nom?: string } }
type CompositionLigne = { alimentId: string; quantiteKg: number }
type RationEnregistree = {
  id: string
  nom: string
  lotId: number | null
  stade: string
  profilEspece: ProfilEspeceRation
  poidsVif: number
  litresLait: number
  tauxButyreux: number
  stadeGestation: string
  composition: CompositionLigne[]
}

const STADES = [
  { v: "lactation", l: "Lactation" },
  { v: "tarissement", l: "Tarissement" },
  { v: "gestation", l: "Gestation" },
  { v: "croissance", l: "Croissance" },
  { v: "entretien", l: "Entretien" },
]

export function RationSubTab() {
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  const [aliments, setAliments] = React.useState<Aliment[]>([])
  const [loading, setLoading] = React.useState(true)
  const [poids, setPoids] = React.useState(60)
  const [lait, setLait] = React.useState(3)
  const [tb, setTb] = React.useState(35)
  const [gestation, setGestation] = React.useState<StadeGestation>("aucune")
  const [quantites, setQuantites] = React.useState<Record<string, number>>({})
  const { toast } = useToast()
  // Persistance : plans enregistrés + cible/label du plan courant
  const [lots, setLots] = React.useState<LotOption[]>([])
  const [rations, setRations] = React.useState<RationEnregistree[]>([])
  const [nom, setNom] = React.useState("")
  const [lotId, setLotId] = React.useState("")
  const [stade, setStade] = React.useState("lactation")
  const [profilEspece, setProfilEspece] = React.useState<ProfilEspeceRation>('caprin')
  const [editingId, setEditingId] = React.useState<string | null>(null)
  const versionLigne = useVersionFiche()
  const [saving, setSaving] = React.useState(false)

  const reloadRations = React.useCallback(() => {
    fetch("/api/elevage/rations")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j?.data) setRations(j.data) })
      .catch(() => {})
  }, [])

  React.useEffect(() => {
    Promise.all([
      fetch("/api/elevage/aliments").then((r) => (r.ok ? r.json() : { data: [] })),
      fetch("/api/elevage/lots?statut=actif").then((r) => (r.ok ? r.json() : { data: [] })),
    ])
      .then(([a, l]) => { setAliments(a.data || []); setLots(l.data || []) })
      .finally(() => setLoading(false))
    reloadRations()
  }, [reloadRations])

  const chargerRation = (r: RationEnregistree) => {
    setEditingId(r.id)
    versionLigne.retenir(r)
    setNom(r.nom)
    setLotId(r.lotId ? String(r.lotId) : "")
    setStade(r.stade || "lactation")
    setProfilEspece(r.profilEspece || 'caprin')
    setPoids(r.poidsVif)
    setLait(r.litresLait)
    setTb(r.tauxButyreux)
    setGestation((r.stadeGestation as StadeGestation) || "aucune")
    const q: Record<string, number> = {}
    for (const c of r.composition || []) q[c.alimentId] = c.quantiteKg
    setQuantites(q)
    toast({ title: "Ration chargée", description: r.nom })
  }

  const enregistrerRation = async () => {
    if (!nom.trim()) { toast({ variant: "destructive", title: "Nom requis", description: "Donnez un nom au plan (ex. « Laitières en production »)." }); return }
    // Une quantité négative ou illisible est refusée ici : filtrée comme une
    // quantité nulle, elle retirait l'aliment du plan et l'écran annonçait
    // « Ration mise à jour » (équipe debug, D191).
    const invalide = aliments.find((a) => quantites[a.id] != null && !(quantites[a.id] >= 0))
    if (invalide) {
      toast({ variant: "destructive", title: "Quantité invalide", description: `${invalide.nom} : saisissez une quantité positive ou nulle, en kg. Le plan n’a pas été modifié.` })
      return
    }
    setSaving(true)
    const composition: CompositionLigne[] = aliments
      .filter((a) => (quantites[a.id] || 0) > 0)
      .map((a) => ({ alimentId: a.id, quantiteKg: quantites[a.id] }))
    const payload = {
      ...(editingId ? { id: editingId } : {}),
      nom: nom.trim(),
      lotId: lotId ? parseInt(lotId, 10) : null,
      stade,
      profilEspece,
      poidsVif: poids,
      litresLait: lait,
      tauxButyreux: tb,
      stadeGestation: gestation,
      composition,
    }
    try {
      const res = await fetch("/api/elevage/rations", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingId ? versionLigne.joindre(payload) : payload),
      })
      // Ration modifiée ailleurs : la saisie reste à l'écran, un second envoi l'impose.
      const refusVersion = editingId ? await refusDansDialogue(res, versionLigne) : null
      if (refusVersion) { toast({ variant: "destructive", title: "Modifiée ailleurs", description: refusVersion }); return }
      const j = await res.json()
      if (!res.ok) { toast({ variant: "destructive", title: "Erreur", description: j.error || "Échec" }); return }
      // L'écran reste ouvert sur la ration : la version enregistrée devient celle retenue.
      versionLigne.retenir(j.data)
      setEditingId(j.data?.id ?? editingId)
      toast({ title: editingId ? "Ration mise à jour" : "Ration enregistrée", description: nom.trim() })
      reloadRations()
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "Enregistrement impossible" })
    } finally {
      setSaving(false)
    }
  }

  const supprimerRation = async (r: RationEnregistree) => {
    if (!window.confirm(`Supprimer le plan de ration « ${r.nom} » ?`)) return
    const res = await fetch(`/api/elevage/rations?id=${r.id}`, { method: "DELETE" })
    if (res.ok) {
      if (editingId === r.id) setEditingId(null)
      toast({ title: "Ration supprimée" })
      reloadRations()
    } else {
      toast({ variant: "destructive", title: "Erreur", description: "Suppression impossible" })
    }
  }

  const nouvelleRation = () => {
    setEditingId(null); versionLigne.oublier(); setNom(""); setLotId(""); setStade("lactation"); setQuantites({})
  }

  const estRuminant = profilEspece === 'caprin' || profilEspece === 'ovin' || profilEspece === 'bovin'
  const besoins = React.useMemo(() => estRuminant
    ? besoinsRuminant(profilEspece as 'caprin' | 'ovin' | 'bovin', { poidsVif: poids, litresLait: lait, tauxButyreux: tb, stadeGestation: gestation })
    : null, [estRuminant, profilEspece, poids, lait, tb, gestation])
  const besoinsMono = React.useMemo(() => !estRuminant
    ? besoinsMonogastrique(profilEspece as 'porcin' | 'volaille' | 'lapin', poids)
    : null, [estRuminant, profilEspece, poids])

  const lignes: LigneRation[] = React.useMemo(
    () =>
      aliments
        .filter((a) => (quantites[a.id] || 0) > 0)
        .map((a) => ({ ufl: a.ufl, pdin: a.pdin, pdie: a.pdie, uel: a.uel, prix: a.prix, energie: a.energie, proteines: a.proteines, quantiteKg: quantites[a.id] })),
    [aliments, quantites]
  )
  const bilan = React.useMemo(() => besoins ? bilanRation(lignes, besoins) : null, [lignes, besoins])
  const bilanMono = React.useMemo(() => besoinsMono ? bilanRationMonogastrique(lignes, besoinsMono) : null, [lignes, besoinsMono])

  const alimentsRenseignes = aliments.filter((a) => a.ufl != null || a.pdin != null)

  const couvClass = (v: number | null) =>
    v == null ? "" : v >= 95 && v <= 115 ? "text-emerald-700" : v < 95 ? "text-red-700" : "text-amber-700"

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Scale className="h-5 w-5 text-emerald-600" />
          Calculateur de ration
        </CardTitle>
        <CardDescription>
          Rations bovines, ovines, caprines, porcines, avicoles et cunicoles. Les ruminants utilisent UFL/PDI ; les monogastriques utilisent énergie et protéines.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {/* Plans de ration enregistrés */}
        {rations.length > 0 && (
          <div className="rounded-lg border p-3">
            <div className="text-xs font-semibold text-slate-500 uppercase mb-2 flex items-center gap-1.5">
              <FolderOpen className="h-3.5 w-3.5" /> Plans enregistrés
            </div>
            <div className="flex flex-wrap gap-2">
              {rations.map((r) => {
                const lotNom = r.lotId ? (lots.find((l) => l.id === r.lotId)?.nom || `Lot #${r.lotId}`) : null
                const stadeLabel = STADES.find((s) => s.v === r.stade)?.l || r.stade
                return (
                  <div
                    key={r.id}
                    className={`inline-flex items-center gap-1.5 rounded-full border pl-3 pr-1.5 py-1 text-xs ${
                      editingId === r.id ? "border-emerald-400 bg-emerald-50" : "border-slate-200"
                    }`}
                  >
                    <button className="font-medium text-slate-700 hover:text-emerald-700" onClick={() => chargerRation(r)} title="Charger ce plan">
                      {r.nom}
                    </button>
                    <span className="text-slate-400">{stadeLabel}{lotNom ? ` · ${lotNom}` : ""}</span>
                    <button onClick={() => supprimerRation(r)} className="text-slate-400 hover:text-red-600" title="Supprimer">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Profil animal */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div><Label className="text-xs">Catégorie nutritionnelle</Label><select className="block h-10 w-full rounded-md border border-slate-300 px-2 bg-white text-sm" value={profilEspece} onChange={e => setProfilEspece(e.target.value as ProfilEspeceRation)}>{['caprin','ovin','bovin','porcin','volaille','lapin'].map(p => <option value={p} key={p}>{p}</option>)}</select></div>
          {estRuminant && <div>
            <Label className="text-xs">Poids vif (kg)</Label>
            <ChampNombre min="10" value={poids} onChange={(e) => setPoids(parseFloat(e.target.value) || 0)} />
          </div>}
          {estRuminant && <div>
            <Label className="text-xs">Lait (L/j)</Label>
            <ChampNombre min="0" step="0.1" value={lait} onChange={(e) => setLait(parseFloat(e.target.value) || 0)} />
          </div>}
          <div>
            <Label className="text-xs">TB (g/L)</Label>
            <ChampNombre min="20" step="0.5" value={tb} onChange={(e) => setTb(parseFloat(e.target.value) || 0)} />
          </div>
          <div>
            <Label className="text-xs">Gestation</Label>
            <select
              className="block h-10 w-full rounded-md border border-slate-300 px-2 bg-white text-sm"
              value={gestation}
              onChange={(e) => setGestation(e.target.value as StadeGestation)}
            >
              <option value="aucune">Aucune</option>
              <option value="gestation_moyenne">Moyenne (~4e mois)</option>
              <option value="gestation_finale">Finale (dernier mois)</option>
            </select>
          </div>
        </div>

        {/* Besoins */}
        {besoins && <div className="rounded-lg border p-3 bg-slate-50">
          <div className="text-xs font-semibold text-slate-500 uppercase mb-1">Besoins journaliers</div>
          <div className="flex flex-wrap gap-4 text-sm">
            <span><b>{besoins.ufl}</b> UFL</span>
            <span><b>{besoins.pdi}</b> g PDI</span>
            <span className="text-slate-400">
              (entretien {besoins.detail.entretien.ufl} UFL · lait {besoins.detail.lait.ufl} UFL
              {besoins.detail.gestation.ufl > 0 ? ` · gestation ${besoins.detail.gestation.ufl} UFL` : ""})
            </span>
          </div>
        </div>}
        {besoinsMono && <div className="rounded-lg border p-3 bg-slate-50"><div className="text-xs font-semibold text-slate-500 uppercase mb-1">Repères journaliers</div><div className="flex flex-wrap gap-4 text-sm"><span><b>{besoinsMono.ingestionKg}</b> kg d’aliment</span><span><b>{besoinsMono.energieKcal}</b> kcal</span><span><b>{besoinsMono.proteinesG}</b> g protéines</span></div><p className="text-xs text-muted-foreground mt-2">Repère de formulation à confirmer selon âge, souche, objectif de croissance et aliment utilisé.</p></div>}

        {/* Composition de la ration */}
        {loading ? (
          <div className="text-sm text-slate-500">Chargement des aliments…</div>
        ) : alimentsRenseignes.length === 0 ? (
          <div className="text-sm text-slate-500 bg-amber-50 border border-amber-200 p-3 rounded flex gap-2">
            <Info className="h-4 w-4 flex-shrink-0 mt-0.5" />
            Aucun aliment ne porte de valeurs INRA (UFL/PDI). Ajoutez-les sur vos aliments (onglet Stocks → Ajouter) pour
            composer une ration.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="border-b">
                <tr>
                  <th className="p-2 text-left">Aliment</th>
                  <th className="p-2 text-right">UFL/kg</th>
                  <th className="p-2 text-right">PDIN/PDIE</th>
                  <th className="p-2 text-right">{symbole}/kg</th>
                  <th className="p-2 text-right w-28">Quantité (kg)</th>
                </tr>
              </thead>
              <tbody>
                {alimentsRenseignes.map((a) => (
                  <tr key={a.id} className="border-b hover:bg-slate-50">
                    <td className="p-2 font-medium">{a.nom}</td>
                    <td className="p-2 text-right text-slate-600">{a.ufl ?? "—"}</td>
                    <td className="p-2 text-right text-slate-600">{a.pdin ?? "—"} / {a.pdie ?? "—"}</td>
                    <td className="p-2 text-right text-slate-600">{a.prix != null ? formatNombre(a.prix, 2) : "—"}</td>
                    <td className="p-2 text-right">
                      <ChampNombre
                        min="0"
                        step="0.1"
                        value={quantites[a.id] ?? ""}
                        onChange={(e) => {
                          const saisie = e.target.value === "" ? 0 : Number(e.target.value)
                          setQuantites((q) => ({ ...q, [a.id]: saisie }))
                        }}
                        aria-label={`Quantité de ${a.nom} en kg`}
                        aria-invalid={(quantites[a.id] ?? 0) < 0 ? true : undefined}
                        className={`w-24 h-8 text-right ml-auto${(quantites[a.id] ?? 0) < 0 ? " border-destructive" : ""}`}
                        placeholder="0"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Bilan */}
        {bilan && <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-lg border p-3">
            <div className="text-xs text-slate-500">Apport UFL</div>
            <div className="text-lg font-semibold">{bilan.ufl}</div>
            <div className={`text-xs font-medium ${couvClass(bilan.couvertureUFL)}`}>
              {bilan.couvertureUFL != null ? `${bilan.couvertureUFL} % des besoins` : "—"}
            </div>
          </div>
          <div className="rounded-lg border p-3">
            <div className="text-xs text-slate-500">Apport PDI</div>
            <div className="text-lg font-semibold">{bilan.pdi} g</div>
            <div className={`text-xs font-medium ${couvClass(bilan.couverturePDI)}`}>
              {bilan.couverturePDI != null ? `${bilan.couverturePDI} % des besoins` : "—"}
            </div>
          </div>
          <div className="rounded-lg border p-3">
            <div className="text-xs text-slate-500">Équilibre PDIN/PDIE</div>
            <div className="text-lg font-semibold">{bilan.pdin} / {bilan.pdie}</div>
            <div className="text-xs text-slate-400">
              {bilan.equilibrePDIN_PDIE === "équilibré" ? "équilibré" : `limité par ${bilan.equilibrePDIN_PDIE}`}
            </div>
          </div>
          <div className="rounded-lg border p-3">
            <div className="text-xs text-slate-500">Coût ration / jour</div>
            <div className="text-lg font-semibold">{formatMontant(bilan.cout)}</div>
            <div className="text-xs text-slate-400">{bilan.uel > 0 ? `${bilan.uel} UEL` : ""}</div>
          </div>
        </div>}
        {bilanMono && <div className="grid grid-cols-2 md:grid-cols-4 gap-3"><div className="rounded-lg border p-3"><div className="text-xs text-slate-500">Ingestion</div><div className="text-lg font-semibold">{bilanMono.ingestionKg} kg</div></div><div className="rounded-lg border p-3"><div className="text-xs text-slate-500">Énergie</div><div className="text-lg font-semibold">{bilanMono.energieKcal} kcal</div><div className={couvClass(bilanMono.couvertureEnergie)}>{bilanMono.couvertureEnergie}%</div></div><div className="rounded-lg border p-3"><div className="text-xs text-slate-500">Protéines</div><div className="text-lg font-semibold">{bilanMono.proteinesG} g</div><div className={couvClass(bilanMono.couvertureProteines)}>{bilanMono.couvertureProteines}%</div></div><div className="rounded-lg border p-3"><div className="text-xs text-slate-500">Coût/jour</div><div className="text-lg font-semibold">{formatMontant(bilanMono.cout)}</div></div></div>}

        {/* Enregistrer le plan */}
        <div className="rounded-lg border p-3 space-y-2">
          <div className="text-xs font-semibold text-slate-500 uppercase flex items-center gap-1.5">
            <Save className="h-3.5 w-3.5" /> {editingId ? "Mettre à jour le plan" : "Enregistrer ce plan"}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <Input placeholder="Nom (ex. Laitières en prod.)" value={nom} onChange={(e) => setNom(e.target.value)} className="sm:col-span-2" />
            <select className="h-10 rounded-md border border-slate-300 px-2 bg-white text-sm" value={lotId} onChange={(e) => setLotId(e.target.value)}>
              <option value="">Sans lot</option>
              {lots.map((l) => <option key={l.id} value={l.id}>{l.nom || `Lot #${l.id}`}</option>)}
            </select>
            <select className="h-10 rounded-md border border-slate-300 px-2 bg-white text-sm" value={stade} onChange={(e) => setStade(e.target.value)}>
              {STADES.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}
            </select>
          </div>
          <div className="flex items-center justify-end gap-2">
            {editingId && (
              <Button variant="outline" size="sm" onClick={nouvelleRation}>Nouveau</Button>
            )}
            <Button size="sm" onClick={enregistrerRation} disabled={saving}>
              <Save className="h-4 w-4 mr-1" />{editingId ? "Mettre à jour" : "Enregistrer"}
            </Button>
          </div>
        </div>

        <p className="text-xs text-slate-400">
          Repères INRA caprin indicatifs (entretien 0,033 UFL/kg PV<sup>0,75</sup>, lait 0,44 UFL + 48 g PDI/L à 35 g TB).
          L&apos;apport PDI d&apos;une ration = min(PDIN, PDIE). À ajuster au troupeau et à la qualité réelle des fourrages.
        </p>
      </CardContent>
    </Card>
  )
}
