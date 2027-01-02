"use client"

/** Trésorerie prévisionnelle : le solde du jour, les semaines et les mois à venir, le premier découvert. */

import * as React from "react"
import Link from "next/link"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { AfficherPlus } from "@/components/ui/afficher-plus"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { SelectNatif } from "@/components/ui/select-natif"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { useAffichageProgressif } from "@/hooks/use-affichage-progressif"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { useToast } from "@/hooks/use-toast"
import { CODE_FICHE_MODIFIEE } from "@/hooks/use-version-fiche"
import { CODE_FICHE_CHANGEE } from "@/lib/api/etat-vu"
import { CODE_ENVOI_ANNULE, DEJA_ENREGISTRE } from "@/lib/creation-cliente"
import { MODULE_COMPTA_LABELS, MODULES_COMPTA, type ModuleCompta } from "@/lib/comptabilite/modules"
import { appliquerHypothese, mois, NATURES_PREVISION, projeter, RYTHMES, semaines, STATUTS_FLUX, vueOccurrence, type Flux, type NaturePrevision, type Poche, type PrevisionLue, type Rythme, type Tresorerie as Lecture } from "@/lib/comptabilite/tresorerie"
import type { CandidatPrevision } from "@/lib/comptabilite/tresorerie.server"
import { confirmDialog } from "@/lib/global-dialog"
import { jourAffiche } from "@/lib/jour-civil"
import { lireNombreSaisi } from "@/lib/saisie/nombre"
import { Champ, DialogueSaisie, enTexte, envoyerSaisie, montantEn, Refus, useEnvoi } from "./patrimoine-commun"

type Ouverte = { type: "solde"; poche: Poche | null } | { type: "prevision"; prevision: PrevisionLue | null } | { type: "traiter"; flux: Flux }
const MOIS = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" })
const JOUR_COURT = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" })
const court = (jour: string) => JOUR_COURT.format(new Date(`${jour}T00:00:00Z`)).replace(/^1 /, "1er ")

export function Tresorerie() {
  const { donnees, erreur, recharger } = useChargement<Lecture>("tresorerie", (signal) => lireJson<{ data: Lecture }>("/api/comptabilite/tresorerie", signal).then((r) => r.data))
  const [ouverte, setOuverte] = React.useState<Ouverte | null>(null)
  const peutEcrire = usePeutEcrire()
  const fermer = () => setOuverte(null), changee = () => { fermer(); void recharger() }
  const argent = React.useCallback((centimes: number) => montantEn(centimes / 100, donnees?.devise ?? "EUR"), [donnees?.devise])
  return (
    <main className="container mx-auto max-w-4xl space-y-5 px-4 py-6">
      <div>
        <Link href="/comptabilite" className="text-sm text-primary underline">Comptabilité</Link>
        <h1 className="text-2xl font-bold">Trésorerie</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">Ce que vous aurez en banque et en caisse, jour après jour. Les pièces impayées et les emprunts y sont déjà ; ajoutez ce que Gleba ne peut pas deviner.</p>
      </div>
      {!!erreur && <EchecChargement message="La trésorerie n’a pas pu être lue." onReessayer={() => void recharger()} />}
      {!donnees && !erreur && <Skeleton className="h-96 w-full" />}
      {donnees && (
        <>
          <Projections t={donnees} argent={argent} ouvrir={peutEcrire ? setOuverte : null} />
          {donnees.aTraiter.length > 0 && <ATraiter flux={donnees.aTraiter} argent={argent} peutEcrire={peutEcrire} ouvrir={setOuverte} />}
          <Poches t={donnees} argent={argent} peutEcrire={peutEcrire} ouvrir={setOuverte} onChange={() => void recharger()} />
          <Previsions t={donnees} argent={argent} peutEcrire={peutEcrire} ouvrir={setOuverte} onChange={() => void recharger()} />
          {donnees.manques.length > 0 && (
            <Card>
              <CardHeader className="pb-1"><CardTitle className="text-lg">Ce que ce calcul ne sait pas</CardTitle></CardHeader>
              <CardContent><ul className="divide-y text-sm">{donnees.manques.map((m) => <li key={m.cle} className="flex items-baseline justify-between gap-3 py-2"><span className="min-w-0">{m.texte}{m.lien && <> <Link href={m.lien} className="text-primary underline">Voir</Link></>}</span>{m.montant !== null && <span className="shrink-0 tabular-nums">{argent(m.montant)}</span>}</li>)}</ul></CardContent>
            </Card>
          )}
        </>
      )}
      <DialogueSaisie ouvert={ouverte !== null} onFermer={fermer}>
        {ouverte?.type === "solde" && donnees && <Solde poche={ouverte.poche} poches={donnees.depart.poches} auj={donnees.jour} onFait={changee} onPerime={() => void recharger()} />}
        {ouverte?.type === "prevision" && <Prevision prevision={ouverte.prevision} onFait={changee} />}
        {ouverte?.type === "traiter" && <Traiter flux={ouverte.flux} auj={donnees!.jour} argent={argent} onFait={changee} />}
      </DialogueSaisie>
    </main>
  )
}

