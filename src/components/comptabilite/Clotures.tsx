"use client"

/** Clôtures d'exercice : contrôler puis clore une année, retrouver ses éditions, rouvrir la dernière. */

import * as React from "react"
import Link from "next/link"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { useDevise } from "@/hooks/use-devise"
import { useToast } from "@/hooks/use-toast"
import type { Controle, ResumeCloture } from "@/lib/comptabilite/cloture"
import { jourLocalISO, jourAffiche } from "@/lib/jour-civil"
import { Champ, Chiffre, envoyerSaisie, montantEn, Refus, useEnvoi } from "./patrimoine-commun"

const API = "/api/comptabilite/clotures"
interface Liste { clotures: ResumeCloture[]; aClore: number[]; proprietaire: boolean; gestion: boolean }
interface Bilan { annee: number; controles: Controle[]; resultat: number; totalBilan: number; /** Ce que cette préparation montre, rendu tel quel avec la confirmation. */ empreinte?: string }

export const jourDe = (instant: string) => jourAffiche(jourLocalISO(new Date(instant)))
export const signature = (c: Pick<ResumeCloture, "closLe" | "auteur">) => `Clos le ${jourDe(c.closLe)}${c.auteur ? ` par ${c.auteur}` : ""}`
export const reouverture = (c: ResumeCloture) => (c.rouverteLe ? `Rouvert le ${jourDe(c.rouverteLe)}${c.rouvertePar ? ` par ${c.rouvertePar}` : ""} : ${c.rouverteMotif}` : null)

export function Clotures() {
  const { donnees, erreur, recharger } = useChargement<Liste>("clotures", (signal) => lireJson<{ data: Liste }>(API, signal).then((r) => r.data))
  const [annee, setAnnee] = React.useState<number | null>(null)
  const peutEcrire = usePeutEcrire(), devise = useDevise() ?? "EUR"
  const choisie = annee !== null && donnees?.aClore.includes(annee) ? annee : donnees?.aClore[0]
  const enVigueur = donnees?.clotures.filter((c) => c.statut === "close") ?? []
  const annees = [...new Set(donnees?.clotures.map((c) => c.annee) ?? [])]
  return (
    <main className="container mx-auto max-w-4xl space-y-5 px-4 py-6">
      <div>
        <Link href="/comptabilite/rapports" className="text-sm text-primary underline">Rapports</Link>
        <h1 className="text-2xl font-bold">Clôtures</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">Clore une année fige ses comptes : plus rien ne s’y ajoute, ne s’y corrige ni ne s’y supprime. Ses créances, ses dettes et sa trésorerie ouvrent l’année suivante.</p>
      </div>
      {!!erreur && <EchecChargement message="Les clôtures n’ont pas pu être lues." onReessayer={() => void recharger()} />}
      {!donnees && !erreur && <Skeleton className="h-40 w-full" />}
      {donnees && !donnees.gestion && <p className="max-w-2xl text-sm">Clore une année fait partie de l’offre Complet. Vos années closes restent lisibles, et peuvent se rouvrir. <Link href="/parametres?section=abonnement" className="text-primary underline underline-offset-2">Voir l’abonnement</Link></p>}
      {donnees?.gestion && choisie !== undefined && (
        <Card>
          <CardHeader className="flex-row flex-wrap items-end justify-between gap-3 space-y-0 pb-3">
            <CardTitle className="text-lg">Clore l’exercice {choisie}</CardTitle>
            {donnees.aClore.length > 1 && (
              <div className="w-36"><Label htmlFor="exercice-a-clore">Exercice</Label><SelectNatif id="exercice-a-clore" value={choisie} onChange={(e) => setAnnee(Number(e.target.value))}>{donnees.aClore.map((a) => <option key={a} value={a}>{a}</option>)}</SelectNatif></div>
            )}
          </CardHeader>
          <CardContent><Preparation key={choisie} annee={choisie} premiere={enVigueur.length === 0} peutEcrire={peutEcrire} devise={devise} onClos={() => void recharger()} /></CardContent>
        </Card>
      )}
      {donnees?.gestion && choisie === undefined && <p className="text-sm text-muted-foreground">{enVigueur.length ? `L’exercice ${enVigueur[0].annee + 1} pourra se clore à partir du 1er janvier ${enVigueur[0].annee + 2}.` : "Aucune année terminée à clore."}</p>}
      {annees.length > 0 && (
        <Card>
          <CardHeader className="pb-1"><CardTitle className="text-lg">Exercices clos</CardTitle></CardHeader>
          <CardContent>
            <ul className="divide-y">{annees.map((a) => <Exercice key={a} annee={a} editions={donnees!.clotures.filter((c) => c.annee === a)} rouvrable={donnees!.proprietaire && peutEcrire && enVigueur[0]?.annee === a} devise={devise} onRouvert={() => void recharger()} />)}</ul>
          </CardContent>
        </Card>
      )}
    </main>
  )
}

