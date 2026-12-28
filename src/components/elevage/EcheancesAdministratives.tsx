"use client"

/** Échéances et aides : ce qui reste à faire, puis ce qui est clos, chacune avec son histoire et ses pièces. */

import * as React from "react"
import { PastilleEtat } from "@/components/accueil/PastilleEtat"
import { TraiterEcheanceDialog } from "@/components/elevage/TraiterEcheanceDialog"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ListeRepliable } from "@/components/ui/liste-repliable"
import { SelectNatif } from "@/components/ui/select-natif"
import { useToast } from "@/hooks/use-toast"
import { CATEGORIES_ECHEANCE, LIBELLES_CATEGORIE, LIBELLES_GESTE, type EcheanceATraiter, type GesteEcheance } from "@/lib/elevage/echeances-administratives"
import { todayLocalISO } from "@/lib/format-utils"
import { jourAffiche, jourCivilStocke } from "@/lib/jour-civil"

export interface EcheanceVue {
  id: string; libelle: string; categorie: string; dateEcheance: string; statut: string; responsable: string | null; notes: string | null; annuelle: boolean; clotureLe: string | null; version: number
  evenements: { id: string; type: string; date: string; motif: string | null; ancienneDate: string | null; nouvelleDate: string | null; fichierUrl: string | null; nomFichier: string | null; auteur: string | null }[]
  suivante: { id: string; dateEcheance: string } | null
}
type Saisie = { libelle: string; categorie: string; responsable: string; annuelle: boolean }
const VIDE = { libelle: "", categorie: "PAC", responsable: "", annuelle: false, dateEcheance: "" }

function Champs<S extends Saisie>({ id, s, changer, responsables }: { id: string; s: S; changer: (champs: Partial<Saisie>) => void; responsables: string[] }) {
  return (
    <>
      <div><Label htmlFor={`${id}-libelle`}>Libellé *</Label><Input id={`${id}-libelle`} required maxLength={200} value={s.libelle} onChange={(e) => changer({ libelle: e.target.value })} /></div>
      <div>
        <Label htmlFor={`${id}-categorie`}>Catégorie</Label>
        <SelectNatif id={`${id}-categorie`} value={s.categorie} onChange={(e) => changer({ categorie: e.target.value })}>{CATEGORIES_ECHEANCE.map((c) => <option key={c} value={c}>{LIBELLES_CATEGORIE[c]}</option>)}</SelectNatif>
      </div>
      <div>
        <Label htmlFor={`${id}-responsable`}>Responsable</Label>
        <Input id={`${id}-responsable`} list={`${id}-responsables`} maxLength={100} value={s.responsable} onChange={(e) => changer({ responsable: e.target.value })} />
        <datalist id={`${id}-responsables`}>{responsables.map((r) => <option key={r} value={r} />)}</datalist>
      </div>
      <label className="flex min-h-11 items-center gap-2 self-end text-sm sm:min-h-10"><input type="checkbox" checked={s.annuelle} onChange={(e) => changer({ annuelle: e.target.checked })} />Revient chaque année</label>
    </>
  )
}

function Histoire({ e }: { e: EcheanceVue }) {
  if (e.evenements.length === 0) return null
  return (
    <details>
      <summary className="cursor-pointer text-sm text-primary">Historique ({e.evenements.length})</summary>
      <ul className="mt-1 space-y-1 text-sm text-muted-foreground">
        {e.evenements.map((v) => (
          <li key={v.id}>
            {LIBELLES_GESTE[v.type as GesteEcheance] ?? v.type} le {jourAffiche(v.date)}{v.nouvelleDate && `, du ${jourAffiche(v.ancienneDate)} au ${jourAffiche(v.nouvelleDate)}`}{v.auteur && `, par ${v.auteur}`}{v.motif && ` : ${v.motif}`}
            {v.fichierUrl && <> <a href={v.fichierUrl} target="_blank" rel="noreferrer" className="text-primary underline">{v.nomFichier || "Justificatif"}</a></>}
          </li>
        ))}
      </ul>
    </details>
  )
}

