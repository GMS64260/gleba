"use client"

/** Partager une charge commune entre ateliers. La dépense, sa TVA et son règlement restent uniques. */

import * as React from "react"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { Skeleton } from "@/components/ui/skeleton"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { useToast } from "@/hooks/use-toast"
import { avecEtatVu, CODE_FICHE_CHANGEE } from "@/lib/api/etat-vu"
import { MODULE_COMPTA_LABELS, MODULES_COMPTA, type ModuleCompta } from "@/lib/comptabilite/modules"
import { ATELIERS_REPARTIS, AUCUN_PARTAGE, BASES_REPARTITION, LIBELLES_BASE, repartirCharge, UNITES_BASE, type BaseRepartition, type CleRepartition } from "@/lib/comptabilite/repartition-charges"
import { formatMontantDevise, formatNombre, symboleDevise } from "@/lib/format-utils"
import { jourAffiche } from "@/lib/jour-civil"
import { lireNombreSaisi } from "@/lib/saisie/nombre"
import type { Devise } from "@/lib/territoires"

type Cle = CleRepartition & { id: string; du: string; au: string; parAtelier: Record<ModuleCompta, number>; depasse: boolean; auteur: string | null; creeeLe: string; remplaceeLe: string | null; remplaceePar: string | null; remplaceeMotif: string | null }
type Lecture = {
  depense: { id: number; description: string; date: string; montant: number; atelier: ModuleCompta }
  devise: Devise
  active: Cle | null; historique: Cle[]; periode: { du: string; au: string }
  mesures: Record<"heures" | "surface", Record<(typeof ATELIERS_REPARTIS)[number], number | null>>
}
type Valeurs = Record<(typeof ATELIERS_REPARTIS)[number], string>
const VIDES: Valeurs = { potager: "", verger: "", elevage: "" }
const enTexte = (n: number) => String(n).replace(".", ",")

export function RepartirCharge({ depenseId, partagee, onChange }: { depenseId: number; partagee: boolean; onChange: () => void }) {
  const [ouvert, setOuvert] = React.useState(false)
  const peutEcrire = usePeutEcrire()
  if (!peutEcrire && !partagee) return null
  return (
    <Dialog open={ouvert} onOpenChange={setOuvert}>
      <DialogTrigger asChild><Button variant="outline" size="sm" className="h-8">{partagee ? "Partage" : "Partager"}</Button></DialogTrigger>
      {ouvert && <Partage depenseId={depenseId} peutEcrire={peutEcrire} onClose={() => setOuvert(false)} onChange={onChange} />}
    </Dialog>
  )
}