function Projections({ t, argent, ouvrir }: { t: Lecture; argent: (c: number) => string; ouvrir: ((o: Ouverte) => void) | null }) {
  const id = React.useId()
  const [vue, setVue] = React.useState<"semaines" | "mois">("semaines")
  const [decalage, setDecalage] = React.useState(0), [ventes, setVentes] = React.useState(100)
  const essai = decalage !== 0 || ventes !== 100, depart = t.depart.total
  const flux = React.useMemo(() => (essai ? appliquerHypothese(t.flux, { decalageJours: decalage * 7, ventesRecolte: ventes }, t.jour) : t.flux), [t, essai, decalage, ventes])
  const periodes = vue === "semaines" ? semaines(t.jour) : mois(t.jour)
  // L'alerte regarde toujours l'année entière : treize semaines calmes ne disent rien de septembre.
  const annee = projeter(depart ?? 0, flux, mois(t.jour)), reference = essai ? projeter(depart ?? 0, t.flux, mois(t.jour)) : null
  const lignes = projeter(depart ?? 0, flux, periodes).periodes
  const recoltes = t.flux.some((f) => f.nature === "recolte")
  return (
    <>
      <section aria-label="Solde et premier découvert" role="status" className="space-y-1">
        {depart === null ? <p className="text-lg font-medium">Relevez d’abord un solde, en banque ou en caisse : tout part de lui.</p> : <>
          <p className="text-3xl font-bold tabular-nums">{argent(depart)}</p>
          <p className="text-sm text-muted-foreground">au {jourAffiche(t.jour)}{t.depart.horsReleve !== 0 && `, dont ${argent(t.depart.horsReleve)} pas encore au relevé`}</p>
          {annee.premierDecouvert ? (
            <p className="font-medium text-red-700">{annee.premierDecouvert.jour === t.jour ? "Il manque" : "Il manquera"} {argent(annee.premierDecouvert.manque)} {annee.premierDecouvert.jour === t.jour ? "aujourd’hui" : `le ${jourAffiche(annee.premierDecouvert.jour)}`}.{annee.besoinMaximal && annee.besoinMaximal.montant > annee.premierDecouvert.manque && ` Au plus fort, ${argent(annee.besoinMaximal.montant)} à trouver, le ${jourAffiche(annee.besoinMaximal.jour)}.`}</p>
          ) : <p className="font-medium text-emerald-800">Aucun découvert prévu jusqu’au {jourAffiche(annee.periodes.at(-1)!.au)}{t.manques.some((m) => m.cle.startsWith("solde:")) && ", sans compter les comptes sans solde relevé"}.</p>}
          {reference && <p className="text-sm text-muted-foreground">Sans cet essai : {reference.premierDecouvert ? `il manquerait ${argent(reference.premierDecouvert.manque)} le ${jourAffiche(reference.premierDecouvert.jour)}` : "aucun découvert"}. Rien n’est enregistré.</p>}
        </>}
      </section>
      {recoltes && depart !== null && (
        <fieldset className="grid grid-cols-2 gap-3 sm:max-w-md">
          <legend className="mb-1 text-sm font-medium">Et si les récoltes changeaient ?</legend>
          <div><label htmlFor={`${id}-decalage`} className="text-sm">Vendues</label><SelectNatif id={`${id}-decalage`} value={String(decalage)} onChange={(e) => setDecalage(Number(e.target.value))}><option value="-2">2 sem. plus tôt</option><option value="0">Comme prévu</option>{[2, 4, 6, 8, 12].map((n) => <option key={n} value={n}>{n} sem. plus tard</option>)}</SelectNatif></div>
          <div><label htmlFor={`${id}-ventes`} className="text-sm">Pour</label><SelectNatif id={`${id}-ventes`} value={String(ventes)} onChange={(e) => setVentes(Number(e.target.value))}>{[120, 100, 80, 60, 40, 20, 0].map((n) => <option key={n} value={n}>{n === 100 ? "Le montant prévu" : `${n} % du montant prévu`}</option>)}</SelectNatif></div>
        </fieldset>
      )}
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-1">
          <CardTitle className="text-lg">À venir</CardTitle>
          <div className="flex gap-2" role="group" aria-label="Durée affichée">{([["semaines", "13 semaines"], ["mois", "12 mois"]] as const).map(([cle, nom]) => <Button key={cle} type="button" size="sm" className="min-h-11 sm:min-h-9" variant={vue === cle ? "default" : "outline"} aria-pressed={vue === cle} onClick={() => setVue(cle)}>{nom}</Button>)}</div>
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {lignes.map((p) => {
              const siens = flux.filter((f) => f.jour >= p.du && f.jour <= p.au), nom = vue === "semaines" ? `${court(p.du)} au ${court(p.au)}` : MOIS.format(new Date(`${p.du}T00:00:00Z`))
              const part = (sens: 1 | -1) => (["engage", "prevu"] as const).flatMap((s) => { const n = siens.filter((f) => f.statut === s && Math.sign(f.montant) === sens).reduce((x, f) => x + f.montant, 0); return n ? [`${argent(Math.abs(n))} ${s === "engage" ? "engagés" : "prévus"}`] : [] }).join(", ")
              const contenu = (
                <span className="grid w-full grid-cols-[1fr_auto] gap-x-3 sm:grid-cols-[1.3fr_1fr_1fr_1fr]">
                  <span className="font-medium first-letter:uppercase">{nom}</span>
                  <span className="hidden text-right tabular-nums sm:block">{p.entrees > 0 && `+${argent(p.entrees)}`}</span>
                  <span className="hidden text-right tabular-nums sm:block">{p.sorties > 0 && `−${argent(p.sorties)}`}</span>
                  {depart !== null && <span className={`text-right font-medium tabular-nums ${p.solde < 0 ? "text-red-700" : ""}`}><span className="sr-only">Solde </span>{argent(p.solde)}</span>}
                  <span className="col-span-full text-sm text-muted-foreground sm:hidden">{[p.entrees > 0 && `+${argent(p.entrees)}`, p.sorties > 0 && `−${argent(p.sorties)}`].filter(Boolean).join(" · ") || "Rien de prévu"}</span>
                  {depart !== null && p.plusBas < 0 && p.plusBas < p.solde && <span className="col-span-full text-right text-sm text-red-700">jusqu’à {argent(p.plusBas)} dans la période</span>}
                </span>
              )
              return (
                <li key={p.du}>
                  {siens.length === 0 ? <div className="py-3 pl-5">{contenu}</div> : (
                    <details>
                      <summary className="flex cursor-pointer items-start py-3 marker:text-muted-foreground"><span aria-hidden="true" className="w-5 shrink-0 text-muted-foreground">›</span>{contenu}</summary>
                      <div className="pb-3 pl-5 text-sm">
                        <p className="text-muted-foreground">{[part(1) && `Entrées : ${part(1)}`, part(-1) && `Sorties : ${part(-1)}`].filter(Boolean).join(". ")}.</p>
                        <ul className="mt-1 space-y-1">{siens.map((f) => <LigneFlux key={f.cle} f={f} argent={argent} ouvrir={essai ? null : ouvrir} />)}</ul>
                      </div>
                    </details>
                  )}
                </li>
              )
            })}
          </ul>
        </CardContent>
      </Card>
    </>
  )
}