function Ligne({ e, onTraiter, onJoindre, onModifier }: { e: EcheanceVue; onTraiter: () => void; onJoindre: () => void; onModifier: () => void }) {
  const peutEcrire = usePeutEcrire()
  const ouverte = e.statut === "a_faire"
  const retard = ouverte && (jourCivilStocke(e.dateEcheance) ?? "") < todayLocalISO()
  const faite = e.statut === "fait"
  return (
    <div id={`echeance-${e.id}`} className="scroll-mt-24 space-y-1 border-t py-3 first:border-t-0 target:bg-sauge-doux">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{e.libelle}</span>
        <PastilleEtat etat={retard ? "critique" : ouverte ? "attention" : faite ? "ok" : "neutre"} libelle={retard ? "En retard" : ouverte ? "À faire" : `${faite ? "Faite" : "Annulée"}${e.clotureLe ? ` le ${jourAffiche(e.clotureLe)}` : ""}`} />
      </div>
      <p className="text-sm text-muted-foreground">
        {[LIBELLES_CATEGORIE[e.categorie] ?? e.categorie, `au plus tard le ${jourAffiche(e.dateEcheance)}`, e.responsable, e.annuelle && "chaque année"].filter(Boolean).join(" · ")}
      </p>
      {e.notes && <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{e.notes}</p>}
      {!ouverte && e.suivante && <p className="text-sm text-muted-foreground">Prochaine échéance notée : {jourAffiche(e.suivante.dateEcheance)}</p>}
      <Histoire e={e} />
      {peutEcrire && (
        <div className="flex flex-wrap gap-2 pt-1">
          <Button type="button" variant="outline" size="sm" aria-label={`${ouverte ? "Marquer faite, reporter ou annuler" : "Rouvrir"} : ${e.libelle}`} onClick={onTraiter}>{ouverte ? "Marquer faite, reporter…" : "Rouvrir"}</Button>
          {!ouverte && <Button type="button" variant="ghost" size="sm" aria-label={`Ajouter un justificatif : ${e.libelle}`} onClick={onJoindre}>Ajouter un justificatif</Button>}
          {ouverte && <Button type="button" variant="ghost" size="sm" aria-label={`Modifier : ${e.libelle}`} onClick={onModifier}>Modifier</Button>}
        </div>
      )}
    </div>
  )
}

