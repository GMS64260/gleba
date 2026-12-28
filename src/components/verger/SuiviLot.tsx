"use client"

/**
 * Vie d'un lot d'arbres : pertes et ajouts datés, bilan, et passage des
 * survivants en fiches individuelles. L'effectif est le solde de ces
 * mouvements ; un second envoi ne compte ni ne crée rien deux fois.
 */

import * as React from "react"
import Link from "next/link"
import { History, Tags } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { SelectNatif } from "@/components/ui/select-natif"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { useToast } from "@/hooks/use-toast"
import { confirmDialog } from "@/lib/global-dialog"
import { todayLocalISO } from "@/lib/format-utils"
import { jourAffiche } from "@/lib/jour-civil"
import { nombreArbres } from "@/lib/verger/cible"
import { TYPES_ARBRE } from "@/lib/verger/types-arbre"
import { effetMouvement, LIBELLES_MOUVEMENT_LOT, MOTIFS_PERTE, phraseBilanLot, type BilanLot, type TypeMouvementLot } from "@/lib/verger/mouvements-lot"

interface LotSuivi { id: number; nom: string; effectif: number; closLe?: string | null }
interface Mouvement { id: number; type: TypeMouvementLot; quantite: number; date: string; effectifApres: number; motif: string | null; notes: string | null }
interface Suivi { lot: LotSuivi; mouvements: Mouvement[]; arbres: { id: number; nom: string }[]; bilan: BilanLot }

async function envoyer(url: string, methode: "POST" | "DELETE", corps?: unknown): Promise<{ lu: unknown } | { refus: string }> {
  try {
    const res = await fetch(url, { method: methode, ...(corps ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) } : {}) })
    const lu = await res.json().catch(() => null)
    return res.ok ? { lu } : { refus: lu?.error || `Erreur ${res.status}` }
  } catch {
    return { refus: "Vérifiez votre connexion, puis réessayez." }
  }
}