function Partage({ depenseId, peutEcrire, onClose, onChange }: { depenseId: number; peutEcrire: boolean; onClose: () => void; onChange: () => void }) {
  const { toast } = useToast()
  const id = React.useId()
  const [lu, setLu] = React.useState<Lecture | null>(null)
  const devise = lu?.devise ?? "EUR"
  const euros = (n: number) => formatMontantDevise(n, devise)
  const [base, setBase] = React.useState<BaseRepartition>("pourcentage")
  const [valeurs, setValeurs] = React.useState<Valeurs>(VIDES)
  const [periode, setPeriode] = React.useState<{ du: string; au: string } | null>(null)
  const [motif, setMotif] = React.useState("")
  const [erreur, setErreur] = React.useState<string | null>(null)
  const [envoi, setEnvoi] = React.useState(false)
  const prete = React.useRef(false)
  /** Partage que le formulaire montre : celui de l'ouverture, puis celui qu'un refus a fait relire. */
  const vue = React.useRef<string>(AUCUN_PARTAGE)
  const periodeLisible = !periode || (periode.du !== "" && periode.au !== "" && periode.du <= periode.au)
  const adresse = `/api/comptabilite/depenses/${depenseId}/repartition`
  const { donnees, erreur: panne, recharger } = useChargement<Lecture>(periodeLisible ? `partage:${depenseId}:${periode?.du ?? ""}:${periode?.au ?? ""}` : null,
    (signal) => lireJson<{ data: Lecture }>(periode ? `${adresse}?du=${periode.du}&au=${periode.au}` : adresse, signal).then((r) => r.data))
  const montrer = React.useCallback((active: Lecture["active"]) => {
    if (active) setBase(active.base)
    setValeurs({ ...VIDES, ...Object.fromEntries((active?.parts ?? []).map((p) => [p.atelier, enTexte(p.valeur)])) })
  }, [])
  // La clé en vigueur remplit le formulaire une seule fois : changer la période ne l'efface pas.
  React.useEffect(() => {
    if (donnees) setLu(donnees)
    if (!donnees || prete.current) return
    prete.current = true
    vue.current = donnees.active?.id ?? AUCUN_PARTAGE
    setPeriode(donnees.periode)
    montrer(donnees.active)
  }, [donnees, montrer])

  const nombres = ATELIERS_REPARTIS.map((atelier) => ({ atelier, valeur: lireNombreSaisi(valeurs[atelier]) ?? 0 }))
  const parts = nombres.filter((p) => p.valeur > 0)
  const total = parts.reduce((s, p) => s + p.valeur, 0)
  const apercu = lu && parts.length > 0 ? repartirCharge(lu.depense.montant, { base, parts }, devise === "XPF" ? 0 : 2) : null
  // Dit pendant la saisie : une répartition qui dépasse ne se présente pas comme valide.
  const exces = base === "pourcentage" && total > 100.000001 ? `Les parts font ${formatNombre(total, 2)} %, soit ${formatNombre(total - 100, 2)} % de trop.`
    : lu && apercu?.depasse ? `Les parts font ${euros(total)}, soit ${euros(total - Math.abs(lu.depense.montant))} de trop.` : null
  const mesures = base === "heures" || base === "surface" ? lu?.mesures[base] : undefined

  const envoyer = async (methode: "PUT" | "DELETE") => {
    if (envoi || !lu || !periode) return
    if (methode === "PUT") {
      if (nombres.some((p) => !(p.valeur >= 0))) return setErreur("Indiquez des nombres positifs.")
      if (parts.length === 0) return setErreur("Indiquez la part d’au moins un atelier.")
      if (!periodeLisible) return setErreur("La fin de la période vient avant son début.")
      if (exces) return setErreur(exces)
    }
    if (lu.active && !motif.trim()) return setErreur(methode === "PUT" ? "Indiquez pourquoi la répartition change." : "Indiquez pourquoi vous retirez ce partage.")
    setEnvoi(true)
    setErreur(null)
    try {
      const res = methode === "PUT"
        ? await fetch(avecEtatVu(adresse, vue.current), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ base, parts, du: periode.du, au: periode.au, motif: motif.trim() || null }) })
        : await fetch(avecEtatVu(`${adresse}?motif=${encodeURIComponent(motif.trim())}`, vue.current), { method: "DELETE" })
      const refus = res.ok ? null : await res.json().catch(() => null)
      if (refus?.code === CODE_FICHE_CHANGEE) {
        // Partagée autrement sur un autre poste : le partage du moment est relu et décrit. Un retrait le montre ; une
        // nouvelle répartition garde la saisie, et se confirme en connaissance de cause.
        const { data: relue } = await lireJson<{ data: Lecture }>(methode === "PUT" ? `${adresse}?du=${periode.du}&au=${periode.au}` : adresse, new AbortController().signal)
        vue.current = relue.active?.id ?? AUCUN_PARTAGE
        setLu(relue)
        if (methode === "DELETE") { montrer(relue.active); setPeriode(relue.periode) }
        const parts = relue.active ? MODULES_COMPTA.filter((m) => relue.active!.parAtelier[m] !== 0).map((m) => `${m === "autre" ? "non affecté" : MODULE_COMPTA_LABELS[m]} ${euros(relue.active!.parAtelier[m])}`).join(", ") : ""
        return setErreur(`Ce partage a été modifié ailleurs entre-temps : rien n’a été changé. ${parts ? `La dépense est maintenant partagée ainsi : ${parts}.` : "La dépense n’est plus partagée."} Vérifiez, puis recommencez si c’est toujours voulu.`)
      }
      if (!res.ok) throw new Error(refus?.error || "L’enregistrement a été refusé.")
      toast({ title: methode === "PUT" ? "Charge partagée" : "Partage retiré", description: lu.depense.description })
      onChange()
      onClose()
    } catch (err) {
      setErreur(err instanceof TypeError ? "Pas de connexion. Votre saisie est toujours là, réessayez." : err instanceof Error ? err.message : "L’enregistrement a été refusé.")
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Partager entre ateliers</DialogTitle>
        <DialogDescription>{lu ? `${lu.depense.description.replace(/[\s.]+$/, "")}, ${euros(lu.depense.montant)} le ${jourAffiche(lu.depense.date)}. ` : ""}La facture, sa TVA et son règlement ne changent pas.</DialogDescription>
      </DialogHeader>
      {!!panne && !lu && <EchecChargement message="Cette dépense n’a pas pu être lue." onReessayer={() => void recharger()} />}
      {!lu && !panne && <Skeleton className="h-40 w-full" />}
      {lu && periode && (
        <form onChange={() => setErreur(null)} noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); void envoyer("PUT") }}>
          <fieldset disabled={!peutEcrire} className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="col-span-2 sm:col-span-1">
                <Label htmlFor={`${id}-base`}>Partager selon</Label>
                <SelectNatif id={`${id}-base`} value={base} onChange={(e) => { setBase(e.target.value as BaseRepartition); setValeurs(VIDES) }}>
                  {BASES_REPARTITION.map((b) => <option key={b} value={b}>{LIBELLES_BASE[b]}</option>)}
                </SelectNatif>
              </div>
              <div><Label htmlFor={`${id}-du`}>Utilisée du</Label><Input id={`${id}-du`} type="date" required value={periode.du} onChange={(e) => setPeriode({ ...periode, du: e.target.value })} /></div>
              <div><Label htmlFor={`${id}-au`}>au</Label><Input id={`${id}-au`} type="date" required value={periode.au} onChange={(e) => setPeriode({ ...periode, au: e.target.value })} /></div>
            </div>
            <ul className="divide-y">
              {ATELIERS_REPARTIS.map((a) => {
                const note = mesures?.[a], nom = MODULE_COMPTA_LABELS[a]
                return (
                  <li key={a} className="grid grid-cols-[1fr_7rem] items-center gap-x-3 gap-y-1 py-2 sm:grid-cols-[1fr_8rem_6.5rem]">
                    <Label htmlFor={`${id}-${a}`}>{nom}</Label>
                    <div className="flex items-center gap-2">
                      <ChampDecimal id={`${id}-${a}`} value={valeurs[a]} onValeur={(v) => setValeurs((x) => ({ ...x, [a]: v }))} />
                      <span className="w-6 text-sm text-muted-foreground">{UNITES_BASE[base] || symboleDevise(devise)}</span>
                    </div>
                    <span className="col-start-2 text-sm tabular-nums sm:col-start-3 sm:text-right">{apercu && !exces && apercu.parAtelier[a] !== 0 ? euros(apercu.parAtelier[a]) : ""}</span>
                    {mesures && (
                      <p className="col-span-full text-sm text-muted-foreground">
                        {note == null ? (base === "heures" ? "Aucune durée notée sur la période." : "Surface non connue.") : <>
                          Noté dans Gleba : {formatNombre(note, 1)} {UNITES_BASE[base]}{" "}
                          {peutEcrire && <button type="button" className="px-1 py-2 text-primary underline sm:py-0" aria-label={`Reprendre ${formatNombre(note, 1)} ${UNITES_BASE[base]} pour ${nom}`} onClick={() => { setValeurs((x) => ({ ...x, [a]: enTexte(note) })); setErreur(null) }}>Reprendre</button>}
                        </>}
                      </p>
                    )}
                  </li>
                )
              })}
            </ul>
            {lu.active?.depasse && <p className="text-sm text-amber-800">La dépense a baissé depuis ce partage : ses montants sont réduits à proportion. Corrigez-les.</p>}
            {apercu && <p role="status" className={exces ? "text-sm text-destructive" : "text-sm"}>{exces ? (erreur === exces ? "" : exces) : apercu.parAtelier.autre !== 0 ? <>Non affecté : <strong>{euros(apercu.parAtelier.autre)}</strong>, laissé dans les frais généraux.</> : "Toute la charge est affectée."}</p>}
            {lu.active && peutEcrire && <div><Label htmlFor={`${id}-motif`}>Pourquoi ce changement *</Label><Input id={`${id}-motif`} maxLength={300} value={motif} onChange={(e) => setMotif(e.target.value)} /></div>}
          </fieldset>
          {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Fermer</Button>
            {lu.active && peutEcrire && <Button type="button" variant="outline" disabled={envoi} onClick={() => void envoyer("DELETE")}>Retirer le partage</Button>}
            {peutEcrire && <Button type="submit" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer"}</Button>}
          </DialogFooter>
          {lu.historique.length > 0 && (
            <details>
              <summary className="cursor-pointer text-sm text-primary">Anciens partages ({lu.historique.length})</summary>
              <ul className="mt-1 space-y-2 text-sm text-muted-foreground">
                {lu.historique.map((c) => (
                  <li key={c.id} className="break-words">
                    {LIBELLES_BASE[c.base]}, du {jourAffiche(c.du)} au {jourAffiche(c.au)} : {MODULES_COMPTA.filter((m) => c.parAtelier[m] !== 0).map((m) => `${m === "autre" ? "non affecté" : MODULE_COMPTA_LABELS[m]} ${euros(c.parAtelier[m])}`).join(", ")}.
                    {" "}Changé le {jourAffiche(c.remplaceeLe!)}{c.remplaceePar && ` par ${c.remplaceePar}`} : {c.remplaceeMotif}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </form>
      )}
    </DialogContent>
  )
}
