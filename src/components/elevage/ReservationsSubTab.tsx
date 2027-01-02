"use client"

/**
 * Réservations (Phase 1 — filière compagnie) : liste d'attente des acquéreurs,
 * acompte, affectation d'une portée et suivi jusqu'à la cession (livrée).
 */

import * as React from "react"
import { ouvrirApercu } from "@/lib/apercu-document"
import { CalendarClock, Plus, Trash2, Pencil, FileText } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import { lireNombreSaisi } from "@/lib/saisie/nombre"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { useToast } from "@/hooks/use-toast"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { refusDansDialogue, useVersionFiche } from "@/hooks/use-version-fiche"
import { CODE_FICHE_CHANGEE, avecEtatVu, vueVersion } from "@/lib/api/etat-vu"
import { confirmDialog } from "@/lib/global-dialog"
import { useFiliereSelection, filiereMatch } from "@/lib/elevage/filiere-context"
import { exigerReponse, LISTE_NON_CHARGEE } from "@/lib/elevage/liste-non-chargee"
import { useDevise } from "@/hooks/use-devise"
import { formatMontantDevise, symboleDevise } from "@/lib/format-utils"
import { argentInitial, ChampsRendu, corpsArgent, manqueArgent, manqueRendu, QuestionArgentReservation, type SommeRecue } from "./ArgentReservation"
import { jourCivilStocke, jourAffiche } from "@/lib/jour-civil"

type Reservation = {
  id: string
  /** Version de fiche, renvoyée à la modification et à la suppression. */
  version?: number
  acquereurNom: string
  acquereurEmail: string | null
  acquereurTel: string | null
  naissanceId: number | null
  petitNaissanceId: string | null
  statut: string
  acompte: number | null
  montant: number | null
  dateReservation: string
  dateLivraison: string | null
  notes: string | null
  /** Des recettes existent en comptabilité ; ce qui en a été reçu, et ce qui reste à rendre après une annulation. */
  recettes?: boolean
  montantRecu?: number
  modeRecuInconnu?: boolean
  aRembourser?: number
  gardeEnIndemnite?: boolean
}
/** Depuis la liste, une annulation ou un remboursement n'ouvre que sa question, pas toute la fiche. */
type Vue = "fiche" | "annulation" | "remboursement"
const sommeApprise = (refus: { montant?: unknown; modeRecuInconnu?: unknown; gardeEnIndemnite?: unknown }): SommeRecue =>
  ({ montant: Number(refus.montant) || 0, modeInconnu: refus.modeRecuInconnu === true, enIndemnite: refus.gardeEnIndemnite === true })
/** Annulée avec des écritures : elle ne se rouvre plus et ses montants sont figés (refusé aussi par l'API). */
const estClose = (r: Reservation | null) => r?.statut === "annulee" && r.recettes === true
const COUPURE = "La connexion a échoué. Actualisez la page pour voir si l’enregistrement est passé, puis réessayez."
type NaissanceOpt = { id: number; date: string; mere?: { nom: string | null; especeAnimale?: { nom: string; filiere?: string | null } } | null; lot?: { especeAnimale?: { filiere?: string | null } } | null; nombreVivants: number }

const STATUTS: { v: string; label: string; cls: string }[] = [
  { v: "attente", label: "En attente", cls: "bg-amber-100 text-amber-800" },
  { v: "confirmee", label: "Confirmée", cls: "bg-blue-100 text-blue-800" },
  { v: "livree", label: "Livrée", cls: "bg-emerald-100 text-emerald-800" },
  { v: "annulee", label: "Annulée", cls: "bg-slate-100 text-slate-500" },
]
const statutInfo = (v: string) => STATUTS.find((s) => s.v === v) ?? STATUTS[0]

const EMPTY = {
  id: "", acquereurNom: "", acquereurEmail: "", acquereurTel: "",
  naissanceId: "", statut: "attente", acompte: "", montant: "", dateLivraison: "", notes: "",
}

