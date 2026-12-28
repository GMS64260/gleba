"use client"

import { convientAuProfilRation } from "@/lib/elevage/ration-lot"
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
import { ZoneSaisie, usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { useToast } from "@/hooks/use-toast"
import { refusDansDialogue, useVersionFiche } from "@/hooks/use-version-fiche"
import {
  POIDS_VIF_EXEMPLE,
  alimentUtilePourProfil,
  besoinsMonogastrique,
  besoinsRuminant,
  bilanRation,
  bilanRationMonogastrique,
  estProfilRuminant,
  tauxButyreuxReference,
  type ProfilEspeceRation,
  type StadeGestation,
  type LigneRation,
} from "@/lib/elevage/ration"
import { symboleDevise, formatMontantDevise, formatNombre } from "@/lib/format-utils"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { saisieInvalide } from "@/lib/saisie/saisies-invalides"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"

/** Nom de la liste des aliments dans « Listes non chargées ». */
const ALIMENTS = "aliments"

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

type LotOption = { id: number; nom: string | null; especeAnimale?: { id?: string; nom?: string } }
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

const nombreOuTiret = (valeur: number | null, decimales = 0) => (valeur == null ? "—" : formatNombre(valeur, decimales))

const PROFILS: ProfilEspeceRation[] = ["caprin", "ovin", "bovin", "porcin", "volaille", "lapin"]

/** Un apport de la ration. Une valeur inconnue se dit : le total n'est alors qu'un minimum, sans pourcentage. */
function Apport({ titre, valeur, inconnu, couverture, classe, detail }: {
  titre: string
  valeur: string
  /** Au moins un aliment n'a pas cette valeur. */
  inconnu?: boolean
  couverture?: number | null
  classe?: string
  detail?: React.ReactNode
}) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs text-slate-500">{titre}</div>
      <div className="text-lg font-semibold">{inconnu ? `${valeur} ou plus` : valeur}</div>
      {inconnu
        ? <div className="text-xs font-medium text-amber-700">Incomplet</div>
        : couverture !== undefined && <div className={`text-xs font-medium ${classe ?? ""}`}>{couverture != null ? `${couverture} % des besoins` : "—"}</div>}
      {detail && <div className="text-xs text-slate-500">{detail}</div>}
    </div>
  )
}

