"use client"

/**
 * Sous-onglet Cave / affinage — PROMPT 27.
 * Inventaire des lots de fromage : stock restant, DLC/DLUO, valorisation,
 * sorties de cave (vente/perte/don) et cycle de vie (affinage → prêt → écoulé).
 */

import { LienSuiviLot } from "@/components/blocage/LienSuiviLot"
import * as React from "react"
import { ChampsEncaissement } from "@/components/comptabilite/ChampsEncaissement"
import { encaissementVenteInitial } from "@/lib/comptabilite/encaissement-vente"
import { arrondiEuros } from "@/lib/comptabilite/arrondi"
import { Warehouse, ArrowDownToLine, AlertTriangle, Pencil } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { ChampDecimal, ChampNombre } from "@/components/ui/champ-decimal"
import { lireNombreSaisi } from "@/lib/saisie/nombre"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useToast } from "@/hooks/use-toast"
import { envoiIncertain, garderSousPortee, STATUTS_SANS_VERDICT } from "@/lib/creation-cliente"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { demainLocalISO, formatMontantDevise, formatNombre, symboleDevise, todayLocalISO } from "@/lib/format-utils"
import { useDevise } from "@/hooks/use-devise"
import { envoyerAvecConfirmationLait } from "@/lib/elevage/confirmation-lait"
import { MESSAGE_SORTIE_STOCK_FUTURE, MESSAGE_VENTE_FUTURE } from "@/lib/interventions/date-realisee"
import { jourCivilStocke, libelleJourCivil } from "@/lib/jour-civil"
import { correctionDateLimite, dateLimiteDuLot, dluoMasquee, erreurSaisieDateLimite, jourFrancais, libelleDateLimite, type TypeDateLimite } from "@/lib/elevage/date-limite-fromage"
import { formatSortieFromage, type SortieFromageFaite } from "@/lib/elevage/message-fromages-ecartes"
import { exigerReponse, LISTE_NON_CHARGEE } from "@/lib/elevage/liste-non-chargee"
import { ChampDateLimiteFromage } from "./ChampDateLimiteFromage"

type LotCave = {
  id: string
  numeroLot: string
  typeFromage: string
  dateFabrication: string
  etat: string
  echeanceType: "DLC" | "DLUO" | null
  joursRestants: number | null
  dlc: string | null
  dluo: string | null
  nbPiecesInitial: number
  stockPieces: number
  stockKg: number
  /** Lot sorti en partie au poids : pièces encore entières, estimées ; `null` si le compte fait foi. */
  piecesEntieres?: number | null
  /** Le lot contient une traite écartée depuis sa fabrication. */
  avertissementLait?: string | null
  /** Lot bloqué à la main, lui-même ou par une de ses traites. */
  blocage?: string | null
  /** Où sont parties les pièces d'un lot au lait écarté. */
  sortiesLaitEcarte?: SortieFromageFaite[]
  // Prix moyen constaté des ventes du lot, dans leur unité (règle :
  // src/lib/elevage/cave-fromage.ts).
  prixConstate: number | null
  unitePrixConstate: "piece" | "kg" | null
  valorisation: number | null
  avertissementValorisation?: string | null
}
const ETAT_BADGE: Record<string, string> = {
  affinage: "bg-amber-100 text-amber-800 border-amber-200",
  pret: "bg-emerald-100 text-emerald-800 border-emerald-200",
  ecoule: "bg-slate-100 text-slate-600 border-slate-200",
}
const ETAT_LABEL: Record<string, string> = { affinage: "En affinage", pret: "Prêt", ecoule: "Écoulé" }
const TYPES_SORTIE = [
  { v: "sortie_vente", l: "Vente" },
  { v: "sortie_perte", l: "Perte" },
  { v: "sortie_don", l: "Don" },
  { v: "ajustement", l: "Ajustement" },
]