const LigneFlux = ({ f, argent, ouvrir }: { f: Flux; argent: (c: number) => string; ouvrir: ((o: Ouverte) => void) | null }) => (
  <li className="flex justify-between gap-3">
    <span className="min-w-0 break-words"><span className="text-muted-foreground">{jourAffiche(f.jour)}</span> {f.lien ? <Link href={f.lien} className="text-primary underline underline-offset-2">{f.libelle}</Link> : f.libelle} <span className="text-muted-foreground">{STATUTS_FLUX[f.statut].toLowerCase()}{f.enRetardDepuis && `, attendu le ${jourAffiche(f.enRetardDepuis)}`}</span>{ouvrir && (f.prevision || f.piece) && <> <button type="button" className="px-1 py-2 text-primary underline underline-offset-2 sm:py-0" aria-label={`${f.prevision ? "Traiter" : "Changer le jour de"} ${f.libelle}, ${jourAffiche(f.jour)}`} onClick={() => ouvrir({ type: "traiter", flux: f })}>{f.prevision ? "Traiter" : "Changer le jour"}</button></>}</span>
    <span className="shrink-0 tabular-nums">{f.montant > 0 ? "+" : "−"}{argent(Math.abs(f.montant))}</span>
  </li>
)

function ATraiter({ flux, argent, peutEcrire, ouvrir }: { flux: Flux[]; argent: (c: number) => string; peutEcrire: boolean; ouvrir: (o: Ouverte) => void }) {
  const affichage = useAffichageProgressif(flux, "a-traiter")
  return (
    <Card>
      <CardHeader className="pb-1"><CardTitle className="text-lg">En retard</CardTitle><CardDescription>Une entrée en retard ne compte plus tant qu’elle n’a pas de nouveau jour. Une sortie prévue compte aujourd’hui, jusqu’à ce que vous la reliiez à sa pièce.</CardDescription></CardHeader>
      <CardContent>
        <ul className="divide-y">{affichage.visibles.map((f) => (
          <li key={f.cle} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0"><p className="break-words">{f.libelle}</p><p className="text-sm text-muted-foreground">Attendu le {jourAffiche(f.enRetardDepuis)} · <span className="tabular-nums">{f.montant > 0 ? "+" : "−"}{argent(Math.abs(f.montant))}</span></p></div>
            {peutEcrire && (f.prevision || f.piece ? <Button variant="outline" size="sm" className="min-h-11 shrink-0 sm:min-h-9" aria-label={`${f.prevision ? "Traiter" : "Donner un nouveau jour à"} ${f.libelle}`} onClick={() => ouvrir({ type: "traiter", flux: f })}>{f.prevision ? "Traiter" : "Nouveau jour"}</Button> : f.lien && <Button asChild variant="outline" size="sm" className="min-h-11 shrink-0 sm:min-h-9"><Link href={f.lien}>Ouvrir</Link></Button>)}
          </li>
        ))}</ul>
        <AfficherPlus {...affichage} nom="lignes" />
      </CardContent>
    </Card>
  )
}

