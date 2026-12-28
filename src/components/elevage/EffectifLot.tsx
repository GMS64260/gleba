"use client"

/** Effectif d'un lot à une date, avec son calcul ; saisie, précision et annulation d'une entrée, d'une sortie ou d'un comptage. */

import * as React from "react"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { Skeleton } from "@/components/ui/skeleton"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { useToast } from "@/hooks/use-toast"
import { LIBELLES_NATURE, NATURES_ENTREE, NATURES_SORTIE, estEntree, type EffectifAuJour, type LigneEffectif } from "@/lib/elevage/effectif-au-jour"
import { confirmDialog } from "@/lib/global-dialog"
import { formatNombre, todayLocalISO } from "@/lib/format-utils"
import { jourAffiche, jourEnLettres } from "@/lib/jour-civil"

/** Ces mouvements se déclarent : la précision dit avec qui. */
const MOUVEMENTS_DECLARES: Record<string, string> = { achat: "Exploitation d’origine", don_recu: "Exploitation d’origine", vente: "Exploitation de destination", don: "Exploitation de destination" }

type Mouvement = LigneEffectif & Required<Pick<LigneEffectif, "mouvement">>
type Annule = { id: string; jour: string; nature: string; quantite: number; compte: number | null; motif: string | null; annuleLe: string; annulePar: string | null; annuleMotif: string | null }
type Lecture = { date: string; arrivee: string; effectif: EffectifAuJour | null; comptage: { jour: string; compte: number } | null; annules: Annule[] }
const tetes = (n: number) => `${formatNombre(n)} tête${n > 1 ? "s" : ""}`
const lireRefus = (err: unknown, defaut: string) => (err instanceof TypeError ? "Pas de connexion. Votre saisie est toujours là, réessayez." : err instanceof Error ? err.message : defaut)

export const libelleEffectif = (e: Pick<EffectifAuJour, "effectif" | "maximum">) => {
  const nombre = e.maximum > e.effectif ? `entre ${formatNombre(e.effectif)} et ${formatNombre(e.maximum)}` : formatNombre(e.effectif)
  return `${nombre} tête${e.maximum > 1 ? "s" : ""}`
}

export function DetailEffectif({ lignes, onCorriger }: { lignes: LigneEffectif[]; onCorriger?: (ligne: Mouvement) => void }) {
  return (
    <ul className="divide-y text-sm">
      {lignes.map((l, i) => (
        <li key={l.mouvement?.id ?? i} className="flex items-baseline justify-between gap-3 py-1.5">
          <span className="min-w-0 flex-1 break-words"><span className="tabular-nums text-muted-foreground">{jourAffiche(l.jour)}</span> {l.libelle}</span>
          {onCorriger && l.mouvement && <button type="button" className="shrink-0 px-1 py-2 text-primary underline sm:py-0" aria-label={`Corriger : ${l.libelle}, ${jourAffiche(l.jour)}`} onClick={() => onCorriger(l as Mouvement)}>Corriger</button>}
          <span className="shrink-0 tabular-nums">{l.tetes > 0 ? "+" : l.tetes < 0 ? "−" : ""}{formatNombre(Math.abs(l.tetes))}</span>
        </li>
      ))}
    </ul>
  )
}