function ModifierEcheance({ e, responsables, onClose, onEnregistree }: { e: EcheanceVue; responsables: string[]; onClose: () => void; onEnregistree: () => void }) {
  const { toast } = useToast()
  const [s, setS] = React.useState<Saisie & { notes: string }>({ libelle: e.libelle, categorie: e.categorie, responsable: e.responsable ?? "", annuelle: e.annuelle, notes: e.notes ?? "" })
  const [erreur, setErreur] = React.useState<string | null>(null)
  const [envoi, setEnvoi] = React.useState(false)
  const enregistrer = async (ev: React.FormEvent) => {
    ev.preventDefault()
    setEnvoi(true)
    setErreur(null)
    try {
      const res = await fetch(`/api/elevage/administration/echeances/${e.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ geste: "modifier", ...s, versionLue: e.version }) })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "L’enregistrement a été refusé.")
      toast({ title: "Échéance modifiée" })
      onEnregistree()
      onClose()
    } catch (err) {
      setErreur(err instanceof TypeError ? "Pas de connexion. Votre saisie est toujours là, réessayez." : (err as Error).message)
    } finally {
      setEnvoi(false)
    }
  }
  return (
    <Dialog open onOpenChange={(ouvert) => !ouvert && onClose()}>
      <DialogContent className="max-w-lg">
        <form onChange={() => setErreur(null)} onSubmit={enregistrer} className="space-y-4">
          <DialogHeader><DialogTitle>Modifier l’échéance</DialogTitle><DialogDescription>Pour changer la date limite, reportez l’échéance : l’ancienne date reste dans l’historique.</DialogDescription></DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2"><Champs id="echeance-modif" s={s} changer={(c) => setS((v) => ({ ...v, ...c }))} responsables={responsables} /></div>
          <div><Label htmlFor="echeance-modif-notes">Notes</Label><Input id="echeance-modif-notes" maxLength={5000} value={s.notes} onChange={(ev) => setS((v) => ({ ...v, notes: ev.target.value }))} /></div>
          {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={onClose} disabled={envoi}>Fermer</Button><Button type="submit" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

interface Props {
  echeances: EcheanceVue[]
  /** Rend vrai une fois l'échéance enregistrée : la saisie se vide alors. */
  creer: (echeance: Record<string, unknown>) => Promise<boolean>
  envoi: boolean
  bloque: boolean
  erreur: string | null
  onChange: () => void
}

export function EcheancesAdministratives({ echeances, creer, envoi, bloque, erreur, onChange }: Props) {
  const peutEcrire = usePeutEcrire()
  const [s, setS] = React.useState(VIDE)
  const [traitee, setTraitee] = React.useState<EcheanceVue | null>(null)
  const [joindre, setJoindre] = React.useState(false)
  const [modifiee, setModifiee] = React.useState<EcheanceVue | null>(null)
  const ouvertes = echeances.filter((e) => e.statut === "a_faire")
  const closes = echeances.filter((e) => e.statut !== "a_faire").sort((a, b) => (b.clotureLe ?? b.dateEcheance).localeCompare(a.clotureLe ?? a.dateEcheance))
  const responsables = [...new Set(echeances.flatMap((e) => e.responsable ?? []))]
  const ligne = (e: EcheanceVue) => <Ligne key={e.id} e={e} onTraiter={() => { setJoindre(false); setTraitee(e) }} onJoindre={() => { setJoindre(true); setTraitee(e) }} onModifier={() => setModifiee(e)} />
  // Lien du calendrier : la liste arrive après la page, le navigateur n'avait encore rien à montrer.
  const pretes = echeances.length > 0
  React.useEffect(() => {
    if (pretes && window.location.hash.startsWith("#echeance-")) document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: "center" })
  }, [pretes])
  const aTraiter: EcheanceATraiter | null = traitee && { id: traitee.id, libelle: traitee.libelle, dateEcheance: jourCivilStocke(traitee.dateEcheance)!, annuelle: traitee.annuelle, version: traitee.version, suivante: jourCivilStocke(traitee.suivante?.dateEcheance) }
  return (
    <Card>
      <CardHeader><CardTitle>Échéances et aides</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {peutEcrire && (
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); if (await creer({ ...s })) setS(VIDE) }}>
            <Champs id="echeance" s={s} changer={(c) => setS((v) => ({ ...v, ...c }))} responsables={responsables} />
            <div><Label htmlFor="echeance-date">À faire au plus tard le *</Label><Input id="echeance-date" type="date" required value={s.dateEcheance} onChange={(e) => setS((v) => ({ ...v, dateEcheance: e.target.value }))} /></div>
            <Button type="submit" className="self-end" disabled={bloque}>{envoi ? "Ajout…" : "Ajouter l’échéance"}</Button>
          </form>
        )}
        {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
        <div>{ouvertes.length ? <ListeRepliable elements={ouvertes} limite={10} nom="échéances à faire">{ligne}</ListeRepliable> : <p className="text-sm text-muted-foreground">Aucune démarche en attente.</p>}</div>
        {closes.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm font-medium">Faites et annulées ({closes.length})</summary>
            <ListeRepliable elements={closes} limite={10} nom="échéances closes">{ligne}</ListeRepliable>
          </details>
        )}
        <TraiterEcheanceDialog echeance={aTraiter} geste={traitee?.statut === "a_faire" ? undefined : joindre ? "piece" : "rouverte"} onClose={() => setTraitee(null)} onEnregistree={onChange} />
        {modifiee && <ModifierEcheance e={modifiee} responsables={responsables} onClose={() => setModifiee(null)} onEnregistree={onChange} />}
      </CardContent>
    </Card>
  )
}