const TITRES: Record<Controle["gravite"], string> = { bloquant: "À corriger avant de clore", a_verifier: "À vérifier", info: "À savoir" }
export function Controles({ controles }: { controles: Controle[] }) {
  return (["bloquant", "a_verifier", "info"] as const).map((g) => {
    const liste = controles.filter((c) => c.gravite === g)
    return liste.length > 0 && (
      <div key={g}>
        <h3 className={`font-medium ${g === "bloquant" ? "text-red-700" : ""}`}>{TITRES[g]}</h3>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{liste.map((c) => <li key={c.cle}>{c.texte}{c.lien && <> <Link href={c.lien} className="whitespace-nowrap text-primary underline underline-offset-2">Voir<span className="sr-only"> : {c.texte}</span></Link></>}</li>)}</ul>
      </div>
    )
  })
}

function Preparation({ annee, premiere, peutEcrire, devise, onClos }: { annee: number; premiere: boolean; peutEcrire: boolean; devise: string; onClos: () => void }) {
  const { donnees, erreur, recharger } = useChargement<Bilan>(`controles:${annee}`, (signal) => lireJson<{ data: Bilan }>(`${API}?controles=${annee}`, signal).then((r) => r.data))
  const [ouvrir, setOuvrir] = React.useState(false)
  if (erreur) return <EchecChargement message={erreur instanceof Error && erreur.message ? erreur.message : "Les contrôles n’ont pas pu se faire."} onReessayer={() => void recharger()} />
  if (!donnees) return <><p role="status" className="sr-only">Contrôle de l’exercice…</p><Skeleton className="h-32 w-full" /></>
  const bloque = donnees.controles.some((c) => c.gravite === "bloquant")
  return (
    <div className="space-y-4">
      <dl className="flex flex-wrap gap-x-10 gap-y-3">
        <Chiffre nom="Résultat">{montantEn(donnees.resultat, devise)}</Chiffre>
        <Chiffre nom="Total du bilan">{montantEn(donnees.totalBilan, devise)}</Chiffre>
      </dl>
      {donnees.controles.length ? <Controles controles={donnees.controles} /> : <p className="text-sm">Rien à signaler sur cette année.</p>}
      {premiere && <p className="max-w-prose text-sm text-muted-foreground">Première clôture : elle fige aussi tout ce qui précède {annee}. Les soldes d’avant Gleba n’y figurent pas ; votre comptable les ajoute à l’ouverture.</p>}
      {peutEcrire && <Button disabled={bloque} onClick={() => setOuvrir(true)}>Clore {annee}</Button>}
      <Dialog open={ouvrir} onOpenChange={setOuvrir}>{ouvrir && <Confirmation annee={annee} controles={donnees.controles} empreinte={donnees.empreinte} onRelire={() => { setOuvrir(false); void recharger() }} onClos={() => { setOuvrir(false); onClos() }} />}</Dialog>
    </div>
  )
}

function Confirmation({ annee, controles, empreinte, onRelire, onClos }: { annee: number; controles: Controle[]; empreinte?: string; onRelire: () => void; onClos: () => void }) {
  const { toast } = useToast()
  const { erreur, setErreur, envoi, envoyer } = useEnvoi()
  const [vu, setVu] = React.useState(false)
  const [note, setNote] = React.useState("")
  const aVoir = controles.filter((c) => c.gravite === "a_verifier")
  const clore = () => {
    if (aVoir.length && !vu) return setErreur("Cochez la case : ces points restent dans les comptes tels quels.")
    void envoyer(async () => {
      try {
        await envoyerSaisie(API, "POST", { annee, vus: aVoir.map((c) => c.cle), note: note.trim() || null, ...(empreinte ? { empreinte } : {}) })
      } catch (e) {
        if ((e as { code?: string } | null)?.code !== "CLOTURE_CHANGEE") throw e
        // Une écriture saisie entre-temps a changé le résultat ou un point à vérifier : la fenêtre se
        // referme sur l'ancienne préparation, la nouvelle se lit avant de confirmer de nouveau.
        toast({ variant: "destructive", title: "Clôture non faite", description: e instanceof Error ? e.message : undefined })
        return onRelire()
      }
      toast({ title: `Exercice ${annee} clos` })
      onClos()
    })
  }
  return (
    <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Clore l’exercice {annee} ?</DialogTitle>
        <DialogDescription>Bilan, résultat, TVA et fichier des écritures sont gardés tels qu’ils sont aujourd’hui. Seul le propriétaire du compte pourra rouvrir l’année, avec un motif.</DialogDescription>
      </DialogHeader>
      <form onChange={() => setErreur(null)} noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); clore() }}>
        {aVoir.length > 0 && (
          <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={vu} onChange={(e) => { setVu(e.target.checked); setErreur(null) }} />
            <span>{aVoir.length > 1 ? `J’ai lu les ${aVoir.length} points à vérifier et je clos l’année ainsi.` : "J’ai lu le point à vérifier et je clos l’année ainsi."}</span>
          </label>
        )}
        <Champ id="cloture-note" label="Note (facultatif)"><Input id="cloture-note" autoComplete="off" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Champ>
        <Refus message={erreur} />
        <DialogFooter>
          <Button type="button" variant="outline" disabled={envoi} onClick={onRelire}>Relire les contrôles</Button>
          <Button type="submit" disabled={envoi}>{envoi ? "Clôture en cours…" : `Clore ${annee}`}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}