const piecesEntieresLisibles = (n: number) =>
  `${n > 1 ? `environ ${n} entières` : n === 1 ? "environ une entière" : "sans doute aucune entière"}, d’après le poids`

export function AffinageSubTab() {
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const montant = (valeur: number) => devise === null ? "—" : formatMontantDevise(valeur, devise)
  const { toast } = useToast()
  const peutEcrire = usePeutEcrire()
  const [lots, setLots] = React.useState<LotCave[]>([])
  const [stats, setStats] = React.useState<{ nbLots: number; nbLotsMasques?: number; nbLotsMasquesLaitEcarte?: number; stockPiecesTotal: number; stockKgTotal: number; valorisationTotale: number; nbAlerteDlc: number } | null>(null)
  const [inclureEcoules, setInclureEcoules] = React.useState(false)
  const [loading, setLoading] = React.useState(true)
  const [sortie, setSortie] = React.useState<LotCave | null>(null)
  const [lotDateLimite, setLotDateLimite] = React.useState<LotCave | null>(null)
  const [form, setForm] = React.useState({ date: todayLocalISO(), type: "sortie_vente", nbPieces: "", poidsKg: "", prixUnitaire: "", client: "", notes: "", ...encaissementVenteInitial() })
  const resetForm = () => setForm({ date: todayLocalISO(), type: "sortie_vente", nbPieces: "", poidsKg: "", prixUnitaire: "", client: "", notes: "", ...encaissementVenteInitial() })

  const [nonCharge, setNonCharge] = React.useState(false)

  const reload = React.useCallback(() => {
    setLoading(true)
    fetch(`/api/elevage/affinage?inclureEcoules=${inclureEcoules ? "1" : "0"}`)
      .then((r) => { exigerReponse(r); return r.json() })
      .then((j) => { if (j.porteeVente) garderSousPortee('/api/elevage/ventes', j.porteeVente); setLots(j.data || []); setStats(j.stats || null); setNonCharge(false) })
      .catch(() => { setLots([]); setStats(null); setNonCharge(true) })
      .finally(() => setLoading(false))
  }, [inclureEcoules])
  React.useEffect(() => { reload() }, [reload])

  const changerEtat = async (l: LotCave, etat: string) => {
    try {
      const r = await fetch("/api/elevage/affinage", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: l.id, etat }) })
      if (!r.ok) {
        // Refus expliqué par le serveur (lot emporté au marché, par exemple).
        const corps = await r.json().catch(() => null)
        toast({ variant: "destructive", title: "État non modifié", description: corps?.error || "L'état du lot n'a pas pu être modifié." })
      }
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "L'état du lot n'a pas pu être modifié. Vérifiez la connexion." })
    }
    reload()
  }

  // Un seul envoi à la fois : sans garde, deux appuis sur « Enregistrer » (réseau
  // lent) créaient deux ventes, deux sorties de cave et deux recettes. Le verrou
  // de stock côté serveur ne refuse le second envoi que si le stock manque.
  const [saving, setSaving] = React.useState(false)
  const envoiEnCours = React.useRef(false)
  const submitSortie = async () => {
    if (!sortie || envoiEnCours.current) return
    envoiEnCours.current = true
    setSaving(true)
    try {
      await envoyerSortie()
    } catch (e) {
      // Réponse non reçue : la sortie est peut-être enregistrée. La cave se relit derrière la saisie.
      const sansReponse = envoiIncertain(e)
      toast({
        variant: "destructive",
        title: sansReponse ? "Réponse non reçue" : "Erreur",
        description: sansReponse
          ? "La sortie est peut-être enregistrée : la cave se relit, vérifiez-la avant de recommencer. Un nouvel essai avec les mêmes valeurs ne sera pas compté deux fois sans vous le demander."
          : "La sortie n'a pas pu être enregistrée. Vérifiez la connexion et la cave avant de recommencer.",
        ...(sansReponse ? { duration: 30_000 } : {}),
      })
      if (sansReponse) reload()
    } finally {
      envoiEnCours.current = false
      setSaving(false)
    }
  }

  const envoyerSortie = async () => {
    if (!sortie) return
    // D386 — « 2,50 » se lit comme « 2.50 » (le champ numérique avalait la virgule).
    const nbPieces = Number(form.nbPieces) || 0
    const poidsLu = lireNombreSaisi(form.poidsKg)
    if (Number.isNaN(poidsLu)) { toast({ variant: "destructive", title: "Poids à vérifier", description: "Ce poids est illisible. Exemple de saisie : 1,6. Rien n’est sorti de la cave." }); return }
    const poidsKg = poidsLu ?? 0

    // Une VENTE passe par l'endpoint ventes (type 'fromage') : il décrémente la
    // cave, enregistre la recette en compta ET trace le lot — une seule action.
    // Les autres sorties (perte/don/ajustement) restent de simples mouvements.
    if (form.type === "sortie_vente") {
      const prixUnitaire = lireNombreSaisi(form.prixUnitaire) ?? NaN
      if (!(prixUnitaire > 0)) { toast({ variant: "destructive", title: "Prix requis", description: "Saisissez un prix unitaire pour une vente." }); return }
      // La vente porte sur UNE dimension : au poids (kg) OU à la pièce.
      if (poidsKg > 0 && nbPieces > 0) { toast({ variant: "destructive", title: "Une seule unité", description: "Vendez soit au poids (kg), soit à la pièce — pas les deux." }); return }
      const enKg = poidsKg > 0
      const quantite = enKg ? poidsKg : nbPieces
      if (!(quantite > 0)) { toast({ variant: "destructive", title: "Quantité requise", description: "Indiquez les pièces ou le poids vendus." }); return }
      if (form.date > demainLocalISO()) { toast({ variant: "destructive", title: "Date à corriger", description: MESSAGE_VENTE_FUTURE }); return }
      // Un lot qui contient du lait écarté, ou promis à la boutique, demande une
      // confirmation (422 `FROMAGE_LAIT_ECARTE`, `STOCK_PROMIS_BOUTIQUE`) : la
      // vente repart confirmée, ou la saisie reste ouverte.
      const envoi = await envoyerAvecConfirmationLait((_confirmer, confirmations) => fetch("/api/elevage/ventes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: form.date,
          type: "fromage",
          description: `${sortie.typeFromage} — ${sortie.numeroLot}`,
          quantite,
          unite: enKg ? "kg" : "pièce",
          prixUnitaire,
          client: form.client || null,
          lotFromageId: sortie.id,
          paye: form.paye,
          modeReglement: form.modeReglement || null,
          ...(confirmations.laitEcarte ? { confirmerLaitEcarte: true } : {}),
          ...(confirmations.stockPromis ? { confirmerStockPromis: true } : {}),
        }),
      }), { libelleConfirmerStockPromis: "Vendre quand même" })
      if (!envoi) return
      const { res, json: j } = envoi
      // Une passerelle qui répond à la place du serveur ne dit pas si la vente est enregistrée.
      if (STATUTS_SANS_VERDICT.includes(res.status)) throw new TypeError("Réponse de passerelle")
      if (!res.ok) { toast({ variant: "destructive", title: "Erreur", description: j.error }); return }
      toast({ title: "Vente enregistrée", description: `${formatNombre(quantite, 3)} ${enKg ? "kg" : "pièce(s)"} · ${montant(arrondiEuros(quantite * prixUnitaire))}` })
      setSortie(null); resetForm(); reload()
      return
    }

    if (!(nbPieces > 0 || poidsKg > 0)) { toast({ variant: "destructive", title: "Quantité requise", description: "Indiquez les pièces ou le poids sortis de la cave." }); return }
    // FB-KY5BSB : hors d'un formulaire, la limite du champ n'arrête rien. Une
    // perte datée de demain partait, et le serveur, qui garde un jour de marge
    // pour l'Outre-mer, l'acceptait : la cave baissait dès aujourd'hui.
    if (form.date > todayLocalISO()) { toast({ variant: "destructive", title: "Date à corriger", description: MESSAGE_SORTIE_STOCK_FUTURE }); return }
    const res = await fetch("/api/elevage/mouvements-fromage", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lotFromageId: sortie.id, date: form.date, type: form.type, nbPieces, poidsKg, notes: form.notes || null }),
    })
    if (STATUTS_SANS_VERDICT.includes(res.status)) throw new TypeError("Réponse de passerelle")
    const j = await res.json()
    if (!res.ok) { toast({ variant: "destructive", title: "Erreur", description: j.error }); return }
    toast({ title: "Sortie enregistrée" })
    setSortie(null); resetForm(); reload()
  }

  const dlcClass = (j: number | null) => (j == null ? "" : j < 0 ? "text-red-700 font-semibold" : j <= 7 ? "text-amber-700 font-semibold" : "text-slate-600")

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <CardTitle className="flex items-center gap-2"><Warehouse className="h-5 w-5 text-amber-700" />Cave d&apos;affinage</CardTitle>
            <CardDescription>Inventaire des lots : stock restant, échéance DLC/DLUO, valorisation et sorties.</CardDescription>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            {!inclureEcoules && (stats?.nbLotsMasques ?? 0) > 0 && (
              <span className="text-xs text-slate-500" data-testid="lots-masques">
                {stats?.nbLotsMasques} lot(s) écoulé(s) ou épuisé(s) masqué(s)
                {!!stats?.nbLotsMasquesLaitEcarte && <span className="text-amber-700">, dont {stats.nbLotsMasquesLaitEcarte} au lait écarté</span>}
              </span>
            )}
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input type="checkbox" checked={inclureEcoules} onChange={(e) => setInclureEcoules(e.target.checked)} />
              Inclure les lots écoulés
            </label>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-lg border p-3"><div className="text-xs text-slate-500">Lots en stock</div><div className="text-xl font-semibold">{stats.nbLots}</div></div>
            <div className="rounded-lg border p-3"><div className="text-xs text-slate-500">Pièces / poids</div><div className="text-xl font-semibold">{stats.stockPiecesTotal} <span className="text-sm text-slate-400">pc</span> · {formatNombre(stats.stockKgTotal, 3)} <span className="text-sm text-slate-400">kg</span></div></div>
            <div className="rounded-lg border p-3"><div className="text-xs text-slate-500">Valorisation stock</div><div className="text-xl font-semibold">{montant(stats.valorisationTotale)}</div></div>
            <div className={`rounded-lg border p-3 ${stats.nbAlerteDlc > 0 ? "border-red-200 bg-red-50" : ""}`}><div className="text-xs text-slate-500 flex items-center gap-1">{stats.nbAlerteDlc > 0 && <AlertTriangle className="h-3 w-3 text-red-600" />}Échéance ≤ 7 j</div><div className={`text-xl font-semibold ${stats.nbAlerteDlc > 0 ? "text-red-700" : ""}`}>{stats.nbAlerteDlc}</div></div>
          </div>
        )}

        {loading ? (
          <div className="text-sm text-slate-500">Chargement…</div>
        ) : lots.length === 0 ? (
          <div className="text-sm text-slate-500 bg-slate-50 p-4 rounded">{nonCharge ? LISTE_NON_CHARGEE : "Aucun lot en cave. Les fabrications (onglet Fabrications) alimentent l'inventaire."}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="border-b">
                <tr>
                  <th className="p-2 text-left">Lot</th>
                  <th className="p-2 text-left">Type</th>
                  <th className="p-2 text-center">État</th>
                  <th className="p-2 text-right">Stock</th>
                  <th className="p-2 text-right">Échéance</th>
                  <th className="p-2 text-right">Valorisation</th>
                  <th className="p-2"></th>
                </tr>
              </thead>
              <tbody>
                {lots.map((l) => (
                  <tr key={l.id} className="border-b hover:bg-slate-50">
                    <td className="p-2 font-mono text-xs">
                      {l.numeroLot}
                      <span className="block font-sans"><LienSuiviLot type="fromage" id={l.id} nom={l.numeroLot} /></span>
                      {l.blocage && <span className="mt-0.5 block max-w-64 font-sans text-xs text-red-700">{l.blocage}</span>}
                      {l.avertissementLait && (
                        <span className="mt-0.5 block max-w-56 font-sans text-xs text-amber-700" data-testid="lait-ecarte">{l.avertissementLait}</span>
                      )}
                      {!!l.sortiesLaitEcarte?.length && (
                        <details className="mt-1 max-w-64 font-sans text-xs text-slate-700">
                          <summary className="cursor-pointer rounded py-1 font-medium underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Déjà sorti de la cave ({l.sortiesLaitEcarte.length})</summary>
                          <ul className="list-disc space-y-0.5 pl-4">{l.sortiesLaitEcarte.map((s) => <li key={s.origine}>{formatSortieFromage(s)}</li>)}</ul>
                        </details>
                      )}
                    </td>
                    <td className="p-2">{l.typeFromage}</td>
                    <td className="p-2 text-center">
                      <select
                        className={`text-xs rounded border px-1 py-0.5 ${ETAT_BADGE[l.etat] || ""}`}
                        value={l.etat}
                        aria-label={`État du lot ${l.numeroLot}`}
                        disabled={!peutEcrire}
                        onChange={(e) => changerEtat(l, e.target.value)}
                      >
                        {Object.keys(ETAT_LABEL).map((k) => <option key={k} value={k}>{ETAT_LABEL[k]}</option>)}
                      </select>
                    </td>
                    <td className="p-2 text-right">
                      {l.stockPieces} pc · {formatNombre(l.stockKg, 3)} kg
                      {l.piecesEntieres != null && l.stockPieces > 0 && (
                        <span className="block text-xs text-amber-700" data-testid="pieces-entieres">{piecesEntieresLisibles(l.piecesEntieres)}</span>
                      )}
                    </td>
                    <td className="p-2 text-right whitespace-nowrap">
                      {l.echeanceType ? (
                        <span className={dlcClass(l.joursRestants)} title={libelleDateLimite(l) ?? undefined}>
                          {l.echeanceType} {l.joursRestants != null ? (l.joursRestants < 0 ? `dépassée` : `${l.joursRestants} j`) : ""}
                        </span>
                      ) : "—"}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="ml-1 h-7 w-7 p-0"
                        title="Saisir ou corriger la date limite"
                        aria-label={`Date limite du lot ${l.numeroLot}`}
                        onClick={() => setLotDateLimite(l)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                    <td className="p-2 text-right">
                      {l.valorisation != null ? montant(l.valorisation) : "—"}
                      {l.avertissementValorisation && <span className="block text-xs text-amber-700">{l.avertissementValorisation}</span>}
                      {l.prixConstate != null && l.unitePrixConstate && (
                        <span className="block text-xs text-slate-500" data-testid="prix-constate">
                          {l.prixConstate.toLocaleString("fr-FR")} {symbole}/{l.unitePrixConstate === "piece" ? "pièce" : "kg"}
                        </span>
                      )}
                    </td>
                    <td className="p-2 text-right">
                      <Button variant="outline" size="sm" onClick={() => { resetForm(); setSortie(l) }} disabled={l.stockPieces <= 0 && l.stockKg <= 0}>
                        <ArrowDownToLine className="h-4 w-4 mr-1" />Sortie
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-slate-400 mt-2">Stock = fabrication − sorties ; une sortie à la pièce sans pesée retire le poids moyen d&apos;une pièce. Après une sortie au poids seul, le nombre de pièces entières est estimé d&apos;après le poids restant : la boutique en ligne ne propose que celles-là. Valorisation au prix de vente moyen constaté du lot, dans son unité (pièce ou kg). DLC pour le frais, DLUO sinon.</p>
          </div>
        )}
      </CardContent>

      <Dialog open={sortie != null} onOpenChange={(o) => !o && setSortie(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Sortie de cave — {sortie?.numeroLot}</DialogTitle>
            <DialogDescription>Stock restant : {sortie?.stockPieces} pièces · {formatNombre(sortie?.stockKg ?? 0, 3)} kg</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div><Label htmlFor="sortie-cave-date">Date</Label><Input id="sortie-cave-date" type="date" required min={sortie ? jourCivilStocke(sortie.dateFabrication) ?? undefined : undefined} max={form.type === "sortie_vente" ? demainLocalISO() : todayLocalISO()} value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} /></div>
              <div><Label htmlFor="sortie-cave-type">Type</Label><select id="sortie-cave-type" className="block h-10 w-full rounded-md border border-slate-300 px-2 bg-white" value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}>{TYPES_SORTIE.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}</select></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label htmlFor="sortie-cave-pieces">Pièces</Label><ChampNombre id="sortie-cave-pieces" entier min="0" value={form.nbPieces} onChange={(e) => setForm((f) => ({ ...f, nbPieces: e.target.value }))} /></div>
              <div><Label htmlFor="sortie-cave-poids">Poids (kg)</Label><ChampDecimal id="sortie-cave-poids" name="poidsKg" value={form.poidsKg} onValeur={(v) => setForm((f) => ({ ...f, poidsKg: v }))} /></div>
            </div>
            {form.type === "sortie_vente" ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div><Label htmlFor="sortie-cave-prix">Prix unitaire ({symbole})</Label><ChampDecimal id="sortie-cave-prix" name="prixUnitaire" placeholder="par pièce ou par kg" value={form.prixUnitaire} onValeur={(v) => setForm((f) => ({ ...f, prixUnitaire: v }))} /></div>
                  <div><Label>Client (optionnel)</Label><Input value={form.client} onChange={(e) => setForm((f) => ({ ...f, client: e.target.value }))} /></div>
                </div>
                {/* Revue du 2026-12-19 : ressaisir ici une commande en ligne déjà
                    encaissée créait une seconde recette. */}
                <p className="text-xs text-muted-foreground">
                  Une vente déjà encaissée par la boutique en ligne est déjà en comptabilité : ne la saisissez pas ici en « Vente », la recette serait comptée deux fois. Un produit de la boutique relié à ce type de fromage sort lui-même ses pièces de la cave.
                </p>
                <ChampsEncaissement
                  idPrefix="cave-vente"
                  value={form}
                  onChange={(changement) => setForm(f => ({ ...f, ...changement }))}
                />
                {(lireNombreSaisi(form.prixUnitaire) || 0) > 0 && (Number(form.nbPieces) > 0 || (lireNombreSaisi(form.poidsKg) || 0) > 0) && (
                  <p className="text-xs text-emerald-700">
                    Recette : {montant(arrondiEuros(((lireNombreSaisi(form.poidsKg) || 0) > 0 ? lireNombreSaisi(form.poidsKg)! : Number(form.nbPieces)) * (lireNombreSaisi(form.prixUnitaire) || 0)))}, enregistrée en comptabilité et déduite du stock de cave.
                  </p>
                )}
              </>
            ) : (
              <div><Label>Notes</Label><Textarea rows={2} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} /></div>
            )}
          </div>
          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => setSortie(null)} disabled={saving}>Annuler</Button>
            <Button onClick={submitSortie} disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer"}</Button>
          </div>
        </DialogContent>
      </Dialog>

      <DialogueDateLimiteLot
        lot={lotDateLimite}
        onFermer={() => setLotDateLimite(null)}
        onEnregistre={() => { setLotDateLimite(null); reload() }}
      />
    </Card>
  )
}