function Poches({ t, argent, peutEcrire, ouvrir, onChange }: { t: Lecture; argent: (c: number) => string; peutEcrire: boolean; ouvrir: (o: Ouverte) => void; onChange: () => void }) {
  const { erreur, envoi, envoyer } = useEnvoi(), { toast } = useToast(), affichage = useAffichageProgressif(t.realises, "realises")
  const retirer = async (p: Poche) => {
    if (await confirmDialog(`Retirer le solde du ${jourAffiche(p.solde!.jour)} pour « ${p.nom} » ? Le calcul repartira du précédent, s’il y en a un.`, { title: "Retirer ce solde", confirmLabel: "Retirer" })) await envoyer(async () => {
      await envoyerSaisie(`/api/comptabilite/tresorerie/soldes/${p.solde!.id}`, "DELETE")
      toast({ title: "Solde retiré", description: p.nom })
      onChange()
    })
  }
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-1"><CardTitle className="text-lg">Banque et caisse</CardTitle>{peutEcrire && <Button size="sm" className="min-h-11 sm:min-h-9" onClick={() => ouvrir({ type: "solde", poche: null })}>Relever un solde</Button>}</CardHeader>
      <CardContent className="space-y-3">
        <Refus message={erreur} />
        <ul className="divide-y">{t.depart.poches.filter((p) => p.solde || p.type !== "caisse").map((p) => (
          <li key={p.id ?? "caisse"} className="flex items-start justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="break-words font-medium">{p.nom}</p>
              <p className="text-sm text-muted-foreground">{p.solde ? `${argent(p.solde.montant)} le ${jourAffiche(p.solde.jour)}${p.mouvements !== 0 ? `, puis ${p.mouvements > 0 ? "+" : "−"}${argent(Math.abs(p.mouvements))}` : ""}` : "Aucun solde relevé"}{p.releveAu && `. Relevé jusqu’au ${jourAffiche(p.releveAu)}`}</p>
              {peutEcrire && p.type !== "stripe" && <p className="flex gap-4 text-sm"><button type="button" className="py-2 text-primary underline underline-offset-2 sm:py-0.5" aria-label={`Relever le solde, ${p.nom}`} onClick={() => ouvrir({ type: "solde", poche: p })}>Relever</button>{p.solde?.id && <button type="button" disabled={envoi} className="py-2 text-primary underline underline-offset-2 sm:py-0.5" aria-label={`Retirer le solde, ${p.nom}`} onClick={() => void retirer(p)}>Retirer ce solde</button>}</p>}
            </div>
            <p className="shrink-0 font-medium tabular-nums">{p.actuel === null ? "" : argent(p.actuel)}</p>
          </li>
        ))}</ul>
        {t.realises.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer py-2 text-primary sm:py-1">Déjà payé ou reçu depuis ces soldes</summary>
            <ul className="mt-1 space-y-1">{affichage.visibles.map((r) => <li key={r.id} className="flex justify-between gap-3"><span className="min-w-0 break-words"><span className="text-muted-foreground">{jourAffiche(r.jour)}</span> {r.libelle} <span className="text-muted-foreground">{r.poche}</span></span><span className="shrink-0 tabular-nums">{r.montant > 0 ? "+" : "−"}{argent(Math.abs(r.montant))}</span></li>)}</ul>
            <AfficherPlus {...affichage} nom="mouvements" />
          </details>
        )}
      </CardContent>
    </Card>
  )
}