function Exercice({ annee, editions, rouvrable, devise, onRouvert }: { annee: number; editions: ResumeCloture[]; rouvrable: boolean; devise: string; onRouvert: () => void }) {
  const [ouvrir, setOuvrir] = React.useState(false)
  const [courante, ...anciennes] = editions, close = courante.statut === "close"
  const numero = editions.length > 1
  return (
    <li className="space-y-2 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="font-medium">{annee}{!close && <span className="font-normal text-amber-800">, rouvert</span>}</p>
        {courante.resultat !== null && <p className="tabular-nums">Résultat {montantEn(courante.resultat, devise)}</p>}
      </div>
      <p className="break-words text-sm text-muted-foreground">{close ? signature(courante) : reouverture(courante)}{close && numero && `, édition ${courante.edition}`}{close && courante.note && `. ${courante.note}`}</p>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <Link href={`/comptabilite/clotures/${courante.id}`} className="py-2 text-primary underline underline-offset-2 sm:py-0.5">Voir les comptes gardés<span className="sr-only"> de {annee}</span></Link>
        {courante.fec && <a href={`${API}/${courante.id}?format=fec`} download className="py-2 text-primary underline underline-offset-2 sm:py-0.5">Fichier des écritures<span className="sr-only"> de {annee}</span></a>}
        {close && rouvrable && <button type="button" className="py-2 text-primary underline underline-offset-2 sm:py-0.5" onClick={() => setOuvrir(true)}>Rouvrir<span className="sr-only"> {annee}</span></button>}
      </div>
      {anciennes.length > 0 && (
        <ul className="space-y-1 text-sm text-muted-foreground">{anciennes.map((e) => (
          <li key={e.id} className="break-words"><Link href={`/comptabilite/clotures/${e.id}`} className="text-primary underline underline-offset-2">Édition {e.edition}</Link> : {signature(e).toLowerCase().replace(/ par .*/, "")}{e.auteur && ` par ${e.auteur}`}. {reouverture(e)}</li>
        ))}</ul>
      )}
      <Dialog open={ouvrir} onOpenChange={setOuvrir}>{ouvrir && <Reouverture cloture={courante} onRouvert={() => { setOuvrir(false); onRouvert() }} onAnnuler={() => setOuvrir(false)} />}</Dialog>
    </li>
  )
}

function Reouverture({ cloture, onRouvert, onAnnuler }: { cloture: ResumeCloture; onRouvert: () => void; onAnnuler: () => void }) {
  const { toast } = useToast()
  const { erreur, setErreur, envoi, envoyer } = useEnvoi()
  const [motif, setMotif] = React.useState("")
  const rouvrir = () => {
    if (motif.trim().length < 3) return setErreur("Dites pourquoi vous rouvrez cet exercice.")
    void envoyer(async () => {
      await envoyerSaisie(`${API}/${cloture.id}/reouverture`, "POST", { motif })
      toast({ title: `Exercice ${cloture.annee} rouvert` })
      onRouvert()
    })
  }
  return (
    <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Rouvrir l’exercice {cloture.annee} ?</DialogTitle>
        <DialogDescription>L’édition {cloture.edition} reste consultable. Après vos corrections, une nouvelle clôture en crée une autre. D’ici là, {cloture.annee + 1} n’a plus de soldes d’ouverture. Si les comptes ont déjà été remis, prévenez votre comptable.</DialogDescription>
      </DialogHeader>
      <form onChange={() => setErreur(null)} noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); rouvrir() }}>
        <Champ id="reouverture-motif" label="Motif"><Textarea id="reouverture-motif" rows={3} maxLength={500} value={motif} placeholder="Facture de semences oubliée…" onChange={(e) => { setMotif(e.target.value); setErreur(null) }} /></Champ>
        <Refus message={erreur} />
        <DialogFooter>
          <Button type="button" variant="outline" disabled={envoi} onClick={onAnnuler}>Annuler</Button>
          <Button type="submit" disabled={envoi}>{envoi ? "Réouverture…" : "Rouvrir l’exercice"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