export function EffectifLot({ lotId, nom, actif, version, onChange }: { lotId: number; nom: string; actif: boolean; version: number; onChange: () => void }) {
  const id = React.useId()
  const peutEcrire = usePeutEcrire()
  const [date, setDate] = React.useState(() => todayLocalISO())
  const [ouvert, setOuvert] = React.useState(false)
  const [corrige, setCorrige] = React.useState<Mouvement | null>(null)
  const { donnees, erreur, recharger } = useChargement<Lecture>(date ? `effectif:${lotId}:${date}:${version}` : null, (signal) => lireJson<{ data: Lecture }>(`/api/elevage/lots/${lotId}/effectif?date=${date}`, signal).then((r) => r.data))
  const e = donnees?.effectif
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">Effectif à une date</CardTitle>
          {actif && peutEcrire && <Button size="sm" variant="outline" className="min-h-11 sm:min-h-9" onClick={() => setOuvert(true)}>Entrée, sortie ou comptage</Button>}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="w-44"><Label htmlFor={`${id}-date`}>Au</Label><Input id={`${id}-date`} type="date" required max={todayLocalISO()} value={date} onChange={(ev) => setDate(ev.target.value)} /></div>
        {!!erreur && <EchecChargement message="L’effectif n’a pas pu être calculé." onReessayer={() => void recharger()} />}
        {date && !donnees && !erreur && <Skeleton className="h-20 w-full" />}
        {donnees && !e && <p className="text-sm text-muted-foreground">{donnees.arrivee > donnees.date ? `Ce lot est arrivé le ${jourAffiche(donnees.arrivee)}.` : "Ce lot était clos à cette date."}</p>}
        {e && (
          <>
            <p role="status"><span className="text-lg font-semibold">{libelleEffectif(e)}</span>{e.nominatifs > 0 && <span className="text-sm text-muted-foreground">, dont {formatNombre(e.nominatifs)} avec une fiche</span>}</p>
            {e.avertissements.map((a) => <p key={a} className="text-sm text-amber-800">{a}</p>)}
            <DetailEffectif lignes={e.lignes} onCorriger={actif && peutEcrire ? setCorrige : undefined} />
          </>
        )}
        {donnees && donnees.annules.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm text-primary">Mouvements annulés ({donnees.annules.length})</summary>
            <ul className="mt-1 space-y-1 text-sm text-muted-foreground">
              {donnees.annules.map((a) => (
                <li key={a.id} className="break-words">
                  {jourAffiche(a.jour)} {LIBELLES_NATURE[a.nature] ?? a.nature}, {tetes(a.compte ?? Math.abs(a.quantite))}{a.motif && ` : ${a.motif}`}. Annulé le {jourAffiche(a.annuleLe)}{a.annulePar && ` par ${a.annulePar}`} : {a.annuleMotif}
                </li>
              ))}
            </ul>
          </details>
        )}
      </CardContent>
      <Dialog open={ouvert} onOpenChange={setOuvert}>
        {ouvert && <Saisie lotId={lotId} nom={nom} onClose={() => setOuvert(false)} onEnregistre={onChange} />}
      </Dialog>
      <Dialog open={corrige !== null} onOpenChange={(o) => !o && setCorrige(null)}>
        {corrige && <Correction key={corrige.mouvement.id} lotId={lotId} ligne={corrige} onClose={() => setCorrige(null)} onEnregistre={onChange} />}
      </Dialog>
    </Card>
  )
}