function Previsions({ t, argent, peutEcrire, ouvrir, onChange }: { t: Lecture; argent: (c: number) => string; peutEcrire: boolean; ouvrir: (o: Ouverte) => void; onChange: () => void }) {
  const { erreur, envoi, envoyer } = useEnvoi(), { toast } = useToast()
  const supprimer = async (p: PrevisionLue) => {
    if (await confirmDialog(`Supprimer « ${p.libelle} » et toutes ses échéances prévues ? Les pièces déjà reliées restent.`, { title: "Supprimer la prévision", confirmLabel: "Supprimer", variant: "destructive" })) await envoyer(async () => {
      try {
        // La demande porte la version de la prévision que la question nommait.
        await envoyerSaisie(`/api/comptabilite/tresorerie/previsions/${p.id}?versionLue=${p.version}`, "DELETE")
      } catch (e) {
        // Corrigée sur un autre poste pendant la question : rien n'est supprimé, la trésorerie relue montre la prévision du moment.
        if ((e as { code?: string }).code === CODE_FICHE_MODIFIEE) {
          onChange()
          throw new Error(`« ${p.libelle} » a été modifiée depuis l’affichage : elle n’a pas été supprimée. Relisez-la ci-dessous, puis recommencez si c’est toujours voulu.`)
        }
        throw e
      }
      toast({ title: "Prévision supprimée", description: p.libelle })
      onChange()
    })
  }
  const retablir = (p: PrevisionLue, o: PrevisionLue["occurrences"][number]) => envoyer(async () => {
    try {
      // Le rétablissement vaut pour le traitement affiché : reliée à une autre pièce entre-temps, l'échéance garde son lien.
      await envoyerSaisie("/api/comptabilite/tresorerie/occurrences", "PUT", { geste: "retablir", previsionId: p.id, occurrence: o.jour, vu: vueOccurrence(o) })
    } catch (e) {
      if ((e as { code?: string }).code === CODE_FICHE_CHANGEE) onChange()
      throw e
    }
    onChange()
  })
  const dit = { reliee: "reliée à sa pièce", abandonnee: "abandonnée", deplacee: "déplacée" }
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-1"><CardTitle className="text-lg">Vos prévisions</CardTitle>{peutEcrire && <Button size="sm" className="min-h-11 sm:min-h-9" onClick={() => ouvrir({ type: "prevision", prevision: null })}>Ajouter une prévision</Button>}</CardHeader>
      <CardContent className="space-y-3">
        <Refus message={erreur} />
        {t.previsions.length === 0 && <p className="text-sm text-muted-foreground">Récoltes à vendre, plants, aliments, cotisations, TVA, prélèvement personnel : ajoutez ce qui n’a pas encore de pièce.</p>}
        <ul className="divide-y">{t.previsions.map((p) => (
          <li key={p.id} className="space-y-1 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0"><p className="break-words font-medium">{p.libelle}</p><p className="break-words text-sm text-muted-foreground">{[NATURES_PREVISION[p.nature].libelle, p.rythme === "unique" ? `le ${jourAffiche(p.jour)}` : `${RYTHMES[p.rythme].toLowerCase()} dès le ${jourAffiche(p.jour)}${p.jusquAu ? ` jusqu’au ${jourAffiche(p.jusquAu)}` : ""}`, p.engagee && "engagée", MODULE_COMPTA_LABELS[p.atelier]].filter(Boolean).join(" · ")}</p>{p.notes && <p className="whitespace-pre-wrap break-words text-sm">{p.notes}</p>}</div>
              <p className="shrink-0 font-medium tabular-nums">{p.sens === "entree" ? "+" : "−"}{argent(p.montant)}</p>
            </div>
            {p.occurrences.length > 0 && <ul className="text-sm text-muted-foreground">{p.occurrences.map((o) => <li key={o.jour}>Échéance du {jourAffiche(o.jour)} {dit[o.etat]}{o.nouveauJour && ` au ${jourAffiche(o.nouveauJour)}`}{o.montant !== null && o.montant !== p.montant && `, ${argent(o.montant)}`} {peutEcrire && <button type="button" disabled={envoi} className="px-1 py-2 text-primary underline underline-offset-2 sm:py-0" aria-label={`Rétablir l’échéance du ${jourAffiche(o.jour)}, ${p.libelle}`} onClick={() => void retablir(p, o)}>Rétablir</button>}</li>)}</ul>}
            {peutEcrire && <p className="flex gap-4 text-sm"><button type="button" className="py-2 text-primary underline underline-offset-2 sm:py-0.5" aria-label={`Modifier ${p.libelle}`} onClick={() => ouvrir({ type: "prevision", prevision: p })}>Modifier</button><button type="button" disabled={envoi} className="py-2 text-primary underline underline-offset-2 sm:py-0.5" aria-label={`Supprimer ${p.libelle}`} onClick={() => void supprimer(p)}>Supprimer</button></p>}
          </li>
        ))}</ul>
      </CardContent>
    </Card>
  )
}