export function SuiviLot({ lot, peutEcrire, onFait }: { lot: LotSuivi; peutEcrire: boolean; onFait: () => void | Promise<void> }) {
  const [ouvert, setOuvert] = React.useState<"mouvements" | "fiches" | null>(null)
  return (
    <>
      <Button size="sm" variant="ghost" className="min-h-11" aria-label={`Pertes et mouvements du lot ${lot.nom}`} onClick={() => setOuvert("mouvements")}>
        <History className="mr-1 h-4 w-4" aria-hidden="true" />Pertes et mouvements
      </Button>
      {peutEcrire && !lot.closLe && lot.effectif > 0 && (
        <Button size="sm" variant="ghost" className="min-h-11" aria-label={`Passer en fiches le lot ${lot.nom}`} onClick={() => setOuvert("fiches")}>
          <Tags className="mr-1 h-4 w-4" aria-hidden="true" />Passer en fiches
        </Button>
      )}
      <Dialog open={ouvert !== null} onOpenChange={(o) => !o && setOuvert(null)}>
        <DialogContent className="max-w-lg">
          {ouvert === "mouvements" && <Mouvements lot={lot} peutEcrire={peutEcrire} onFait={onFait} onClose={() => setOuvert(null)} />}
          {ouvert === "fiches" && <PasserEnFiches lot={lot} onFait={onFait} onClose={() => setOuvert(null)} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

function Mouvements({ lot, peutEcrire, onFait, onClose }: { lot: LotSuivi; peutEcrire: boolean; onFait: () => void | Promise<void>; onClose: () => void }) {
  const { toast } = useToast()
  const [suivi, setSuivi] = React.useState<Suivi | null>(null)
  const [echec, setEchec] = React.useState(false)
  const [lecture, setLecture] = React.useState(0)
  const [type, setType] = React.useState<"perte" | "ajout">("perte")
  const [quantite, setQuantite] = React.useState("")
  const [jour, setJour] = React.useState(() => todayLocalISO())
  const [motif, setMotif] = React.useState("")
  const [notes, setNotes] = React.useState("")
  const [envoi, setEnvoi] = React.useState(false)
  const [erreur, setErreur] = React.useState<string | null>(null)
  const id = React.useId()
  const url = `/api/arbres/lots/${lot.id}/mouvements`

  React.useEffect(() => {
    let perimee = false
    setEchec(false)
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((lu: Suivi) => { if (!perimee) setSuivi(lu) })
      .catch(() => { if (!perimee) setEchec(true) })
    return () => { perimee = true }
  }, [url, lecture])

  if (echec) return <><DialogHeader><DialogTitle>{lot.nom}</DialogTitle></DialogHeader><EchecChargement message="Les mouvements de ce lot n’ont pas pu être lus." onReessayer={() => setLecture((n) => n + 1)} /></>
  const effectif = suivi?.lot.effectif ?? lot.effectif

  const relire = async () => { setLecture((n) => n + 1); await onFait() }
  const noter = async (e: React.FormEvent) => {
    e.preventDefault()
    if (envoi) return
    const nombre = Number(quantite)
    if (type === "perte" && nombre === effectif && !(await confirmDialog(
      `Il ne restera aucun arbre : le lot sera clos au ${jourAffiche(jour)}. Ses récoltes, ses travaux et ses mouvements restent consultables.`,
      { title: `Perdre les ${nombreArbres(effectif)} du lot ?`, confirmLabel: "Noter la perte et clore", cancelLabel: "Revenir", variant: "warning" },
    ))) return
    setEnvoi(true)
    setErreur(null)
    const r = await envoyer(url, "POST", { type, quantite: nombre, date: jour, motif: motif || null, notes: notes.trim() || null, effectifVu: effectif })
    setEnvoi(false)
    if ("refus" in r) {
      setErreur(r.refus)
      setLecture((n) => n + 1)
      return
    }
    toast({ title: type === "perte" ? `Perte notée : ${nombreArbres(nombre)}` : `${nombreArbres(nombre)} ajoutés au lot` })
    setQuantite("")
    setNotes("")
    await relire()
  }
  const annuler = async (m: Mouvement) => {
    if (envoi || !(await confirmDialog(`${LIBELLES_MOUVEMENT_LOT[m.type]} du ${jourAffiche(m.date)}, ${nombreArbres(Math.abs(m.quantite))}. L’effectif revient à ce qu’il était.`, { title: "Annuler ce mouvement ?", confirmLabel: "Annuler le mouvement", cancelLabel: "Le garder", variant: "warning" }))) return
    setEnvoi(true)
    setErreur(null)
    const r = await envoyer(`${url}?mouvementId=${m.id}`, "DELETE")
    setEnvoi(false)
    if ("refus" in r) setErreur(r.refus)
    else toast({ title: "Mouvement annulé" })
    await relire()
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-6">Lot « {lot.nom} »</DialogTitle>
        <DialogDescription>{suivi ? `${phraseBilanLot(suivi.bilan)}.` : "Lecture des mouvements…"}</DialogDescription>
      </DialogHeader>
      {peutEcrire && !suivi?.lot.closLe && !lot.closLe && (
        <form onSubmit={noter} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor={`${id}-type`}>Mouvement</Label>
              <SelectNatif id={`${id}-type`} className="h-11" value={type} onChange={(e) => setType(e.target.value === "ajout" ? "ajout" : "perte")}>
                <option value="perte">Perte</option>
                <option value="ajout">Ajout de plants</option>
              </SelectNatif>
            </div>
            <div>
              <Label htmlFor={`${id}-nombre`}>Nombre d’arbres *</Label>
              <ChampNombre id={`${id}-nombre`} entier required min="1" max={type === "perte" ? String(effectif) : undefined} className="h-11" value={quantite} onChange={(e) => setQuantite(e.target.value)} />
            </div>
            <div>
              <Label htmlFor={`${id}-jour`}>Date *</Label>
              <Input id={`${id}-jour`} type="date" required max={todayLocalISO()} className="h-11" value={jour} onChange={(e) => setJour(e.target.value)} />
            </div>
            {type === "perte" && (
              <div>
                <Label htmlFor={`${id}-motif`}>Motif</Label>
                <SelectNatif id={`${id}-motif`} className="h-11" value={motif} onChange={(e) => setMotif(e.target.value)}>
                  <option value="">Non précisé</option>
                  {MOTIFS_PERTE.map((m) => <option key={m} value={m}>{m}</option>)}
                </SelectNatif>
              </div>
            )}
          </div>
          <div>
            <Label htmlFor={`${id}-notes`}>Note</Label>
            <Input id={`${id}-notes`} className="h-11" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <Button type="submit" className="h-11 w-full" disabled={envoi || !suivi}>{envoi ? "Enregistrement…" : type === "perte" ? "Noter la perte" : "Ajouter ces plants"}</Button>
        </form>
      )}
      {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
      {suivi && (suivi.mouvements.length === 0
        ? <p className="text-sm text-muted-foreground">Aucun mouvement noté.</p>
        : (
          <ul className="max-h-64 divide-y overflow-y-auto rounded-md border text-sm">
            {suivi.mouvements.map((m, i) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className="min-w-0 break-words">
                  <span className="font-medium">{LIBELLES_MOUVEMENT_LOT[m.type]} : {effetMouvement(m) > 0 ? "+" : "−"}{Math.abs(m.quantite)}</span>
                  <span className="block text-xs text-muted-foreground">{[jourAffiche(m.date), m.motif, m.notes, `reste ${m.effectifApres}`].filter(Boolean).join(", ")}</span>
                </span>
                {peutEcrire && i === 0 && m.type !== "individualisation" && (
                  <Button type="button" size="sm" variant="ghost" className="h-11" disabled={envoi} onClick={() => void annuler(m)}>Annuler</Button>
                )}
              </li>
            ))}
          </ul>
        ))}
      {suivi && suivi.arbres.length > 0 && (
        <details className="rounded-md border text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center px-3">Fiches issues de ce lot ({suivi.arbres.length})</summary>
          <ul className="flex max-h-40 flex-wrap gap-x-4 gap-y-1 overflow-y-auto border-t p-3">
            {suivi.arbres.map((a) => <li key={a.id}><Link href={`/verger/${a.id}`} className="underline">{a.nom}</Link></li>)}
          </ul>
        </details>
      )}
      <DialogFooter><Button type="button" variant="outline" className="h-11" onClick={onClose}>Fermer</Button></DialogFooter>
    </>
  )
}

interface Plan {
  noms: string[]; reperes: (string | null)[]; resteDansLeLot: number; travauxPrevus: number; traitementsFaits: number
  reprises: { type: string; espece: string; variete: string | null; parcelle: string | null; datePlantation: string | null }
}

function PasserEnFiches({ lot, onFait, onClose }: { lot: LotSuivi; onFait: () => void | Promise<void>; onClose: () => void }) {
  const { toast } = useToast()
  const [saisie, setSaisie] = React.useState(() => ({ nombre: String(lot.effectif), base: lot.nom, premier: "1", rang: "", placeDepart: "", type: "", date: todayLocalISO() }))
  const [plan, setPlan] = React.useState<Plan | null>(null)
  const [envoi, setEnvoi] = React.useState(false)
  const [erreur, setErreur] = React.useState<string | null>(null)
  const id = React.useId()
  const noter = (champs: Partial<typeof saisie>) => { setSaisie((s) => ({ ...s, ...champs })); setPlan(null); setErreur(null) }

  const demander = async (simuler: boolean) => {
    if (envoi) return
    setEnvoi(true)
    setErreur(null)
    const r = await envoyer(`/api/arbres/lots/${lot.id}/individualiser`, "POST", { ...saisie, effectifVu: lot.effectif, simuler })
    setEnvoi(false)
    if ("refus" in r) {
      setErreur(r.refus)
      if (!simuler) await onFait()
      return
    }
    if (simuler) {
      setPlan(r.lu as Plan)
      return
    }
    const { arbres } = r.lu as { arbres: unknown[] }
    toast({ title: arbres.length > 1 ? `${arbres.length} fiches créées` : "Fiche créée", description: "Le lot garde ses récoltes et ses travaux. Les étiquettes s’impriment depuis la liste." })
    await onFait()
    onClose()
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-6">Passer « {lot.nom} » en fiches</DialogTitle>
        <DialogDescription>Chaque arbre reçoit sa fiche et son calendrier. Les récoltes et travaux passés restent sur le lot.</DialogDescription>
      </DialogHeader>
      <form onChange={() => setErreur(null)} onSubmit={(e) => { e.preventDefault(); void demander(plan === null) }} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor={`${id}-nombre`}>Nombre de fiches *</Label>
            <ChampNombre id={`${id}-nombre`} entier required min="1" max={String(Math.min(200, lot.effectif))} className="h-11" value={saisie.nombre} onChange={(e) => noter({ nombre: e.target.value })} />
          </div>
          <div>
            <Label htmlFor={`${id}-date`}>Date *</Label>
            <Input id={`${id}-date`} type="date" required max={todayLocalISO()} className="h-11" value={saisie.date} onChange={(e) => noter({ date: e.target.value })} />
          </div>
          <div>
            <Label htmlFor={`${id}-base`}>Nom commun *</Label>
            <Input id={`${id}-base`} required maxLength={80} className="h-11" value={saisie.base} onChange={(e) => noter({ base: e.target.value })} />
          </div>
          <div>
            <Label htmlFor={`${id}-premier`}>Premier numéro *</Label>
            <ChampNombre id={`${id}-premier`} entier required min="1" className="h-11" value={saisie.premier} onChange={(e) => noter({ premier: e.target.value })} />
          </div>
          <div>
            <Label htmlFor={`${id}-rang`}>Rang</Label>
            <Input id={`${id}-rang`} maxLength={20} className="h-11" value={saisie.rang} onChange={(e) => noter({ rang: e.target.value })} placeholder="B" />
          </div>
          <div>
            <Label htmlFor={`${id}-place`}>Première place</Label>
            <ChampNombre id={`${id}-place`} entier min="1" className="h-11" value={saisie.placeDepart} onChange={(e) => noter({ placeDepart: e.target.value })} />
          </div>
        </div>
        {plan && (
          <div className="space-y-2 rounded-md border border-lin bg-papier p-3 text-sm" aria-live="polite">
            <p className="font-medium">{plan.noms.length > 1 ? `${plan.noms.length} fiches à créer` : "1 fiche à créer"}</p>
            <ul className="flex max-h-32 flex-wrap gap-x-4 gap-y-1 overflow-y-auto">
              {plan.noms.map((nom, i) => <li key={nom}>{nom}{plan.reperes[i] ? ` (${plan.reperes[i]})` : ""}</li>)}
            </ul>
            <p className="text-xs text-muted-foreground">
              Repris du lot : {[plan.reprises.espece, plan.reprises.variete, plan.reprises.parcelle, plan.reprises.datePlantation && `planté le ${jourAffiche(plan.reprises.datePlantation)}`].filter(Boolean).join(", ")}.
              {" "}{plan.resteDansLeLot > 0 ? `Reste en lot : ${nombreArbres(plan.resteDansLeLot)}.` : "Le lot sera clos, son historique reste."}
              {plan.travauxPrevus > 0 && ` ${plan.travauxPrevus > 1 ? `${plan.travauxPrevus} travaux prévus restent` : "1 travail prévu reste"} sur le lot.`}
              {plan.traitementsFaits > 0 && " Le délai avant récolte des traitements déjà faits suit les arbres."}
            </p>
            <div>
              <Label htmlFor={`${id}-type`}>Type d’arbre *</Label>
              <SelectNatif id={`${id}-type`} className="h-11" value={saisie.type || plan.reprises.type} onChange={(e) => setSaisie((s) => ({ ...s, type: e.target.value }))}>
                {TYPES_ARBRE.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </SelectNatif>
            </div>
          </div>
        )}
        {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" className="h-11" disabled={envoi} onClick={onClose}>Annuler</Button>
          <Button type="submit" className="h-11" disabled={envoi}>{envoi ? "Un instant…" : plan ? `Créer ${plan.noms.length > 1 ? `les ${plan.noms.length} fiches` : "la fiche"}` : "Voir les noms"}</Button>
        </DialogFooter>
      </form>
    </>
  )
}
