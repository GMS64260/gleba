"use client"

/**
 * Produits transformés du verger (2026-10-30, retour FB-8CXUUN) : transformer
 * des fruits en stock (jus, compote, confiture…) et suivre le produit obtenu,
 * vendable ensuite par BL ou facture depuis « Ajouter depuis mes stocks ».
 */

import { LienSuiviLot } from "@/components/blocage/LienSuiviLot"
import { jourAffiche, jourCivilStocke } from "@/lib/jour-civil"
import * as React from "react"
import Link from "next/link"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { SelectNatif } from "@/components/ui/select-natif"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { FlaskConical, Plus, Trash2, RotateCcw } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { confirmDialog } from "@/lib/global-dialog"
import { CODE_ENVOI_ANNULE, DEJA_ENREGISTRE } from "@/lib/creation-cliente"
import { CODE_LOT_CHANGE } from "@/lib/api/lot-change"
import { envoyerAvecConfirmationLait } from "@/lib/elevage/confirmation-lait"
import { EchecChargement } from "./EchecChargement"
import { todayLocalISO, formatNombre, symboleDevise } from "@/lib/format-utils"
import { useDevise } from "@/hooks/use-devise"
import { recolteArbreAVenir } from "@/lib/verger/statut-recolte-arbre"
import { cibleDe, type LigneCiblee } from "@/lib/verger/cible"
import { lignesTransformation, nombreSaisi, refusFruitsPerimes } from "@/lib/verger/saisie-transformation"
import { UNITES_PRODUIT_TRANSFORME, TAUX_TVA_PRODUIT_TRANSFORME, PRECISION_TAUX_TRANSFORME } from "@/lib/verger/transformation-options"
import { uniteAccordee } from "@/lib/comptabilite/unites-facture"

interface LotFruit extends LigneCiblee {
  id: number
  /** Version de la fiche : toute correction la change. */
  version?: number
  date: string
  quantite: number
  statut: string
  numLot?: string | null
  stockDisponibleCommercial?: number | null
  datePeremption?: string | null
  /** Délai avant récolte (le produit obtenu en garde le blocage) et lot bloqué à la main. */
  warnings?: string[]
  bloque?: boolean
}

interface LotTransforme {
  id: number
  produit: string
  numLot: string
  date: string
  quantite: number
  unite: string
  stockDisponibleCommercial: number
  datePeremption: string | null
  prixUnitaire: number | null
  tauxTVA: number
  statutBioSnapshot: string | null
  notes: string | null
  annulable: boolean
  /** Pertes et destructions notées sur ce lot. */
  pertes?: { id: string; date: string; quantite: number; notes: string | null }[]
  sources: { id: string; quantite: number; unite: string; sourceNom: string; fruit: { id: number; numLot: string | null; date: string } & LigneCiblee | null }[]
  /** Délai avant récolte de ses fruits ; `bloque` : il court encore. */
  warnings?: string[]
  bloque?: boolean
}

const fmt = (n: number) => formatNombre(n, 3)
const PRODUITS_SUGGERES = ["Jus", "Compote", "Confiture", "Cidre", "Purée", "Fruits séchés", "Coulis", "Gelée"]
const nombre = nombreSaisi
const disponible = (lot: LotFruit) => lot.stockDisponibleCommercial ?? lot.quantite
const nomLotFruit = (lot: LotFruit) =>
  `${cibleDe(lot).espece || cibleDe(lot).nom} · ${cibleDe(lot).nom} · ${jourAffiche(lot.date)}${lot.numLot ? ` · ${lot.numLot}` : ""}`

function formulaireVierge(lotInitialId?: number | null) {
  return {
    sources: [{ fruitId: lotInitialId ? String(lotInitialId) : "", quantite: "" }],
    produit: "",
    quantite: "",
    unite: "bouteille" as string,
    date: todayLocalISO(),
    datePeremption: "",
    prixUnitaire: "",
    tauxTVA: "5.5",
    numLot: "",
    notes: "",
  }
}