/** `auj` : le jour du serveur, qui décide ; celui de l'appareil peut le devancer outre-mer. */
function Solde({ poche, poches, auj, onFait, onPerime }: { poche: Poche | null; poches: Poche[]; auj: string; onFait: () => void; onPerime: () => void }) {
  const id = React.useId(), { toast } = useToast(), { erreur, setErreur, envoi, envoyer } = useEnvoi()
  const banques = poches.filter((p) => p.type === "banque")
  const [cible, setCible] = React.useState(poche ? poche.id ?? "caisse" : banques[0]?.id ?? "nouveau"), [nom, setNom] = React.useState("Compte courant"), [jour, setJour] = React.useState(auj), [montant, setMontant] = React.useState("")
  // Ce que l'écran montrait à l'ouverture, puis ce qu'un refus vient de dire : seul un relevé déjà lu se remplace.
  const [affiches] = React.useState(() => new Map<string, string | null>(poches.flatMap((p) => (p.solde ? [[`${p.id ?? "caisse"}|${p.solde.jour}`, p.solde.id] as const] : []))))
  const lus = React.useRef(new Map<string, string | null>())
  // Le compte « nouveau » qu'un envoi sans réponse avait créé : la fenêtre le vise, au lieu d'en créer un second.
  const [cree, setCree] = React.useState<{ id: string; nom: string } | null>(null)
  const enregistrer = () => {
    const n = lireNombreSaisi(montant)
    if (n === null || !Number.isFinite(n)) return setErreur("Indiquez le montant du solde.")
    if (!jour) return setErreur("Indiquez le jour du solde.")
    if (cible === "nouveau" && !nom.trim()) return setErreur("Donnez un nom à ce compte.")
    void envoyer(async () => {
      const soir = `${cible}|${jour}`, vu = lus.current.has(soir) ? lus.current.get(soir) : affiches.get(soir) ?? null
      try {
        await envoyerSaisie("/api/comptabilite/tresorerie/soldes", "POST", { poche: cible === "caisse" ? { type: "caisse" } : cible === "nouveau" ? { type: "nouveau", nom: nom.trim() } : { type: "banque", id: cible }, jour, montant: n, vu })
      } catch (e) {
        const { code, actuel } = e as { code?: string; actuel?: { id: string | null; compte?: { id: string; nom: string } } }
        if (code === CODE_FICHE_CHANGEE || code === CODE_ENVOI_ANNULE) {
          const compte = cible === "nouveau" ? actuel?.compte : undefined
          lus.current.set(compte ? `${compte.id}|${jour}` : soir, actuel?.id ?? null)
          if (compte) { setCree(compte); setCible(compte.id) }
        }
        if (code === CODE_FICHE_CHANGEE || code === CODE_ENVOI_ANNULE || code === DEJA_ENREGISTRE) onPerime()
        throw e
      }
      toast({ title: "Solde relevé" })
      onFait()
    })
  }
  return (
    <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
      <DialogHeader><DialogTitle>Relever un solde</DialogTitle><DialogDescription>Le montant écrit par la banque, ou compté en caisse, en fin de journée. Gleba ajoute ce qui a bougé depuis.</DialogDescription></DialogHeader>
      <form onChange={() => setErreur(null)} noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); enregistrer() }}>
        <Champ id={`${id}-ou`} label="Où"><SelectNatif id={`${id}-ou`} value={cible} onChange={(e) => setCible(e.target.value)}>{banques.map((p) => <option key={p.id} value={p.id!}>{p.nom}</option>)}{cree && !banques.some((p) => p.id === cree.id) && <option value={cree.id}>{cree.nom}</option>}<option value="nouveau">Un autre compte bancaire</option><option value="caisse">La caisse, en espèces</option></SelectNatif></Champ>
        {cible === "nouveau" && <Champ id={`${id}-nom`} label="Nom du compte"><Input id={`${id}-nom`} required maxLength={100} value={nom} onChange={(e) => setNom(e.target.value)} /></Champ>}
        <div className="grid grid-cols-2 gap-3">
          <Champ id={`${id}-montant`} label="Solde" aide="Avec un moins si le compte est à découvert."><ChampDecimal id={`${id}-montant`} negatif required aria-describedby={`${id}-montant-aide`} value={montant} onValeur={setMontant} /></Champ>
          <Champ id={`${id}-jour`} label="Au soir du"><Input id={`${id}-jour`} type="date" required max={auj} value={jour} onChange={(e) => setJour(e.target.value)} /></Champ>
        </div>
        <Refus message={erreur} />
        <DialogFooter><Button type="submit" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer"}</Button></DialogFooter>
      </form>
    </DialogContent>
  )
}