/**
 * Saisie ou correction de la date limite d'un lot en cave (revue du
 * 2026-12-19 : aucun écran ne permettait de saisir une DLC). Passe par
 * `PATCH /api/elevage/affinage`, qui refuse une date antérieure à la
 * fabrication et un lot emporté au marché. Seul le changement est envoyé.
 */
export function DialogueDateLimiteLot(props: {
  lot: Pick<LotCave, "id" | "numeroLot" | "dateFabrication" | "dlc" | "dluo"> | null
  onFermer: () => void
  onEnregistre: () => void
}) {
  const { toast } = useToast()
  const { lot } = props
  const [type, setType] = React.useState<TypeDateLimite | "">("")
  const [jour, setJour] = React.useState("")
  const [envoi, setEnvoi] = React.useState(false)
  const [erreur, setErreur] = React.useState<string | null>(null)
  React.useEffect(() => {
    const actuelle = lot ? dateLimiteDuLot(lot) : null
    setType(actuelle?.type ?? "")
    setJour(actuelle?.jour ?? "")
    setErreur(null)
  }, [lot])

  const jourFabrication = lot ? jourCivilStocke(lot.dateFabrication) : null
  const erreurSaisie = erreurSaisieDateLimite(type, jour, jourFabrication)
  const masquee = lot ? dluoMasquee(lot) : null

  const enregistrer = async () => {
    if (!lot || erreurSaisie || envoi) return
    const corps = correctionDateLimite(lot, type, jour)
    if (!corps) { props.onFermer(); return }
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await fetch("/api/elevage/affinage", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: lot.id, ...corps }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok) {
        setErreur(json?.error || "Date limite non enregistrée.")
        return
      }
      // Commandes payées, déjà servies avec ce lot et pas encore remises (revue
      // du 2026-12-19) : l'éleveur ne l'apprenait qu'au refus de la livraison.
      const aRevoir: string[] = Array.isArray(json?.commandesARevoir) ? json.commandesARevoir : []
      toast(aRevoir.length > 0
        ? { variant: "destructive", duration: 20000, title: `Date limite enregistrée, ${aRevoir.length > 1 ? "commandes" : "commande"} à revoir`, description: `La boutique a déjà servi ce lot : ${aRevoir.join(", ")}. Revoyez ${aRevoir.length > 1 ? "ces commandes" : "cette commande"} dans Boutique > Commandes avant de ${aRevoir.length > 1 ? "les" : "la"} remettre.` }
        : { title: "Date limite enregistrée" })
      props.onEnregistre()
    } catch {
      setErreur("Date limite non enregistrée. Vérifiez votre connexion puis réessayez.")
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <Dialog open={lot != null} onOpenChange={(o) => !o && props.onFermer()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Date limite du lot {lot?.numeroLot}</DialogTitle>
          <DialogDescription>
            Fabriqué le {lot ? libelleJourCivil(lot.dateFabrication, { day: "2-digit", month: "2-digit", year: "numeric" }) : ""}. Laissez la date vide pour la retirer.
          </DialogDescription>
        </DialogHeader>
        <form onChange={() => setErreur(null)} noValidate onSubmit={(e) => { e.preventDefault(); void enregistrer() }} className="space-y-3">
          <ChampDateLimiteFromage
            id="cave-date-limite"
            type={type}
            jour={jour}
            jourFabrication={jourFabrication}
            onType={setType}
            onJour={setJour}
          />
          {masquee && type === "dlc" && (
            <p className="text-xs text-amber-700">
              Ce lot porte aussi une DLUO du {jourFrancais(masquee)} : elle sera retirée à l’enregistrement.
            </p>
          )}
          {erreur && <p role="alert" className="text-sm text-red-600">{erreur}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={props.onFermer} disabled={envoi}>Annuler</Button>
            <Button type="submit" disabled={envoi || !!erreurSaisie}>{envoi ? "Enregistrement…" : "Enregistrer la date limite"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