export function RationSubTab() {
  const peutEcrire = usePeutEcrire()
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  const [aliments, setAliments] = React.useState<Aliment[]>([])
  const [loading, setLoading] = React.useState(true)
  // `null` : poids à saisir. Le champ est affiché pour tous les profils.
  const [poids, setPoids] = React.useState<number | null>(60)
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

  // « Aucun aliment », « aucun plan enregistré » : seulement d'une liste lue.
  const listes = useListesDeChoix(React.useCallback(() => lireListesDeChoix({
    [ALIMENTS]: { url: "/api/elevage/aliments", recevoir: (json) => setAliments(lignesDe<Aliment>(json)) },
    "lots": { url: "/api/elevage/lots?statut=actif", recevoir: (json) => setLots(lignesDe<LotOption>(json)) },
    "plans de ration": { url: "/api/elevage/rations", recevoir: (json) => setRations(lignesDe<RationEnregistree>(json)) },
  }).finally(() => setLoading(false)), []))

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

  // Le poids d'une chèvre ne vaut pas pour une poule : gardé et masqué, il
  // donnait 3 kg d'aliment par jour à une volaille (FB-0U3KFS). Le nouveau
  // profil demande le sien, et repart de son taux butyreux de référence.
  const changerProfil = (profil: ProfilEspeceRation) => {
    if (profil === profilEspece) return
    setProfilEspece(profil)
    setPoids(null)
    // Le lot de chèvres ne suit pas une ration devenue celle des volailles.
    setLotId((id) => { const lot = lots.find((l) => String(l.id) === id); return lot && !convientAuProfilRation(lot, profil) ? "" : id })
    if (estProfilRuminant(profil)) setTb(tauxButyreuxReference(profil))
  }

  const enregistrerRation = async () => {
    if (saisieInvalide()) return
    if (!nom.trim()) { toast({ variant: "destructive", title: "Nom requis", description: "Donnez un nom au plan (ex. « Laitières en production »)." }); return }
    if (!(poids !== null && poids > 0)) {
      toast({ variant: "destructive", title: "Poids vif requis", description: "Indiquez le poids vif d'un animal : les besoins en dépendent." })
      return
    }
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

  const estRuminant = estProfilRuminant(profilEspece)
  const poidsConnu = poids !== null && poids > 0 ? poids : null
  const besoins = React.useMemo(() => estProfilRuminant(profilEspece) && poidsConnu !== null
    ? besoinsRuminant(profilEspece, { poidsVif: poidsConnu, litresLait: lait, tauxButyreux: tb, stadeGestation: gestation })
    : null, [profilEspece, poidsConnu, lait, tb, gestation])
  const besoinsMono = React.useMemo(() => !estProfilRuminant(profilEspece) && poidsConnu !== null
    ? besoinsMonogastrique(profilEspece, poidsConnu)
    : null, [profilEspece, poidsConnu])

  const lignes: LigneRation[] = React.useMemo(
    () =>
      aliments
        .filter((a) => (quantites[a.id] || 0) > 0)
        .map((a) => ({ nom: a.nom, ufl: a.ufl, pdin: a.pdin, pdie: a.pdie, uel: a.uel, prix: a.prix, energie: a.energie, proteines: a.proteines, quantiteKg: quantites[a.id] })),
    [aliments, quantites]
  )
  const bilan = React.useMemo(() => besoins ? bilanRation(lignes, besoins) : null, [lignes, besoins])
  const bilanMono = React.useMemo(() => besoinsMono ? bilanRationMonogastrique(lignes, besoinsMono) : null, [lignes, besoinsMono])

  // Les aliments que ce profil sait lire, et ceux qui sont déjà dans la ration :
  // masqués après un changement de profil, ils comptaient encore dans le total.
  const alimentsRenseignes = aliments.filter((a) => alimentUtilePourProfil(a, profilEspece) || quantites[a.id] != null)
  const inconnus = [
    ...(bilan ? [{ quoi: "UFL", noms: bilan.inconnus.ufl }, { quoi: "PDI", noms: bilan.inconnus.pdi }, { quoi: "prix", noms: bilan.inconnus.prix }] : []),
    ...(bilanMono ? [{ quoi: "énergie", noms: bilanMono.inconnus.energie }, { quoi: "protéines", noms: bilanMono.inconnus.proteines }, { quoi: "prix", noms: bilanMono.inconnus.prix }] : []),
  ].filter((manque) => manque.noms.length > 0)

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
        <ListesNonLues listes={listes} suite="" />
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
                    {peutEcrire && (
                      <button onClick={() => supprimerRation(r)} className="text-slate-400 hover:text-red-600" title="Supprimer" aria-label={`Supprimer le plan ${r.nom}`}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Profil animal */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div>
            <Label className="text-xs" htmlFor="ration-profil">Catégorie nutritionnelle</Label>
            <select id="ration-profil" className="block h-10 w-full rounded-md border border-slate-300 px-2 bg-white text-sm" value={profilEspece} onChange={(e) => changerProfil(e.target.value as ProfilEspeceRation)}>
              {PROFILS.map((p) => <option value={p} key={p}>{p}</option>)}
            </select>
          </div>
          <div>
            <Label className="text-xs" htmlFor="ration-poids">Poids vif (kg)</Label>
            <ChampNombre
              id="ration-poids"
              min="0"
              step="any"
              value={poids ?? ""}
              placeholder={`ex. ${POIDS_VIF_EXEMPLE[profilEspece]}`}
              onChange={(e) => setPoids(e.target.value === "" ? null : Number(e.target.value))}
            />
          </div>
          {estRuminant && <div>
            <Label className="text-xs" htmlFor="ration-lait">Lait (L/j)</Label>
            <ChampNombre id="ration-lait" min="0" step="any" value={lait} onChange={(e) => setLait(parseFloat(e.target.value) || 0)} />
          </div>}
          {estRuminant && <div>
            <Label className="text-xs" htmlFor="ration-tb">TB (g/L)</Label>
            <ChampNombre id="ration-tb" min="20" step="any" value={tb} onChange={(e) => setTb(parseFloat(e.target.value) || 0)} />
          </div>}
          {estRuminant && <div>
            <Label className="text-xs" htmlFor="ration-gestation">Gestation</Label>
            <select
              id="ration-gestation"
              className="block h-10 w-full rounded-md border border-slate-300 px-2 bg-white text-sm"
              value={gestation}
              onChange={(e) => setGestation(e.target.value as StadeGestation)}
            >
              <option value="aucune">Aucune</option>
              <option value="gestation_moyenne">Moyenne (~4e mois)</option>
              <option value="gestation_finale">Finale (dernier mois)</option>
            </select>
          </div>}
        </div>

        {/* Besoins */}
        {poidsConnu === null && (
          <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            Indiquez le poids vif d&apos;un animal pour calculer ses besoins.
          </p>
        )}
        {besoins && <div className="rounded-lg border p-3 bg-slate-50">
          <div className="text-xs font-semibold text-slate-500 uppercase mb-1">Besoins journaliers d&apos;un animal</div>
          <div className="flex flex-wrap gap-4 text-sm">
            <span><b>{formatNombre(besoins.ufl, 2)}</b> UFL</span>
            <span><b>{formatNombre(besoins.pdi)}</b> g PDI</span>
            <span className="text-slate-500">
              (entretien {formatNombre(besoins.detail.entretien.ufl, 2)} UFL · lait {formatNombre(besoins.detail.lait.ufl, 2)} UFL
              {besoins.detail.gestation.ufl > 0 ? ` · gestation ${formatNombre(besoins.detail.gestation.ufl, 2)} UFL` : ""})
            </span>
          </div>
        </div>}
        {besoinsMono && <div className="rounded-lg border p-3 bg-slate-50">
          <div className="text-xs font-semibold text-slate-500 uppercase mb-1">Repères journaliers d&apos;un animal</div>
          <div className="flex flex-wrap gap-4 text-sm">
            <span><b>{formatNombre(besoinsMono.ingestionKg, 2)}</b> kg d’aliment</span>
            <span><b>{formatNombre(besoinsMono.energieKcal)}</b> kcal</span>
            <span><b>{formatNombre(besoinsMono.proteinesG)}</b> g protéines</span>
          </div>
          <p className="text-xs text-muted-foreground mt-2">Repère de formulation à confirmer selon âge, souche, objectif de croissance et aliment utilisé.</p>
        </div>}

        {/* Composition de la ration */}
        {loading ? (
          <div className="text-sm text-slate-500">Chargement des aliments…</div>
        ) : listes.nonLues.includes(ALIMENTS) ? null : alimentsRenseignes.length === 0 ? (
          <div className="text-sm text-slate-500 bg-amber-50 border border-amber-200 p-3 rounded flex gap-2">
            <Info className="h-4 w-4 flex-shrink-0 mt-0.5" />
            {estRuminant
              ? "Aucun aliment ne porte de valeurs INRA (UFL/PDI)."
              : "Aucun aliment ne porte d'énergie ni de protéines."}{" "}
            Créez les vôtres avec ces valeurs (onglet Stocks, bouton Ajouter) pour composer une ration.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="border-b">
                <tr>
                  <th className="p-2 text-left">Aliment</th>
                  <th className="p-2 text-right">{estRuminant ? "UFL/kg" : "kcal/kg"}</th>
                  <th className="p-2 text-right">{estRuminant ? "PDIN/PDIE" : "Protéines (%)"}</th>
                  <th className="p-2 text-right">{symbole}/kg</th>
                  <th className="p-2 text-right w-28">Quantité (kg)</th>
                </tr>
              </thead>
              <tbody>
                {alimentsRenseignes.map((a) => (
                  <tr key={a.id} className="border-b hover:bg-slate-50">
                    <td className="p-2 font-medium">{a.nom}</td>
                    <td className="p-2 text-right text-slate-600">{estRuminant ? nombreOuTiret(a.ufl, 2) : nombreOuTiret(a.energie)}</td>
                    <td className="p-2 text-right text-slate-600">{estRuminant ? `${nombreOuTiret(a.pdin)} / ${nombreOuTiret(a.pdie)}` : nombreOuTiret(a.proteines, 1)}</td>
                    <td className="p-2 text-right text-slate-600">{a.prix != null ? formatNombre(a.prix, 2) : "—"}</td>
                    <td className="p-2 text-right">
                      <ChampNombre
                        min="0"
                        step="any"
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
          <Apport titre="Apport UFL" valeur={formatNombre(bilan.ufl, 2)} inconnu={bilan.inconnus.ufl.length > 0} couverture={bilan.couvertureUFL} classe={couvClass(bilan.couvertureUFL)} />
          <Apport titre="Apport PDI" valeur={`${formatNombre(bilan.pdi)} g`} inconnu={bilan.inconnus.pdi.length > 0} couverture={bilan.couverturePDI} classe={couvClass(bilan.couverturePDI)} />
          <Apport
            titre="Équilibre PDIN/PDIE"
            valeur={bilan.inconnus.pdi.length > 0 ? "—" : `${formatNombre(bilan.pdin)} / ${formatNombre(bilan.pdie)}`}
            detail={bilan.inconnus.pdi.length > 0 ? "valeurs incomplètes" : bilan.equilibrePDIN_PDIE === "équilibré" ? "équilibré" : `limité par ${bilan.equilibrePDIN_PDIE}`}
          />
          <Apport titre="Coût ration / jour" valeur={formatMontant(bilan.cout)} inconnu={bilan.inconnus.prix.length > 0} detail={bilan.uel > 0 ? `${formatNombre(bilan.uel, 2)} UEL` : undefined} />
        </div>}
        {bilanMono && <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Apport titre="Ingestion" valeur={`${formatNombre(bilanMono.ingestionKg, 2)} kg`} />
          <Apport titre="Énergie" valeur={`${formatNombre(bilanMono.energieKcal)} kcal`} inconnu={bilanMono.inconnus.energie.length > 0} couverture={bilanMono.couvertureEnergie} classe={couvClass(bilanMono.couvertureEnergie)} />
          <Apport titre="Protéines" valeur={`${formatNombre(bilanMono.proteinesG)} g`} inconnu={bilanMono.inconnus.proteines.length > 0} couverture={bilanMono.couvertureProteines} classe={couvClass(bilanMono.couvertureProteines)} />
          <Apport titre="Coût ration / jour" valeur={formatMontant(bilanMono.cout)} inconnu={bilanMono.inconnus.prix.length > 0} />
        </div>}
        {inconnus.length > 0 && (
          <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-medium">Bilan incomplet : des valeurs manquent.</p>
            <ul className="mt-1 list-disc pl-5">
              {inconnus.map(({ quoi, noms }) => <li key={quoi}>{quoi} : {noms.join(", ")}</li>)}
            </ul>
          </div>
        )}

        {/* Enregistrer le plan */}
        <div className="rounded-lg border p-3 space-y-2">
          <div className="text-xs font-semibold text-slate-500 uppercase flex items-center gap-1.5">
            <Save className="h-3.5 w-3.5" /> {editingId ? "Mettre à jour le plan" : "Enregistrer ce plan"}
          </div>
          <ZoneSaisie espace="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <Input placeholder="Nom (ex. Laitières en prod.)" aria-label="Nom du plan" value={nom} onChange={(e) => setNom(e.target.value)} className="sm:col-span-2" />
              <select aria-label="Lot" className="h-10 rounded-md border border-slate-300 px-2 bg-white text-sm" value={lotId} onChange={(e) => setLotId(e.target.value)}>
                <option value="">Sans lot</option>
                {lots.filter((l) => convientAuProfilRation(l, profilEspece)).map((l) => <option key={l.id} value={l.id}>{l.nom || `Lot #${l.id}`}</option>)}
                {/* Plan ancien : son lot reste nommé, même s'il n'est plus proposable. */}
                {lots.filter((l) => String(l.id) === lotId && !convientAuProfilRation(l, profilEspece)).map((l) => <option key={l.id} value={l.id}>{l.nom || `Lot #${l.id}`} (autre espèce que ce profil)</option>)}
              </select>
              <select aria-label="Stade" className="h-10 rounded-md border border-slate-300 px-2 bg-white text-sm" value={stade} onChange={(e) => setStade(e.target.value)}>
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
          </ZoneSaisie>
        </div>

        {estRuminant && <p className="text-xs text-slate-500">
          {profilEspece === "caprin" && <>Repères INRA caprin indicatifs (entretien 0,033 UFL/kg PV<sup>0,75</sup>, lait 0,44 UFL + 48 g PDI/L à 35 g TB). </>}
          L&apos;apport PDI d&apos;une ration = min(PDIN, PDIE). À ajuster au troupeau et à la qualité réelle des fourrages.
        </p>}
      </CardContent>
    </Card>
  )
}