function Prevision({ prevision, onFait }: { prevision: PrevisionLue | null; onFait: () => void }) {
  const id = React.useId(), { toast } = useToast(), { erreur, setErreur, envoi, envoyer } = useEnvoi()
  const [f, setF] = React.useState(() => ({
    nature: (prevision?.nature ?? "recolte") as NaturePrevision, libelle: prevision?.libelle ?? "", montant: prevision ? enTexte(prevision.montant / 100) : "", jour: prevision?.jour ?? "", rythme: (prevision?.rythme ?? "unique") as Rythme,
    jusquAu: prevision?.jusquAu ?? "", engagee: prevision?.engagee ?? false, atelier: (prevision?.atelier ?? "autre") as ModuleCompta, notes: prevision?.notes ?? "",
  }))
  const changer = (x: Partial<typeof f>) => setF((v) => ({ ...v, ...x }))
  const enregistrer = () => {
    const montant = lireNombreSaisi(f.montant), libelle = f.libelle.trim() || NATURES_PREVISION[f.nature].libelle
    if (!(montant! > 0)) return setErreur("Indiquez le montant.")
    if (!f.jour) return setErreur("Indiquez le jour prévu.")
    void envoyer(async () => {
      await envoyerSaisie(prevision ? `/api/comptabilite/tresorerie/previsions/${prevision.id}` : "/api/comptabilite/tresorerie/previsions", prevision ? "PUT" : "POST", { libelle, nature: f.nature, montant, jour: f.jour, rythme: f.rythme, jusquAu: f.rythme === "unique" ? null : f.jusquAu || null, engagee: f.engagee, atelier: f.atelier, notes: f.notes.trim() || null, ...(prevision && { versionLue: prevision.version }) })
      toast({ title: prevision ? "Prévision modifiée" : "Prévision ajoutée", description: libelle })
      onFait()
    })
  }
  const options = (sens: "entree" | "sortie") => Object.entries(NATURES_PREVISION).filter(([, n]) => n.sens === sens).map(([cle, n]) => <option key={cle} value={cle}>{n.libelle}</option>)
  return (
    <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
      <DialogHeader><DialogTitle>{prevision ? "Modifier la prévision" : "Ajouter une prévision"}</DialogTitle><DialogDescription>Toutes taxes comprises. Quand la vraie pièce arrive, reliez-la : elle prend la place de la prévision.</DialogDescription></DialogHeader>
      <form onChange={() => setErreur(null)} noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); enregistrer() }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Champ id={`${id}-nature`} label="Nature"><SelectNatif id={`${id}-nature`} value={f.nature} onChange={(e) => changer({ nature: e.target.value as NaturePrevision })}><optgroup label="Entrées d’argent">{options("entree")}</optgroup><optgroup label="Sorties d’argent">{options("sortie")}</optgroup></SelectNatif></Champ>
          <Champ id={`${id}-nom`} label="Nom"><Input id={`${id}-nom`} maxLength={200} placeholder={NATURES_PREVISION[f.nature].libelle} value={f.libelle} onChange={(e) => changer({ libelle: e.target.value })} /></Champ>
          <Champ id={`${id}-montant`} label={f.rythme === "unique" ? "Montant" : "Montant à chaque fois"}><ChampDecimal id={`${id}-montant`} required value={f.montant} onValeur={(v) => changer({ montant: v })} /></Champ>
          <Champ id={`${id}-atelier`} label="Atelier"><SelectNatif id={`${id}-atelier`} value={f.atelier} onChange={(e) => changer({ atelier: e.target.value as ModuleCompta })}>{MODULES_COMPTA.map((m) => <option key={m} value={m}>{MODULE_COMPTA_LABELS[m]}</option>)}</SelectNatif></Champ>
          <Champ id={`${id}-rythme`} label="Rythme"><SelectNatif id={`${id}-rythme`} value={f.rythme} onChange={(e) => changer({ rythme: e.target.value as Rythme })}>{Object.entries(RYTHMES).map(([cle, nom]) => <option key={cle} value={cle}>{nom}</option>)}</SelectNatif></Champ>
          <Champ id={`${id}-jour`} label={f.rythme === "unique" ? "Prévue le" : "Première fois le"}><Input id={`${id}-jour`} type="date" required value={f.jour} onChange={(e) => changer({ jour: e.target.value })} /></Champ>
          {f.rythme !== "unique" && <Champ id={`${id}-fin`} label="Jusqu’au"><Input id={`${id}-fin`} type="date" min={f.jour || undefined} value={f.jusquAu} onChange={(e) => changer({ jusquAu: e.target.value })} /></Champ>}
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-0"><input type="checkbox" className="h-4 w-4" checked={f.engagee} onChange={(e) => changer({ engagee: e.target.checked })} />Engagée : commandée, promise ou signée</label>
        <Champ id={`${id}-notes`} label="Notes"><Textarea id={`${id}-notes`} rows={2} maxLength={2000} value={f.notes} onChange={(e) => changer({ notes: e.target.value })} /></Champ>
        <Refus message={erreur} />
        <DialogFooter><Button type="submit" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer"}</Button></DialogFooter>
      </form>
    </DialogContent>
  )
}