export function ReservationsSubTab() {
  const { toast } = useToast()
  const peutEcrire = usePeutEcrire()
  const filiereSel = useFiliereSelection()
  const [loading, setLoading] = React.useState(true)
  const [reservations, setReservations] = React.useState<Reservation[]>([])
  const [naissances, setNaissances] = React.useState<NaissanceOpt[]>([])
  const [open, setOpen] = React.useState(false)
  const [editingId, setEditingId] = React.useState<string | null>(null)
  const versionLigne = useVersionFiche()
  const [form, setForm] = React.useState(EMPTY)
  const [nonCharge, setNonCharge] = React.useState(false)
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const devise = useDevise()
  const enDevise = (montant: number) => devise === null ? "—" : formatMontantDevise(montant, devise)
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const [vue, setVue] = React.useState<Vue>("fiche")
  const [argent, setArgent] = React.useState(argentInitial)
  const [erreurArgent, setErreurArgent] = React.useState<string | null>(null)
  // Somme que cette page n'avait pas encore vue (REMBOURSEMENT_A_PRECISER).
  const [apprise, setApprise] = React.useState<SommeRecue | null>(null)
  const premierChoix = React.useRef<HTMLInputElement>(null)
  const ouverte = reservations.find((r) => r.id === editingId) ?? null
  const annulation = ouverte !== null && form.statut === "annulee" && ouverte.statut !== "annulee"
  const recu: SommeRecue = {
    montant: Math.max(ouverte?.montantRecu ?? 0, apprise?.montant ?? 0),
    modeInconnu: ouverte?.modeRecuInconnu === true || apprise?.modeInconnu === true,
    enIndemnite: ouverte?.gardeEnIndemnite === true || apprise?.enIndemnite === true,
  }

  const fetchData = React.useCallback(async () => {
    setLoading(true)
    try {
      const [r, n] = await Promise.all([
        fetch("/api/elevage/reservations", { cache: "no-store" }).then((x) => { exigerReponse(x); return x.json() }),
        // Jusqu'à 500 portées : avec le défaut de 100, toutes filières
        // confondues, une portée ancienne sortait de la liste.
        fetch("/api/elevage/naissances?limit=500", { cache: "no-store" }).then((x) => { exigerReponse(x); return x.json() }),
      ])
      setReservations(r.data ?? [])
      setNaissances(n.data ?? [])
      setNonCharge(false)
    } catch {
      setReservations([])
      setNonCharge(true)
      toast({ variant: "destructive", title: "Erreur", description: "Chargement impossible" })
    } finally {
      setLoading(false)
    }
  }, [toast])
  React.useEffect(() => { fetchData() }, [fetchData])

  const naissanceLabel = (id: number | null) => {
    if (id == null) return null
    const n = naissances.find((x) => x.id === id)
    if (!n) return `Portée #${id}`
    const d = jourAffiche(n.date)
    const mere = n.mere?.nom || n.mere?.especeAnimale?.nom || "portée"
    return `${mere} · ${d}`
  }

  // Fenêtre ouverte sans déclencheur : au clavier, la place revient à la commande
  // d'où elle vient, sinon (ligne relue, création) au bouton « Nouvelle réservation ».
  const boutonCreer = React.useRef<HTMLButtonElement>(null)
  const rendreFocus = (e: Event) => {
    e.preventDefault()
    ;(document.getElementById(`reservation-${vue}-${editingId}`) ?? boutonCreer.current)?.focus()
  }

  const openCreate = () => { setEditingId(null); setVue("fiche"); setForm(EMPTY); setOpen(true) }
  const openEdit = (r: Reservation, vueOuverte: Vue = "fiche", somme: SommeRecue | null = null) => {
    setEditingId(r.id)
    setVue(vueOuverte); setArgent(argentInitial()); setErreurArgent(null); setApprise(somme)
    versionLigne.retenir(r)
    setForm({
      id: r.id, acquereurNom: r.acquereurNom, acquereurEmail: r.acquereurEmail ?? "", acquereurTel: r.acquereurTel ?? "",
      naissanceId: r.naissanceId != null ? String(r.naissanceId) : "", statut: vueOuverte === "annulation" ? "annulee" : r.statut,
      acompte: r.acompte != null ? String(r.acompte) : "", montant: r.montant != null ? String(r.montant) : "",
      dateLivraison: jourCivilStocke(r.dateLivraison) ?? "", notes: r.notes ?? "",
    })
    setOpen(true)
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return
    if (!form.acquereurNom.trim()) { toast({ variant: "destructive", title: "Nom de l'acquéreur requis" }); return }
    // D396 — acompte et prix relus ici : le serveur refuse « 150,50 », que le
    // champ numérique du navigateur transformait selon sa langue.
    const acompte = lireNombreSaisi(form.acompte)
    const montant = lireNombreSaisi(form.montant)
    if (Number.isNaN(acompte) || Number.isNaN(montant)) { toast({ variant: "destructive", title: "Montant illisible", description: "Exemple de saisie : 150,50" }); return }
    if (vue === "fiche" && acompte !== null && montant !== null && acompte > montant) {
      toast({ variant: "destructive", title: "Acompte supérieur au prix", description: `L'acompte (${enDevise(acompte)}) dépasse le prix (${enDevise(montant)}). Corrigez l'un des deux, ou videz le prix s'il n'est pas encore fixé.` })
      return
    }
    // Argent reçu d'une réservation annulée : rien ne part sans dire ce qu'il devient (FB-IPJG9E).
    const demandeArgent = annulation && recu.montant > 0
    const manque = vue === "remboursement" ? manqueRendu(argent.rendu) : demandeArgent ? manqueArgent(argent, recu) : null
    setErreurArgent(manque)
    if (manque) {
      if (demandeArgent && !argent.reponse) premierChoix.current?.focus()
      return
    }
    const payload = vue === "remboursement" ? { id: editingId, remboursement: argent.rendu } : vue === "annulation" ? { id: editingId, statut: form.statut } : {
      ...(editingId ? { id: editingId } : {}),
      acquereurNom: form.acquereurNom, acquereurEmail: form.acquereurEmail || null, acquereurTel: form.acquereurTel || null,
      naissanceId: form.naissanceId ? Number(form.naissanceId) : null,
      // 0 est un prix saisi (cession gratuite), pas un prix absent.
      statut: form.statut, acompte, montant,
      dateLivraison: form.dateLivraison || null, notes: form.notes || null,
    }
    const corps = demandeArgent ? { ...payload, ...corpsArgent(argent, recu) } : payload
    setIsSubmitting(true)
    try {
      const res = await fetch("/api/elevage/reservations", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        // Depuis la liste, seul le statut ou le remboursement part : la fiche ouverte ailleurs n'est pas réécrite.
        body: JSON.stringify(editingId && vue === "fiche" ? versionLigne.joindre(corps) : corps),
      })
      // Réservation modifiée ailleurs : la saisie reste ouverte, un second envoi l'impose.
      const refusVersion = editingId ? await refusDansDialogue(res, versionLigne) : null
      if (refusVersion) { toast({ variant: "destructive", title: "Modifiée ailleurs", description: refusVersion }); return }
      if (!res.ok) {
        const j = await res.json().catch(() => null)
        if (j?.code === "REMBOURSEMENT_A_PRECISER") { setApprise(sommeApprise(j)); setErreurArgent(j.error); return }
        toast({ variant: "destructive", title: "Erreur", description: j?.error || "Échec" }); return
      }
      toast({ title: vue === "remboursement" ? "Remboursement enregistré" : annulation ? "Réservation annulée" : editingId ? "Réservation modifiée" : "Réservation créée" })
      setOpen(false); fetchData()
    } catch {
      toast({ variant: "destructive", title: "Réservation non enregistrée", description: COUPURE })
    } finally {
      setIsSubmitting(false)
    }
  }

  const changerStatut = async (r: Reservation, statut: string) => {
    if (statut === "annulee" && r.recettes) { openEdit(r, "annulation"); return }
    const res = await fetch("/api/elevage/reservations", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: r.id, statut }),
    })
    // La ligne reprend la réponse du serveur, version comprise : sinon le formulaire
    // ouvert juste après serait refusé pour ce propre changement de statut.
    if (res.ok) {
      const enregistree = (await res.json().catch(() => null))?.data as Partial<Reservation> | undefined
      setReservations((prev) => prev.map((x) => (x.id === r.id ? { ...x, statut, ...(enregistree ?? {}) } : x)))
      return
    }
    const refus = await res.json().catch(() => null)
    if (refus?.code === "REMBOURSEMENT_A_PRECISER") openEdit(r, "annulation", sommeApprise(refus))
    else toast({ variant: "destructive", title: "Statut non modifié", description: refus?.error })
  }

  const supprimer = async (r: Reservation) => {
    if (!(await confirmDialog(`Supprimer la réservation de ${r.acquereurNom} ?`))) return
    const res = await fetch(avecEtatVu(`/api/elevage/reservations?id=${r.id}`, vueVersion(r)), { method: "DELETE" })
    if (res.ok) { fetchData(); return }
    const refus = await res.json().catch(() => null)
    const changee = refus?.code === CODE_FICHE_CHANGEE
    toast({ variant: "destructive", title: changee ? "Réservation modifiée ailleurs" : "Réservation non supprimée", description: refus?.error })
    if (changee) fetchData()
  }

  // Portées proposées au choix : limitées à la filière de l'atelier courant.
  const naissancesF = naissances.filter((n) => filiereMatch(filiereSel, n.mere?.especeAnimale?.filiere ?? n.lot?.especeAnimale?.filiere))
  // Réservations scopées à l'atelier : celles rattachées à une portée de la
  // filière courante ; celles sans portée restent visibles (pas encore tranchées).
  const naissanceIdsF = new Set(naissancesF.map((n) => n.id))
  // Une réservation dont la portée n'est pas chargée reste visible : la masquer
  // faisait disparaître la réservation et son acompte encaissé.
  const naissancesChargees = new Set(naissances.map((n) => n.id))
  const reservationsVisibles = reservations.filter((r) =>
    r.naissanceId == null || naissanceIdsF.has(r.naissanceId) || !naissancesChargees.has(r.naissanceId))
  const enAttente = reservationsVisibles.filter((r) => r.statut === "attente").length
  const totalAcomptes = reservationsVisibles.filter((r) => r.statut !== "annulee").reduce((s, r) => s + (r.acompte ?? 0), 0)

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <CardTitle className="flex items-center gap-2"><CalendarClock className="h-5 w-5 text-amber-600" />Réservations</CardTitle>
            <CardDescription>
              Liste d’attente des acquéreurs, acomptes et affectation d’une portée jusqu’à la cession.
              {reservationsVisibles.length > 0 && ` · ${enAttente} en attente · ${enDevise(totalAcomptes)} d’acomptes`}
            </CardDescription>
          </div>
          <Button ref={boutonCreer} size="sm" onClick={openCreate}><Plus className="h-4 w-4 mr-1" />Nouvelle réservation</Button>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="space-y-2">{[...Array(3)].map((_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
        ) : reservationsVisibles.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">
            {nonCharge ? LISTE_NON_CHARGEE : "Aucune réservation. Ajoutez un acquéreur en liste d’attente et affectez-lui une portée."}
          </p>
        ) : (
          <div className="divide-y">
            {reservationsVisibles.map((r) => {
              const si = statutInfo(r.statut)
              const portee = naissanceLabel(r.naissanceId)
              return (
                <div key={r.id} className="py-3 flex items-center gap-2 sm:gap-3 flex-wrap">
                  <div className="min-w-0 flex-1 basis-full sm:basis-0">
                    <div className="font-medium text-sm flex items-center gap-2">
                      {r.acquereurNom}
                      {portee && <Badge variant="outline" className="text-xs font-normal">{portee}</Badge>}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {[r.acquereurTel, r.acquereurEmail].filter(Boolean).join(" · ")}
                      {r.acompte ? ` · acompte ${enDevise(r.acompte)}` : ""}
                      {r.dateLivraison ? ` · livraison ${jourAffiche(r.dateLivraison)}` : ""}
                    </div>
                  </div>
                  {!!r.aRembourser && (
                    <Button id={`reservation-remboursement-${r.id}`} variant="outline" size="sm" className="min-h-11 text-amber-900 sm:min-h-8" onClick={() => openEdit(r, "remboursement")}>À rembourser : {enDevise(r.aRembourser)}</Button>
                  )}
                  <Select value={r.statut} onValueChange={(v) => changerStatut(r, v)} disabled={!peutEcrire || estClose(r)}>
                    <SelectTrigger id={`reservation-annulation-${r.id}`} className={`h-8 w-[130px] text-xs ${si.cls} border-0`}><SelectValue /></SelectTrigger>
                    <SelectContent>{STATUTS.map((s) => <SelectItem key={s.v} value={s.v}>{s.label}</SelectItem>)}</SelectContent>
                  </Select>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm" title="Documents de cession"><FileText className="h-4 w-4" /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => ouvrirApercu(`/api/elevage/reservations/${r.id}/document?type=contrat`, `Projet de contrat — ${r.acquereurNom}`)}>Projet de contrat</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => ouvrirApercu(`/api/elevage/reservations/${r.id}/document?type=engagement`, `Trame d'engagement — ${r.acquereurNom}`)}>Trame d’engagement</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => ouvrirApercu(`/api/elevage/reservations/${r.id}/document?type=attestation`, `Projet d'attestation — ${r.acquereurNom}`)}>Projet d’attestation</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Button id={`reservation-fiche-${r.id}`} variant="ghost" size="sm" onClick={() => openEdit(r)} aria-label="Modifier la réservation" title="Modifier"><Pencil className="h-4 w-4" aria-hidden="true" /></Button>
                  <Button variant="ghost" size="sm" className="text-red-600" disabled={!peutEcrire} onClick={() => supprimer(r)} aria-label="Supprimer la réservation" title="Supprimer"><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
                </div>
              )
            })}
          </div>
        )}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md max-h-[90dvh] overflow-y-auto" onCloseAutoFocus={rendreFocus}>
          <DialogHeader><DialogTitle>{vue === "annulation" ? "Annuler la réservation" : vue === "remboursement" ? "Rembourser le client" : editingId ? "Modifier la réservation" : "Nouvelle réservation"}</DialogTitle></DialogHeader>
          <form onChange={() => setErreurArgent(null)} onSubmit={submit} className="space-y-3">
            {vue === "fiche" ? (<>
              <div className="space-y-2"><Label>Acquéreur *</Label><Input value={form.acquereurNom} onChange={(e) => setForm((f) => ({ ...f, acquereurNom: e.target.value }))} placeholder="Nom / prénom" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2"><Label>Téléphone</Label><Input value={form.acquereurTel} onChange={(e) => setForm((f) => ({ ...f, acquereurTel: e.target.value }))} /></div>
                <div className="space-y-2"><Label>Email</Label><Input type="email" value={form.acquereurEmail} onChange={(e) => setForm((f) => ({ ...f, acquereurEmail: e.target.value }))} /></div>
              </div>
              <div className="space-y-2">
                <Label>Portée (optionnel)</Label>
                <Select value={form.naissanceId || "__none__"} onValueChange={(v) => setForm((f) => ({ ...f, naissanceId: v === "__none__" ? "" : v }))}>
                  <SelectTrigger><SelectValue placeholder="Aucune / à affecter" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Aucune / à affecter</SelectItem>
                    {naissancesF.map((n) => (
                      <SelectItem key={n.id} value={String(n.id)}>{naissanceLabel(n.id)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2"><Label>Acompte ({symbole})</Label><ChampDecimal name="acompte" value={form.acompte} onValeur={(v) => setForm((f) => ({ ...f, acompte: v }))} disabled={estClose(ouverte)} /></div>
                <div className="space-y-2"><Label>Prix ({symbole})</Label><ChampDecimal name="montant" value={form.montant} onValeur={(v) => setForm((f) => ({ ...f, montant: v }))} disabled={estClose(ouverte)} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label>Statut</Label>
                  <Select value={form.statut} onValueChange={(v) => setForm((f) => ({ ...f, statut: v }))} disabled={estClose(ouverte)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{STATUTS.map((s) => <SelectItem key={s.v} value={s.v}>{s.label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-2"><Label>Livraison prévue</Label><Input type="date" value={form.dateLivraison} onChange={(e) => setForm((f) => ({ ...f, dateLivraison: e.target.value }))} /></div>
              </div>
              {estClose(ouverte) && <p className="text-sm text-muted-foreground">Une réservation annulée ne se rouvre pas. Enregistrez une nouvelle réservation si le client revient.</p>}
            </>) : <p className="text-sm">Réservation de {ouverte?.acquereurNom}.</p>}
            {annulation && (ouverte.recettes || recu.montant > 0) && (
              <div className={vue === "fiche" ? "space-y-3 rounded-lg border p-3" : "space-y-3"}>
                <p className="text-sm text-muted-foreground">
                  Une réservation annulée ne se rouvre pas.
                  {recu.montant <= 0 && " La vente garde sa date dans vos comptes ; son annulation y entre à la date du jour, jamais avant la vente."}
                </p>
                {recu.montant > 0 && (
                  <QuestionArgentReservation montant={enDevise(recu.montant)} recu={recu} saisie={argent} onSaisie={(a) => { setArgent(a); setErreurArgent(null) }} erreur={erreurArgent} premierChoix={premierChoix} />
                )}
              </div>
            )}
            {vue === "remboursement" && (<>
              <p className="text-sm">Le client a payé {enDevise(ouverte?.aRembourser ?? 0)} pour cette réservation annulée. Enregistrez son remboursement une fois fait.</p>
              <ChampsRendu rendu={argent.rendu} onRendu={(rendu) => { setArgent((a) => ({ ...a, rendu })); setErreurArgent(null) }} />
              {erreurArgent && <p role="alert" className="text-sm text-destructive">{erreurArgent}</p>}
            </>)}
            {vue === "fiche" && <div className="space-y-2"><Label>Notes</Label><Textarea rows={2} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Préférences, délai de réflexion…" /></div>}
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>{annulation || vue !== "fiche" ? "Fermer" : "Annuler"}</Button>
              <Button type="submit" disabled={isSubmitting || !form.acquereurNom.trim()}>
                {isSubmitting ? "Enregistrement..." : vue === "annulation" ? "Annuler la réservation" : vue === "remboursement" ? "Enregistrer le remboursement" : editingId ? "Enregistrer" : "Créer"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