const lireLotsFruits = async (): Promise<LotFruit[]> => {
  const r = await fetch("/api/arbres/recoltes?statut=en_stock")
  if (!r.ok) throw new Error()
  return ((await r.json()) as LotFruit[]).filter(l => disponible(l) > 0 && !recolteArbreAVenir(l))
}

/** Dialogue autonome : il charge lui-même les lots de fruits en stock. */
export function TransformationDialog({ open, onOpenChange, lotInitialId, onCree }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  lotInitialId?: number | null
  onCree?: () => void
}) {
  const { toast } = useToast()
  const [lots, setLots] = React.useState<LotFruit[]>([])
  const [form, setForm] = React.useState(() => formulaireVierge(lotInitialId))
  const [envoi, setEnvoi] = React.useState(false)
  const [echec, setEchec] = React.useState(false)
  const cle = React.useRef("")

  React.useEffect(() => {
    if (!open) return
    cle.current = crypto.randomUUID()
    const initial = formulaireVierge(lotInitialId)
    setForm(initial)
    setControle(false)
    let actif = true
    setEchec(false)
    lireLotsFruits().then((enStock) => {
      if (!actif) return
      setLots(enStock)
      // Par défaut, tout le reliquat du lot choisi depuis sa ligne.
      const choisi = enStock.find(l => l.id === lotInitialId)
      if (choisi) setForm(f => ({ ...f, sources: [{ fruitId: String(choisi.id), quantite: String(disponible(choisi)) }] }))
    }).catch(() => { if (actif) { setLots([]); setEchec(true) } })
    return () => { actif = false }
  }, [open, lotInitialId])

  const majSource = (index: number, champ: "fruitId" | "quantite", valeur: string) =>
    setForm(f => ({ ...f, sources: f.sources.map((s, i) => {
      if (i !== index) return s
      if (champ === "fruitId") {
        const lot = lots.find(l => String(l.id) === valeur)
        return { fruitId: valeur, quantite: lot ? String(disponible(lot)) : s.quantite }
      }
      return { ...s, quantite: valeur }
    }) }))

  const { sources, kilos, manque } = lignesTransformation(form.sources)
  // Le refus reste sous la ligne fautive jusqu'à ce qu'elle soit complétée ou retirée.
  const [controle, setControle] = React.useState(false)
  const refus = controle ? manque : null
  // Chaque lot est jugé à la date de transformation saisie, pas à aujourd'hui.
  const perimes = form.sources.map(s => {
    const lot = lots.find(l => String(l.id) === s.fruitId)
    return refusFruitsPerimes(lot && { ...lot, nom: lot.numLot ?? `de ${cibleDe(lot).nom}` }, form.date)
  })
  const lotRefuse = (i: number) => perimes[i] != null || (refus?.index === i && refus.champ === "fruitId")

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (envoi) return
    setControle(true)
    if (manque) {
      document.getElementById(`transfo-${manque.champ === "fruitId" ? "lot" : "kg"}-${manque.index}`)?.focus()
      return
    }
    const perime = perimes.findIndex(Boolean)
    if (perime >= 0) {
      document.getElementById(`transfo-lot-${perime}`)?.focus()
      return
    }
    if (!sources.length) return toast({ variant: "destructive", title: "Choisissez au moins un lot de fruits" })
    if (!form.produit.trim() || !(nombre(form.quantite) > 0)) return toast({ variant: "destructive", title: "Indiquez le produit et la quantité obtenue" })
    setEnvoi(true)
    // « Remplacer » tient en deux requêtes : dès que la première a annulé
    // l'ancien enregistrement, tout message le dit, quelle que soit la suite.
    let premierAnnule = false
    const ANNULE = "Le premier enregistrement a été annulé et ses fruits sont revenus en stock. "
    try {
      const poster = () => envoyerAvecConfirmationLait((_, confirmations) => fetch("/api/arbres/transformations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // La transformation vaut pour les lots affichés : corrigés depuis, rien n'en sort.
          sources: sources.map(s => ({ ...s, versionLue: lots.find(l => l.id === s.fruitId)?.version })),
          confirmerStockPromis: confirmations.stockPromis,
          produit: form.produit.trim(),
          quantite: nombre(form.quantite),
          unite: form.unite,
          date: form.date,
          datePeremption: form.datePeremption || null,
          prixUnitaire: form.prixUnitaire.trim() ? nombre(form.prixUnitaire) : null,
          tauxTVA: Number(form.tauxTVA),
          numLot: form.numLot.trim() || null,
          notes: form.notes.trim() || null,
          cleIdempotence: cle.current,
        }),
      }), { libelleConfirmerStockPromis: "Transformer quand même" })
      let reponse = await poster()
      if (!reponse) return
      if (reponse.res.status === 409 && reponse.json.code === DEJA_ENREGISTRE) {
        // Après une coupure, le premier envoi était bien enregistré et la saisie
        // a changé depuis : on le montre avant de corriger, jamais de faux succès.
        onCree?.()
        const premier = (reponse.json as { premier?: { id: number } }).premier
        const remplacer = premier != null && await confirmDialog(
          `${reponse.json.error} Remplacer ce premier enregistrement par la saisie affichée ?`,
          { title: "Une transformation est déjà enregistrée", confirmLabel: "Remplacer par cette saisie", cancelLabel: "Garder le premier", variant: "warning" },
        )
        if (!remplacer) {
          toast({ title: "Premier enregistrement conservé", description: "Il figure dans la liste des produits transformés. Pour le changer, annulez-le depuis sa ligne, puis saisissez-le à nouveau." })
          onOpenChange(false)
          return
        }
        const annule = await fetch(`/api/arbres/transformations/${premier.id}`, { method: "DELETE" })
        if (!annule.ok) {
          const refus = await annule.json().catch(() => ({}))
          throw new Error(refus.error || "Le premier enregistrement n’a pas pu être annulé : annulez-le depuis sa ligne dans la liste des produits transformés, puis saisissez-le à nouveau.")
        }
        premierAnnule = true
        onCree?.()
        cle.current = crypto.randomUUID()
        reponse = await poster()
        if (!reponse) {
          toast({ variant: "destructive", title: "Nouvelle saisie non enregistrée", description: `${ANNULE}La saisie affichée n’est pas enregistrée : validez-la à nouveau pour la créer.`, duration: 30_000 })
          return
        }
      }
      const { res } = reponse
      // 502, 503, 504 : la passerelle a lâché, la création a pu aboutir derrière elle.
      if (res.status >= 502 && res.status <= 504) throw new TypeError(`Erreur ${res.status}`)
      // Annulée ailleurs depuis le premier envoi : la valider de nouveau en crée une autre, volontairement.
      if (reponse.json.code === CODE_ENVOI_ANNULE) { cle.current = crypto.randomUUID(); onCree?.() }
      // Lot corrigé entre-temps : la fenêtre montre ceux du moment avant une nouvelle validation.
      if (reponse.json.code === CODE_LOT_CHANGE) await lireLotsFruits().then(setLots, () => { setLots([]); setEchec(true) })
      if (!res.ok) throw new Error(reponse.json.error || `Erreur ${res.status}`)
      const data = reponse.json as unknown as Pick<LotTransforme, "produit" | "numLot" | "quantite" | "unite" | "warnings">
      // Un seul message tient à l'écran : le second remplaçait la confirmation.
      const enStock = `${data.produit} · lot ${data.numLot} : ${fmt(data.quantite)} ${data.unite}.`
      toast(data.warnings?.length
        ? { title: "Produit transformé en stock, vente à vérifier", description: `${enStock} ${data.warnings.join(" ")}`, variant: "destructive", duration: 60_000 }
        : { title: "Produit transformé en stock", description: `${enStock} Vendez-le par BL ou facture depuis « Ajouter depuis mes stocks ».` })
      onOpenChange(false)
      onCree?.()
    } catch (err) {
      // Réponse perdue en route : rien ne dit que le serveur a refusé.
      const annule = premierAnnule ? ANNULE : ""
      toast(err instanceof TypeError
        ? { variant: "destructive", title: "Réponse non reçue", description: `${annule}La connexion a été coupée : nous ne savons pas si la ${premierAnnule ? "nouvelle saisie" : "transformation"} est enregistrée. Réessayez : un même envoi ne compte qu’une fois, et une saisie modifiée vous montrera d’abord le premier enregistrement.`, duration: 30_000 }
        : { variant: "destructive", title: premierAnnule ? "Nouvelle saisie refusée" : "Transformation refusée", description: `${annule}${err instanceof Error ? err.message : "Erreur"}`, ...(premierAnnule ? { duration: 30_000 } : {}) })
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Transformer des fruits</DialogTitle>
          <DialogDescription>
            Les kilos utilisés sortent de leurs lots ; le produit obtenu entre en stock, vendable par bon de livraison ou facture.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={enregistrer} noValidate className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Fruits utilisés</legend>
            {echec && <p role="alert" className="text-sm text-red-600">Vos lots de fruits n’ont pas pu être chargés. Fermez puis rouvrez cette fenêtre.</p>}
            {!echec && lots.length === 0 && <p className="text-sm text-muted-foreground">Aucun lot de fruits en stock.</p>}
            {form.sources.map((s, i) => (
              <div key={i} className="grid grid-cols-[1fr_7rem_auto] items-end gap-2">
                <div>
                  <Label htmlFor={`transfo-lot-${i}`} className="text-xs">Lot</Label>
                  <SelectNatif id={`transfo-lot-${i}`} aria-invalid={lotRefuse(i)} aria-describedby={[refus?.index === i && `transfo-refus-${i}`, perimes[i] && `transfo-perime-${i}`].filter(Boolean).join(" ") || undefined} value={s.fruitId} onChange={e => majSource(i, "fruitId", e.target.value)}>
                    <option value="" disabled>Choisir un lot</option>
                    {lots.filter(l => String(l.id) === s.fruitId || !form.sources.some(x => x.fruitId === String(l.id))).map(l => (
                      <option key={l.id} value={l.id}>{nomLotFruit(l)} ({fmt(disponible(l))} kg{l.bloque ? ", lot bloqué" : ""})</option>
                    ))}
                  </SelectNatif>
                </div>
                <div>
                  <Label htmlFor={`transfo-kg-${i}`} className="text-xs">Kilos</Label>
                  <Input id={`transfo-kg-${i}`} aria-invalid={refus?.index === i && refus.champ === "quantite"} aria-describedby={refus?.index === i ? `transfo-refus-${i}` : undefined} inputMode="decimal" value={s.quantite} onChange={e => majSource(i, "quantite", e.target.value)} />
                </div>
                <Button type="button" variant="ghost" size="sm" disabled={form.sources.length === 1}
                  onClick={() => setForm(f => ({ ...f, sources: f.sources.filter((_, j) => j !== i) }))} title="Retirer ce lot" aria-label="Retirer ce lot">
                  <Trash2 className="h-4 w-4 text-red-500" />
                </Button>
                {perimes[i] && <p id={`transfo-perime-${i}`} role="alert" className="col-span-3 text-sm text-red-700">{perimes[i]}</p>}
                {lots.find(l => String(l.id) === s.fruitId)?.warnings?.map(message => <p key={message} className="col-span-3 text-xs text-amber-800">{message}</p>)}
                {refus?.index === i && <p id={`transfo-refus-${i}`} role="alert" className="col-span-3 text-xs text-red-700">{refus.message}</p>}
              </div>
            ))}
            <div className="flex items-center justify-between">
              <Button type="button" variant="outline" size="sm" disabled={form.sources.length >= Math.min(lots.length, 20)}
                onClick={() => setForm(f => ({ ...f, sources: [...f.sources, { fruitId: "", quantite: "" }] }))}>
                <Plus className="h-4 w-4 mr-1" />
                Ajouter un lot
              </Button>
              <span className="text-xs text-muted-foreground" aria-live="polite">Total : {fmt(kilos)} kg</span>
            </div>
          </fieldset>

          <div>
            <Label htmlFor="transfo-produit">Produit obtenu *</Label>
            <Input id="transfo-produit" list="transfo-produits" placeholder="Jus de pomme, compote…" value={form.produit}
              onChange={e => setForm(f => ({ ...f, produit: e.target.value }))} />
            <datalist id="transfo-produits">{PRODUITS_SUGGERES.map(p => <option key={p} value={p} />)}</datalist>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="transfo-quantite">Quantité obtenue *</Label>
              <Input id="transfo-quantite" inputMode="decimal" value={form.quantite} onChange={e => setForm(f => ({ ...f, quantite: e.target.value }))} />
            </div>
            <div>
              <Label htmlFor="transfo-unite">Unité</Label>
              <SelectNatif id="transfo-unite" value={form.unite} onChange={e => setForm(f => ({ ...f, unite: e.target.value }))}>
                {UNITES_PRODUIT_TRANSFORME.map(u => <option key={u} value={u}>{u}</option>)}
              </SelectNatif>
            </div>
            <div>
              <Label htmlFor="transfo-date">Date de transformation</Label>
              <Input id="transfo-date" type="date" required max={todayLocalISO()} value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
            </div>
            <div>
              <Label htmlFor="transfo-ddm">À consommer avant</Label>
              <Input id="transfo-ddm" type="date" min={form.date} value={form.datePeremption} onChange={e => setForm(f => ({ ...f, datePeremption: e.target.value }))} />
            </div>
            <div>
              <Label htmlFor="transfo-prix">Prix de vente TTC / {form.unite}</Label>
              <Input id="transfo-prix" inputMode="decimal" placeholder="Facultatif" value={form.prixUnitaire} onChange={e => setForm(f => ({ ...f, prixUnitaire: e.target.value }))} />
            </div>
            <div>
              <Label htmlFor="transfo-tva">TVA à la vente</Label>
              <SelectNatif id="transfo-tva" value={form.tauxTVA} onChange={e => setForm(f => ({ ...f, tauxTVA: e.target.value }))}>
                {TAUX_TVA_PRODUIT_TRANSFORME.map(t => <option key={t} value={String(t)}>{formatNombre(t, 1)} %{PRECISION_TAUX_TRANSFORME[t] ? ` (${PRECISION_TAUX_TRANSFORME[t]})` : ""}</option>)}
              </SelectNatif>
            </div>
          </div>
          <div>
            <Label htmlFor="transfo-lot">N° de lot</Label>
            <Input id="transfo-lot" placeholder="Automatique si vide" value={form.numLot} onChange={e => setForm(f => ({ ...f, numLot: e.target.value }))} />
          </div>
          <div>
            <Label htmlFor="transfo-notes">Notes</Label>
            <Textarea id="transfo-notes" rows={2} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
          </div>
          <Button type="submit" className="w-full" disabled={envoi || lots.length === 0}>
            {envoi ? "Enregistrement..." : "Mettre le produit en stock"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Perte ou destruction d'un produit, bloqué ou non. */
function PerteDialog({ lot, onClose, onFait }: { lot: LotTransforme; onClose: () => void; onFait: () => void }) {
  const { toast } = useToast()
  const [form, setForm] = React.useState({ quantite: String(lot.stockDisponibleCommercial).replace(".", ","), date: todayLocalISO(), notes: "" })
  const [erreur, setErreur] = React.useState<string | null>(null)
  const [envoi, setEnvoi] = React.useState(false)
  const cle = React.useRef(crypto.randomUUID())
  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault()
    if (envoi) return
    const quantite = nombre(form.quantite)
    if (quantite == null || !(quantite > 0)) return setErreur("Indiquez la quantité perdue.")
    if (quantite > lot.stockDisponibleCommercial + 1e-6) return setErreur(`Il ne reste que ${fmt(lot.stockDisponibleCommercial)} ${uniteAccordee(lot.unite, lot.stockDisponibleCommercial)} de ce lot.`)
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await fetch(`/api/arbres/transformations/${lot.id}/pertes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quantite, date: form.date, notes: form.notes, cleIdempotence: cle.current }) })
      if (!res.ok) {
        const refus = await res.json().catch(() => null)
        // Notée puis annulée ailleurs : enregistrer de nouveau est alors une nouvelle perte, sous une clé neuve.
        if (refus?.code === CODE_ENVOI_ANNULE) { cle.current = crypto.randomUUID(); onFait() }
        throw new Error(refus?.error || "La perte n’a pas pu être enregistrée.")
      }
      toast({ title: "Perte enregistrée", description: `${lot.produit}, lot ${lot.numLot}` })
      onFait()
      onClose()
    } catch (err) {
      setErreur(err instanceof TypeError ? "Pas de connexion. Votre saisie est toujours là, réessayez." : err instanceof Error ? err.message : "La perte n’a pas pu être enregistrée.")
    } finally {
      setEnvoi(false)
    }
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !envoi) onClose() }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Perte ou destruction</DialogTitle>
          <DialogDescription>{lot.produit}, lot {lot.numLot} : {fmt(lot.stockDisponibleCommercial)} {uniteAccordee(lot.unite, lot.stockDisponibleCommercial)} en stock.</DialogDescription>
        </DialogHeader>
        <form onChange={() => setErreur(null)} onSubmit={enregistrer} noValidate className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div><Label htmlFor="perte-quantite">Quantité ({lot.unite}) *</Label><Input id="perte-quantite" inputMode="decimal" required value={form.quantite} onChange={(e) => setForm((f) => ({ ...f, quantite: e.target.value }))} /></div>
            <div><Label htmlFor="perte-date">Date</Label><Input id="perte-date" type="date" required min={jourCivilStocke(lot.date) ?? undefined} max={todayLocalISO()} value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} /></div>
          </div>
          <div><Label htmlFor="perte-notes">Motif</Label><Textarea id="perte-notes" rows={2} maxLength={2000} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} /></div>
          {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
          <Button type="submit" className="w-full" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer la perte"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function ProduitsTransformesSubTab() {
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const [lots, setLots] = React.useState<LotTransforme[]>([])
  const [loading, setLoading] = React.useState(true)
  const [dialogue, setDialogue] = React.useState(false)
  const [annulation, setAnnulation] = React.useState(false)
  const [echec, setEchec] = React.useState(false)
  const [perte, setPerte] = React.useState<LotTransforme | null>(null)

  const charger = React.useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/arbres/transformations")
      if (!res.ok) throw new Error()
      setLots(await res.json())
      setEchec(false)
    } catch {
      setEchec(true)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { charger() }, [charger])

  const annuler = async (lot: LotTransforme) => {
    if (annulation) return
    if (!(await confirmDialog(`Annuler la transformation « ${lot.produit} » (lot ${lot.numLot}) ? Les fruits reviennent dans leurs lots et le produit sort du stock.`))) return
    setAnnulation(true)
    try {
      const res = await fetch(`/api/arbres/transformations/${lot.id}`, { method: "DELETE" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`)
      toast({ title: "Transformation annulée", description: "Les fruits sont revenus en stock." })
      await charger()
    } catch (err) {
      toast({ variant: "destructive", title: "Annulation refusée", description: err instanceof Error ? err.message : "Erreur" })
    } finally {
      setAnnulation(false)
    }
  }

  const annulerPerte = async (lot: LotTransforme, p: { id: string; quantite: number }) => {
    if (annulation) return
    if (!(await confirmDialog(`Annuler cette perte de ${fmt(p.quantite)} ${uniteAccordee(lot.unite, p.quantite)} ? La quantité revient en stock.`))) return
    setAnnulation(true)
    try {
      const res = await fetch(`/api/arbres/transformations/${lot.id}/pertes?perte=${encodeURIComponent(p.id)}`, { method: "DELETE" })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `Erreur ${res.status}`)
      toast({ title: "Perte annulée", description: "La quantité est revenue en stock." })
      await charger()
    } catch (err) {
      toast({ variant: "destructive", title: "Annulation refusée", description: err instanceof Error ? err.message : "Erreur" })
    } finally {
      setAnnulation(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground max-w-xl">
          Jus, compotes, confitures… issus de vos fruits. Vendez-les depuis Comptabilité &gt; Factures ou Bons de livraison, bouton « Ajouter depuis mes stocks ».
        </p>
        <Button onClick={() => setDialogue(true)} size="sm" className="bg-orange-600 hover:bg-orange-700">
          <FlaskConical className="h-4 w-4 mr-1" />
          Nouvelle transformation
        </Button>
      </div>
      <Card>
        <CardContent className="p-0">
          {loading ? (
            <p className="p-8 text-muted-foreground">Chargement...</p>
          ) : echec ? (
            <EchecChargement message="Les produits transformés n’ont pas pu être chargés." onReessayer={charger} />
          ) : lots.length === 0 ? (
            <p className="p-8 text-muted-foreground text-center">Aucun produit transformé. Utilisez « Transformer » sur un lot de fruits en stock.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Produit</TableHead>
                  <TableHead className="text-right">En stock</TableHead>
                  <TableHead>Fruits utilisés</TableHead>
                  <TableHead>À consommer avant</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lots.map(lot => (
                  <TableRow key={lot.id}>
                    <TableCell>{jourAffiche(lot.date)}</TableCell>
                    <TableCell className="min-w-48">
                      <div className="font-medium">{lot.produit}</div>
                      {lot.warnings?.map(message => <p key={message} className="mt-1 max-w-sm text-xs text-amber-800">{message}</p>)}
                      <LienSuiviLot type="transforme" id={lot.id} nom={lot.numLot} />
                      <div className="text-xs text-muted-foreground">Lot {lot.numLot}{lot.statutBioSnapshot ? ` · ${lot.statutBioSnapshot}` : ""}{lot.prixUnitaire != null ? ` · ${formatNombre(lot.prixUnitaire, 2)} ${symbole} TTC / ${lot.unite}` : ""}</div>
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {fmt(lot.stockDisponibleCommercial)} / {fmt(lot.quantite)} {uniteAccordee(lot.unite, lot.quantite)}
                      {lot.stockDisponibleCommercial <= 0 && <Badge variant="outline" className="ml-2 text-xs">Écoulé</Badge>}
                      {lot.pertes?.map((p) => (
                        <div key={p.id} className="text-xs text-muted-foreground" title={p.notes ?? undefined}>
                          Perte du {jourAffiche(p.date)} : {fmt(p.quantite)}
                          <Button variant="ghost" size="sm" className="h-7 px-2" disabled={!peutEcrire || annulation} onClick={() => annulerPerte(lot, p)} aria-label={`Annuler la perte de ${fmt(p.quantite)} ${lot.unite}, ${lot.produit}`}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                        </div>
                      ))}
                    </TableCell>
                    <TableCell className="text-sm">
                      {lot.sources.map(s => (
                        <div key={s.id}>{fmt(s.quantite)} {s.unite} · {s.fruit ? `${cibleDe(s.fruit).espece || cibleDe(s.fruit).nom} (${s.fruit.numLot ?? s.sourceNom})` : s.sourceNom}</div>
                      ))}
                    </TableCell>
                    <TableCell>{lot.datePeremption ? jourAffiche(lot.datePeremption) : "-"}</TableCell>
                    <TableCell className="text-right">
                      {lot.stockDisponibleCommercial > 0 && (lot.bloque
                        ? <span className="block text-xs text-muted-foreground">Vente bloquée par un délai</span>
                        : <Link className="block text-sm text-primary underline" href={`/comptabilite/factures?tab=livraisons&stock=transforme:${lot.id}`}>Préparer un BL</Link>)}
                      {lot.stockDisponibleCommercial > 0 && <Button disabled={!peutEcrire} variant="ghost" size="sm" onClick={() => setPerte(lot)}>Perte</Button>}
                      {lot.annulable ? (
                        <Button disabled={!peutEcrire || annulation} variant="ghost" size="sm" onClick={() => annuler(lot)} title="Annuler la transformation : les fruits reviennent en stock">
                          <RotateCcw className="h-4 w-4 mr-1" />
                          Annuler
                        </Button>
                      ) : (
                        <span className="block text-xs text-muted-foreground">{lot.pertes?.length ? "Une perte est notée" : "Livré ou facturé"}</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <TransformationDialog open={dialogue} onOpenChange={setDialogue} onCree={charger} />
      {perte && <PerteDialog key={perte.id} lot={perte} onClose={() => setPerte(null)} onFait={charger} />}
    </div>
  )
}