function Saisie({ lotId, nom, onClose, onEnregistre }: { lotId: number; nom: string; onClose: () => void; onEnregistre: () => void }) {
  const { toast } = useToast()
  const id = React.useId()
  const [nature, setNature] = React.useState("mort")
  const [date, setDate] = React.useState(() => todayLocalISO())
  const [quantite, setQuantite] = React.useState("")
  const [motif, setMotif] = React.useState("")
  const [dejaRetiree, setDejaRetiree] = React.useState(false)
  const [avantComptage, setAvantComptage] = React.useState(false)
  const [erreur, setErreur] = React.useState<string | null>(null)
  const [envoi, setEnvoi] = React.useState(false)
  const enCours = React.useRef(false)
  const comptage = nature === "comptage", sortie = !comptage && !estEntree(nature)
  const { donnees } = useChargement<Lecture>(date ? `effectif-saisie:${lotId}:${date}` : null, (signal) => lireJson<{ data: Lecture }>(`/api/elevage/lots/${lotId}/effectif?date=${date}`, signal).then((r) => r.data))
  const e = donnees?.effectif
  const sansDate = sortie ? e?.sansDate ?? 0 : 0
  const fixe = donnees?.comptage, leJourMeme = fixe?.jour === date

  const enregistrer = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (enCours.current) return
    const n = Number(quantite)
    if (quantite.trim() === "" || !Number.isInteger(n) || n < (comptage ? 0 : 1)) return setErreur("Indiquez un nombre entier de têtes.")
    if (comptage && !motif.trim()) return setErreur("Indiquez d’où vient l’écart, ou « conforme ».")
    enCours.current = true
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await fetch(`/api/elevage/lots/${lotId}/effectif`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nature, date, motif, ...(comptage ? { compte: n } : { quantite: n }), ...(sansDate > 0 && dejaRetiree && { dejaRetiree: true }), ...(leJourMeme && avantComptage && { avantComptage: true }) }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "L’enregistrement a été refusé.")
      toast({ title: `${LIBELLES_NATURE[nature]} : ${tetes(n)}`, description: nom })
      onEnregistre()
      onClose()
    } catch (err) {
      setErreur(lireRefus(err, "L’enregistrement a été refusé."))
    } finally {
      enCours.current = false
      setEnvoi(false)
    }
  }

  return (
    <DialogContent className="max-w-md">
      <form onChange={() => setErreur(null)} onSubmit={enregistrer} className="space-y-4">
        <DialogHeader>
          <DialogTitle>{nom}</DialogTitle>
          <DialogDescription>Pour les têtes sans fiche. Un abattage, une naissance ou la sortie d’un animal qui a sa fiche se note à sa place habituelle.</DialogDescription>
        </DialogHeader>
        <div>
          <Label htmlFor={`${id}-nature`}>Que s’est-il passé ?</Label>
          <SelectNatif id={`${id}-nature`} value={nature} onChange={(ev) => { setNature(ev.target.value); setErreur(null) }}>
            <optgroup label="Sortie">{NATURES_SORTIE.map((n) => <option key={n} value={n}>{LIBELLES_NATURE[n]}</option>)}</optgroup>
            <optgroup label="Entrée">{NATURES_ENTREE.map((n) => <option key={n} value={n}>{LIBELLES_NATURE[n]}</option>)}</optgroup>
            <optgroup label="Vérification"><option value="comptage">Comptage sur place</option></optgroup>
          </SelectNatif>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label htmlFor={`${id}-date`}>Date *</Label><Input id={`${id}-date`} type="date" required max={todayLocalISO()} value={date} onChange={(ev) => setDate(ev.target.value)} /></div>
          <div><Label htmlFor={`${id}-quantite`}>{comptage ? "Têtes comptées *" : "Nombre de têtes *"}</Label><ChampNombre id={`${id}-quantite`} entier required value={quantite} onChange={(ev) => setQuantite(ev.target.value)} /></div>
        </div>
        {donnees && <p className="text-sm text-muted-foreground">{e ? `Gleba en compte ${libelleEffectif(e)} le ${jourEnLettres(date)}.` : `Ce lot est arrivé le ${jourAffiche(donnees.arrivee)}.`}</p>}
        {sansDate > 0 && (
          <label className="flex min-h-11 items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={dejaRetiree} onChange={(ev) => setDejaRetiree(ev.target.checked)} />
            Déjà retirées de l’effectif, je note seulement la date ({formatNombre(sansDate)} sortie{sansDate > 1 ? "s" : ""} sans date)
          </label>
        )}
        {fixe && (comptage
          ? leJourMeme && <p className="text-sm text-muted-foreground">Ce comptage remplacera celui du même jour ({tetes(fixe.compte)}).</p>
          : leJourMeme ? (
            <label className="flex min-h-11 items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={avantComptage} onChange={(ev) => setAvantComptage(ev.target.checked)} />
              C’était avant le comptage de ce jour ({tetes(fixe.compte)}) : l’effectif ne change pas
            </label>
          ) : <p className="text-sm text-muted-foreground">Le comptage du {jourAffiche(fixe.jour)} ({tetes(fixe.compte)}) fait foi : l’effectif d’aujourd’hui ne changera pas.</p>)}
        <div><Label htmlFor={`${id}-motif`}>{comptage ? "Explication de l’écart *" : MOUVEMENTS_DECLARES[nature] ?? "Précision"}</Label><Input id={`${id}-motif`} maxLength={300} value={motif} onChange={(ev) => setMotif(ev.target.value)} /></div>
        {MOUVEMENTS_DECLARES[nature] && <p className="text-sm text-muted-foreground">Demandée pour la déclaration du mouvement ; elle se complète aussi plus tard.{(nature === "vente" || nature === "achat") && " Le montant se note à part, en comptabilité."}</p>}
        {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={envoi}>Fermer</Button>
          <Button type="submit" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}

/** Le nombre et la date ne se réécrivent pas : on annule, avec un motif, puis on ressaisit. */
function Correction({ lotId, ligne, onClose, onEnregistre }: { lotId: number; ligne: Mouvement; onClose: () => void; onEnregistre: () => void }) {
  const { toast } = useToast()
  const id = React.useId()
  const m = ligne.mouvement
  const [annule, setAnnule] = React.useState(false)
  const [precision, setPrecision] = React.useState(m.motif ?? "")
  const [raison, setRaison] = React.useState("")
  const [erreur, setErreur] = React.useState<string | null>(null)
  const [envoi, setEnvoi] = React.useState(false)
  const enCours = React.useRef(false)
  const nom = `${LIBELLES_NATURE[m.nature] ?? m.nature} du ${jourAffiche(ligne.jour)}`

  const envoyer = async (confirmerDeclare: boolean): Promise<boolean> => {
    const res = await fetch(`/api/elevage/lots/${lotId}/effectif`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(annule ? { geste: "annuler", mouvementId: m.id, motif: raison, ...(confirmerDeclare && { confirmerDeclare }) } : { geste: "preciser", mouvementId: m.id, motif: precision }),
    })
    if (res.ok) return true
    const refus = await res.json().catch(() => null)
    if (refus?.code === "MOUVEMENT_DECLARE" && !confirmerDeclare) return (await confirmDialog(refus.error, { title: "Mouvement déjà déclaré", confirmLabel: "Annuler quand même" })) ? envoyer(true) : false
    throw new Error(refus?.error || "La correction a été refusée.")
  }
  const enregistrer = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (enCours.current) return
    if (annule && !raison.trim()) return setErreur("Indiquez pourquoi : le motif reste sur la fiche du lot.")
    enCours.current = true
    setEnvoi(true)
    setErreur(null)
    try {
      if (!(await envoyer(false))) return
      toast({ title: annule ? "Mouvement annulé" : "Précision enregistrée", description: nom })
      onEnregistre()
      onClose()
    } catch (err) {
      setErreur(lireRefus(err, "La correction a été refusée."))
    } finally {
      enCours.current = false
      setEnvoi(false)
    }
  }

  return (
    <DialogContent className="max-w-md">
      <form onChange={() => setErreur(null)} onSubmit={enregistrer} className="space-y-4">
        <DialogHeader>
          <DialogTitle>{nom}</DialogTitle>
          <DialogDescription>{annule ? "Annulé, ce mouvement ne comptera plus dans l’effectif ni dans les registres. Il restera lisible sur cette fiche, avec votre motif." : `${ligne.libelle}. Pour changer la date ou le nombre, annulez-le puis notez-le de nouveau.`}</DialogDescription>
        </DialogHeader>
        {annule
          ? <div><Label htmlFor={`${id}-raison`}>Pourquoi l’annuler ? *</Label><Input id={`${id}-raison`} required maxLength={300} value={raison} onChange={(ev) => setRaison(ev.target.value)} /></div>
          : <div><Label htmlFor={`${id}-precision`}>{m.nature === "comptage" ? "Explication de l’écart" : MOUVEMENTS_DECLARES[m.nature] ?? "Précision"}</Label><Input id={`${id}-precision`} maxLength={300} value={precision} onChange={(ev) => setPrecision(ev.target.value)} /></div>}
        {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
        <DialogFooter className="gap-2">
          <Button type="button" variant="ghost" className="sm:mr-auto" disabled={envoi} onClick={() => { setAnnule(!annule); setErreur(null) }}>{annule ? "Retour" : "Annuler ce mouvement"}</Button>
          <Button type="button" variant="outline" onClick={onClose} disabled={envoi}>Fermer</Button>
          <Button type="submit" variant={annule ? "destructive" : "default"} disabled={envoi}>{envoi ? "Enregistrement…" : annule ? "Confirmer l’annulation" : "Enregistrer"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