function Traiter({ flux: f, auj, argent, onFait }: { flux: Flux; auj: string; argent: (c: number) => string; onFait: () => void }) {
  const id = React.useId(), { toast } = useToast(), { erreur, setErreur, envoi, envoyer } = useEnvoi(), p = f.prevision
  const [geste, setGeste] = React.useState<"relier" | "deplacer" | "abandonner">(p ? "relier" : "deplacer"), [jour, setJour] = React.useState(""), [montant, setMontant] = React.useState(enTexte(Math.abs(f.montant) / 100)), [choix, setChoix] = React.useState("")
  const { donnees: lus, erreur: panne, recharger } = useChargement<{ candidats: CandidatPrevision[]; autres: number }>(p && geste === "relier" ? `candidats:${p.id}:${p.occurrence}` : null, (signal) => lireJson<{ data: { candidats: CandidatPrevision[]; autres: number } }>(`/api/comptabilite/tresorerie/occurrences?previsionId=${encodeURIComponent(p!.id)}&occurrence=${p!.occurrence}`, signal).then((r) => r.data))
  const candidats = lus?.candidats
  const enregistrer = () => {
    const n = lireNombreSaisi(montant)
    if (geste === "deplacer" && (!jour || jour < auj)) return setErreur("Choisissez un jour à venir.")
    if (geste === "deplacer" && p && !(n! > 0)) return setErreur("Indiquez le montant attendu.")
    if (geste === "relier" && !choix) return setErreur("Choisissez la pièce.")
    void envoyer(async () => {
      // Le geste vaut pour le traitement que cette fenêtre montrait : reliée à sa facture sur un autre poste
      // entre-temps, l'échéance n'est pas détachée par un report resté ouvert ; une pièce garde le jour donné ailleurs.
      const [type, reference] = choix.split("|"), base = p && { previsionId: p.id, occurrence: p.occurrence, vu: p.vu }
      try {
        if (!base) await envoyerSaisie("/api/comptabilite/tresorerie/attendues", "PUT", { ...f.piece, jour })
        else await envoyerSaisie("/api/comptabilite/tresorerie/occurrences", "PUT", geste === "deplacer" ? { ...base, geste, jour, montant: n } : geste === "relier" ? { ...base, geste, type, reference } : { ...base, geste })
      } catch (e) {
        if ((e as { code?: string }).code !== CODE_FICHE_CHANGEE) throw e
        // Rien n'est enregistré : la fenêtre se ferme sur la trésorerie relue, qui montre l'échéance du moment.
        toast({ variant: "destructive", title: "Échéance traitée ailleurs", description: `${(e as Error).message} La trésorerie vient d’être relue : vérifiez cette échéance avant de recommencer.`, duration: 30_000 })
        onFait()
        return
      }
      toast({ title: geste === "deplacer" ? "Nouveau jour enregistré" : geste === "relier" ? "Pièce reliée" : "Échéance abandonnée", description: f.libelle })
      onFait()
    })
  }
  return (
    <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
      <DialogHeader><DialogTitle>{p ? "Traiter cette échéance" : "Nouveau jour"}</DialogTitle><DialogDescription>{f.libelle}, {argent(Math.abs(f.montant))}, attendu le {jourAffiche(f.enRetardDepuis ?? f.jour)}.{!p && " La pièce et son échéance ne changent pas."}</DialogDescription></DialogHeader>
      <form onChange={() => setErreur(null)} noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); enregistrer() }}>
        {p && <Champ id={`${id}-geste`} label="Que s’est-il passé ?"><SelectNatif id={`${id}-geste`} value={geste} onChange={(e) => { setGeste(e.target.value as typeof geste); setErreur(null) }}><option value="relier">{f.montant > 0 ? "C’est arrivé, voici la vente" : "C’est arrivé, voici la dépense"}</option><option value="deplacer">Ce sera plus tard</option><option value="abandonner">Ça n’aura pas lieu</option></SelectNatif></Champ>}
        {geste === "relier" && <>
          {!!panne && <EchecChargement message="Les pièces n’ont pas pu être lues." onReessayer={() => void recharger()} />}
          {!candidats && !panne && <Skeleton className="h-10 w-full" />}
          {candidats && (candidats.length === 0 ? <p className="text-sm text-muted-foreground">Aucune pièce proche de cette date. Notez-la d’abord dans <Link href="/comptabilite/transactions" className="text-primary underline">Transactions</Link>, ou importez le relevé.</p>
            : <Champ id={`${id}-piece`} label="Pièce" aide={lus!.autres > 0 ? `Les 40 plus proches par la date et le montant. ${lus!.autres} autres ne sont pas montrées.` : undefined}><SelectNatif id={`${id}-piece`} value={choix} onChange={(e) => setChoix(e.target.value)}><option value="">Choisir…</option>{candidats.map((c) => <option key={`${c.type}|${c.reference}`} value={`${c.type}|${c.reference}`}>{jourAffiche(c.jour)} · {argent(c.montant)} · {c.libelle}</option>)}</SelectNatif></Champ>)}
        </>}
        {geste === "deplacer" && <div className="grid grid-cols-2 gap-3">
          <Champ id={`${id}-jour`} label="Attendu le"><Input id={`${id}-jour`} type="date" required min={auj} value={jour} onChange={(e) => setJour(e.target.value)} /></Champ>
          {p && <Champ id={`${id}-montant`} label="Montant"><ChampDecimal id={`${id}-montant`} required value={montant} onValeur={setMontant} /></Champ>}
        </div>}
        <Refus message={erreur} />
        <DialogFooter><Button type="submit" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer"}</Button></DialogFooter>
      </form>
    </DialogContent>
  )
}
