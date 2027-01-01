"use client"

/** Biens durables : leur prix se répartit sur les années où ils servent. Fiches, plan d'amortissement, sorties. */

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { useToast } from "@/hooks/use-toast"
import { MOTIFS_SORTIE, NATURES_IMMOBILISATION, type MotifSortie, type NatureImmobilisation } from "@/lib/comptabilite/amortissements"
import type { AchatSansFiche, FicheBien } from "@/lib/comptabilite/immobilisations.server"
import { updateDashboardSearchParams } from "@/lib/dashboard-navigation"
import { todayLocalISO } from "@/lib/format-utils"
import { confirmDialog } from "@/lib/global-dialog"
import { jourAffiche } from "@/lib/jour-civil"
import { lireNombreSaisi } from "@/lib/saisie/nombre"
import { Champ, ChampAteliers, Chiffre, decrireAteliers, DialogueSaisie, enTexte, envoyerSaisie, lireParts, montantEn, partsEnSaisie, Refus, repriseProposee, useEnvoi } from "./patrimoine-commun"

type Vente = { id: number; date: string; description: string; montant: number }
type Lecture = { jour: string; exerciceClos: number | null; biens: FicheBien[]; aCompleter: AchatSansFiche[]; ventes: Vente[]; devise: string; totaux: { brut: number; amorti: number; net: number; dotation: number; autreDevise: number } }
type Ouverte = { type: "fiche"; bien: FicheBien | null; achat: AchatSansFiche | null } | { type: "sortie"; bien: FicheBien }
const duree = (mois: number) => (mois % 12 === 0 ? `${mois / 12} an${mois > 12 ? "s" : ""}` : `${mois} mois`)

export function Investissements() {
  const params = useSearchParams(), cetteAnnee = Number(todayLocalISO().slice(0, 4))
  const annee = /^\d{4}$/.test(params.get("annee") ?? "") ? Number(params.get("annee")) : cetteAnnee
  const { donnees, erreur, recharger } = useChargement<Lecture>(`investissements:${annee}`, (signal) => lireJson<{ data: Lecture }>(`/api/comptabilite/immobilisations?annee=${annee}`, signal).then((r) => r.data))
  const [ouverte, setOuverte] = React.useState<Ouverte | null>(null)
  const peutEcrire = usePeutEcrire()
  const fermer = () => setOuverte(null), changee = () => { fermer(); void recharger() }
  const argent = (n: number) => montantEn(n, donnees?.devise ?? "EUR")
  const annees = [...new Set([annee, ...Array.from({ length: 8 }, (_, i) => cetteAnnee + 1 - i)])].sort((a, b) => b - a)
  // L'année choisie montre les biens comme ils étaient à sa fin.
  const suivis = donnees?.biens.filter((b) => (b.reprise?.au ?? b.acquisLe) <= donnees.jour) ?? [], estSorti = (b: FicheBien) => !!b.cedeLe && b.cedeLe <= donnees!.jour
  const presents = suivis.filter((b) => !estSorti(b)), sortis = suivis.filter(estSorti), plusTard = (donnees?.biens.length ?? 0) - suivis.length
  const aCompleter = donnees?.aCompleter.filter((a) => !a.entame) ?? [], entames = donnees?.aCompleter.filter((a) => a.entame) ?? []
  return (
    <main className="container mx-auto max-w-4xl space-y-5 px-4 py-6">
      <div>
        <Link href="/comptabilite" className="text-sm text-primary underline">Comptabilité</Link>
        <h1 className="text-2xl font-bold">Investissements</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">Un matériel qui sert plusieurs années pèse un peu sur chacune (c’est l’amortissement), au lieu de peser en entier l’année de l’achat. Durées et comptes sont à faire valider par votre comptable.</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-32"><Label htmlFor="investissements-annee">Année</Label><SelectNatif id="investissements-annee" value={String(annee)} onChange={(e) => { const q = new URLSearchParams(params.toString()); q.set("annee", e.target.value); updateDashboardSearchParams(q, "replace") }}>{annees.map((a) => <option key={a} value={a}>{a}</option>)}</SelectNatif></div>
        {peutEcrire && donnees && <Button variant="outline" onClick={() => setOuverte({ type: "fiche", bien: null, achat: null })}>Ajouter un bien acheté avant Gleba</Button>}
      </div>
      {!!erreur && <EchecChargement message="Les investissements n’ont pas pu être lus." onReessayer={() => void recharger()} />}
      {!donnees && !erreur && <Skeleton className="h-64 w-full" />}
      {donnees && (
        <>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Chiffre nom={`Valeur au ${jourAffiche(donnees.jour)}`} note={`${argent(donnees.totaux.brut)} à l’achat`}>{argent(donnees.totaux.net)}</Chiffre>
            <Chiffre nom={`Usure de ${annee}`} note={annee === cetteAnnee ? "Jusqu’à ce soir" : undefined}>{argent(donnees.totaux.dotation)}</Chiffre>
          </dl>
          {donnees.totaux.autreDevise > 0 && <p className="text-sm text-amber-800">Ces totaux laissent de côté les biens notés dans une autre devise.</p>}
          {aCompleter.length > 0 && (
            <Card>
              <CardHeader className="pb-1"><CardTitle className="text-lg">Achats à compléter</CardTitle><CardDescription>Ces achats de matériel restent au bilan pour leur prix entier, sans usure. Donnez-leur une durée. Un petit outil se range plutôt dans la catégorie « Petit outillage ».</CardDescription></CardHeader>
              <CardContent>
                <ul className="divide-y">{aCompleter.map((a) => (
                  <li key={a.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0"><p className="break-words font-medium">{a.description}</p><p className="break-words text-sm text-muted-foreground">{[jourAffiche(a.date), a.fournisseur, argent(a.montant)].filter(Boolean).join(" · ")}{a.montantRetenu !== a.montant && `, dont ${argent(a.montantRetenu)} hors taxe`}</p></div>
                    {peutEcrire && <Button size="sm" className="min-h-11 shrink-0 sm:min-h-9" aria-label={`Créer la fiche de ${a.description}`} onClick={() => setOuverte({ type: "fiche", bien: null, achat: a })}>Créer la fiche</Button>}
                  </li>
                ))}</ul>
              </CardContent>
            </Card>
          )}
          {entames.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer py-2 text-primary sm:py-1">Factures suivies en partie ({entames.length})</summary>
              <p className="max-w-prose text-muted-foreground">Ce qui n’a pas de fiche compte en charge de l’année de l’achat. Une facture peut porter plusieurs biens.</p>
              <ul className="divide-y">{entames.map((a) => (
                <li key={a.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="min-w-0 break-words">{a.description}, {jourAffiche(a.date)} : {argent(a.montantRetenu)} sans fiche</p>
                  {peutEcrire && <Button variant="outline" size="sm" className="min-h-11 shrink-0 sm:min-h-9" aria-label={`Ajouter un autre bien de ${a.description}`} onClick={() => setOuverte({ type: "fiche", bien: null, achat: a })}>Ajouter un autre bien</Button>}
                </li>
              ))}</ul>
            </details>
          )}
          <Card>
            <CardHeader className="pb-1"><CardTitle className="text-lg">Biens en service</CardTitle></CardHeader>
            <CardContent>
              {plusTard > 0 && <p className="py-2 text-sm text-muted-foreground">{plusTard > 1 ? `${plusTard} biens entrés plus tard ne figurent pas ici.` : "Un bien entré plus tard ne figure pas ici."}</p>}
              {presents.length === 0 ? plusTard === 0 && <p className="py-2 text-sm text-muted-foreground">Aucun bien suivi. Notez l’achat dans <Link href="/comptabilite/transactions?tab=depenses" className="text-primary underline">Transactions</Link>, catégorie « Matériel agricole » : il apparaîtra ici.</p>
                : <ul className="divide-y">{presents.map((b) => <Bien key={b.id} b={b} annee={annee} peutEcrire={peutEcrire} ouvrir={setOuverte} onChange={() => void recharger()} />)}</ul>}
            </CardContent>
          </Card>
          {sortis.length > 0 && (
            <Card>
              <CardHeader className="pb-1"><CardTitle className="text-lg">Biens sortis</CardTitle></CardHeader>
              <CardContent><ul className="divide-y">{sortis.map((b) => <Bien key={b.id} b={b} annee={annee} peutEcrire={peutEcrire} ouvrir={setOuverte} onChange={() => void recharger()} />)}</ul></CardContent>
            </Card>
          )}
        </>
      )}
      <DialogueSaisie ouvert={ouverte !== null} onFermer={fermer}>
        {ouverte?.type === "fiche" && donnees && <Fiche bien={ouverte.bien} achat={ouverte.achat} exerciceClos={donnees.exerciceClos} argent={argent} onFait={changee} />}
        {ouverte?.type === "sortie" && donnees && <Sortie bien={ouverte.bien} ventes={donnees.ventes} argent={argent} onFait={changee} />}
      </DialogueSaisie>
    </main>
  )
}

function Bien({ b, annee, peutEcrire, ouvrir, onChange }: { b: FicheBien; annee: number; peutEcrire: boolean; ouvrir: (o: Ouverte) => void; onChange: () => void }) {
  const argent = (n: number) => montantEn(n, b.devise)
  const { erreur, envoi, envoyer } = useEnvoi()
  const { toast } = useToast()
  const retirer = async (quoi: "fiche" | "sortie") => {
    const ok = quoi === "fiche"
      ? await confirmDialog(`Supprimer la fiche de « ${b.libelle} » ? ${b.achat ? "Son achat reste noté : il compte de nouveau au bilan pour son prix entier, sans usure." : "Le bien ne comptera plus dans vos comptes."}`, { title: "Supprimer la fiche", confirmLabel: "Supprimer", variant: "destructive" })
      : await confirmDialog(`Remettre « ${b.libelle} » en service ? Sa vente, s’il y en a une, reste notée.`, { title: "Annuler la sortie", confirmLabel: "Annuler la sortie" })
    if (ok) await envoyer(async () => {
      // La version de la fiche affichée : corrigée ou sortie de nouveau depuis sur un autre poste, rien n'est
      // défait. Une ancienne question remettait en service un bien déclaré sinistré, ou supprimait la
      // fiche corrigée et sa dotation (fiches du 2026-12-31).
      try {
        await envoyerSaisie(`/api/comptabilite/immobilisations/${b.id}${quoi === "sortie" ? "/sortie" : ""}`, "DELETE", { versionLue: b.version })
      } catch (x) {
        if ((x as { code?: string } | null)?.code !== "MODIFIE_AILLEURS") throw x
        toast({ variant: "destructive", title: quoi === "fiche" ? "Suppression refusée" : "Annulation refusée", description: `« ${b.libelle} » a été modifié depuis sur un autre poste. Rien n’est changé : la liste vient d’être relue, vérifiez la fiche avant de recommencer.` })
        return onChange()
      }
      toast({ title: quoi === "fiche" ? "Fiche supprimée" : "Sortie annulée", description: b.libelle })
      onChange()
    })
  }
  return (
    <li className="space-y-2 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words font-medium">{b.libelle}</p>
          <p className="break-words text-sm text-muted-foreground">{[NATURES_IMMOBILISATION[b.nature].libelle, `acheté le ${jourAffiche(b.acquisLe)}`, b.dureeMois ? `sur ${duree(b.dureeMois)}` : "ne s’use pas", decrireAteliers(b.ateliers)].join(" · ")}</p>
          {b.cedeLe && b.sortie && <p className="text-sm">{MOTIFS_SORTIE[b.motif ?? "rebut"]} le {jourAffiche(b.cedeLe)}{b.sortie.vente && ` pour ${argent(b.sortie.prix)}`}, il valait encore {argent(b.sortie.net)}{b.sortie.ecart !== 0 && ` : ${b.sortie.ecart > 0 ? "gain" : "perte"} de ${argent(Math.abs(b.sortie.ecart))}`}.</p>}
          {b.alerte && <p className="text-sm text-amber-800">{b.alerte}</p>}
        </div>
        <div className="shrink-0 text-right tabular-nums"><p className="font-medium">{argent(b.net)}</p><p className="text-sm text-muted-foreground">sur {argent(b.montant)}</p>{b.dotationAnnee > 0 && <p className="text-sm text-muted-foreground">usure {argent(b.dotationAnnee)}</p>}</div>
      </div>
      <Refus message={erreur} />
      <details className="text-sm">
        <summary className="cursor-pointer py-2 text-primary sm:py-1">Détail<span className="sr-only"> de {b.libelle}</span></summary>
        <div className="space-y-3 pt-2">
          {b.reprise && <p>Repris le {jourAffiche(b.reprise.au)} avec {argent(b.reprise.amorti)} déjà amortis.</p>}
          {b.achat && <p>Achat : {b.achat.description}, {argent(b.achat.montant)}{b.achat.numeroPiece && `, pièce ${b.achat.numeroPiece}`}.{b.achat.pjUrl && <> <a href={b.achat.pjUrl} target="_blank" rel="noopener noreferrer" className="text-primary underline">Voir la facture</a></>}</p>}
          {b.emprunts.length > 0 && <p>Financé par {b.emprunts.map((e) => e.libelle).join(", ")}. <Link href="/comptabilite/emprunts" className="text-primary underline">Voir les emprunts</Link></p>}
          {b.notes && <p className="whitespace-pre-wrap break-words">{b.notes}</p>}
          {b.plan.length > 0 && (
            <Table>
              <TableHeader><TableRow><TableHead>Année</TableHead><TableHead className="text-right">Usure</TableHead><TableHead className="text-right">Valeur au 31/12</TableHead></TableRow></TableHeader>
              <TableBody>{b.plan.map((a) => <TableRow key={a.annee} className={a.annee === annee ? "font-medium" : undefined}><TableCell>{a.annee}</TableCell><TableCell className="text-right tabular-nums">{argent(a.dotation)}</TableCell><TableCell className="text-right tabular-nums">{argent(a.net)}</TableCell></TableRow>)}</TableBody>
            </Table>
          )}
          {b.historique.length > 0 && <ul className="space-y-1 text-muted-foreground">{b.historique.map((h, i) => <li key={i}>{jourAffiche(h.le)}{h.par && `, ${h.par}`} : {h.quoi}</li>)}</ul>}
        </div>
      </details>
      {peutEcrire && (
        <div className="flex flex-wrap gap-2">
          {b.cedeLe ? <Button variant="outline" size="sm" className="min-h-11 sm:min-h-9" disabled={envoi} aria-label={`Annuler la sortie de ${b.libelle}`} onClick={() => void retirer("sortie")}>Annuler la sortie</Button> : <>
            <Button variant="outline" size="sm" className="min-h-11 sm:min-h-9" aria-label={`Modifier ${b.libelle}`} onClick={() => ouvrir({ type: "fiche", bien: b, achat: null })}>Modifier</Button>
            <Button variant="outline" size="sm" className="min-h-11 sm:min-h-9" aria-label={`Vendre ou sortir ${b.libelle}`} onClick={() => ouvrir({ type: "sortie", bien: b })}>Vendre ou sortir</Button>
            <Button variant="ghost" size="sm" className="min-h-11 sm:min-h-9" disabled={envoi} aria-label={`Supprimer la fiche de ${b.libelle}`} onClick={() => void retirer("fiche")}>Supprimer</Button>
          </>}
        </div>
      )}
    </li>
  )
}

function Fiche({ bien, achat, exerciceClos, argent, onFait }: { bien: FicheBien | null; achat: AchatSansFiche | null; exerciceClos: number | null; argent: (n: number) => string; onFait: () => void }) {
  const id = React.useId(), { toast } = useToast(), { erreur, setErreur, envoi, envoyer } = useEnvoi()
  // Relié à un achat, le bien garde la date de la facture ; sans achat, il vient d'avant Gleba.
  const lie = achat !== null || bien?.depenseId != null, dateFixe = achat?.date ?? (lie ? bien!.acquisLe : null)
  const [f, setF] = React.useState(() => ({
    libelle: bien?.libelle ?? achat?.description ?? "", nature: (bien?.nature ?? "materiel") as NatureImmobilisation,
    montant: enTexte(bien?.montant ?? achat?.montantRetenu ?? NaN).replace("NaN", ""), acquisLe: bien?.acquisLe ?? achat?.date ?? "", mise: bien?.miseEnService ?? achat?.date ?? "",
    ans: enTexte((bien ? bien.dureeMois ?? 0 : NATURES_IMMOBILISATION.materiel.dureeMois) / 12), repriseAu: bien?.reprise?.au ?? repriseProposee(exerciceClos), amorti: bien?.reprise ? enTexte(bien.reprise.amorti) : "",
    notes: bien?.notes ?? "",
  }))
  const [ateliers, setAteliers] = React.useState(() => partsEnSaisie(bien?.ateliers ?? achat?.ateliers ?? [{ atelier: "autre", part: 100 }]))
  const changer = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }))
  const terrain = f.nature === "terrain", ans = lireNombreSaisi(f.ans), montant = lireNombreSaisi(f.montant)
  const enregistrer = () => {
    const parts = lireParts(ateliers), amorti = lireNombreSaisi(f.amorti)
    if (!f.libelle.trim()) return setErreur("Nommez ce bien.")
    if (!(montant! > 0)) return setErreur("Indiquez le montant du bien.")
    if (!f.acquisLe || !f.mise) return setErreur("Indiquez la date d’achat et la mise en service.")
    if (!terrain && !(ans! > 0)) return setErreur("Indiquez sur combien d’années ce bien va servir.")
    if (!lie && (!f.repriseAu || amorti === null || !(amorti >= 0))) return setErreur("Indiquez le montant déjà amorti et sa date. Zéro si rien ne l’est.")
    if (typeof parts === "string") return setErreur(parts)
    void envoyer(async () => {
      await envoyerSaisie(bien ? `/api/comptabilite/immobilisations/${bien.id}` : "/api/comptabilite/immobilisations", bien ? "PUT" : "POST", {
        libelle: f.libelle.trim(), nature: f.nature, depenseId: achat?.id ?? bien?.depenseId ?? null, montant, dateAcquisition: f.acquisLe, miseEnService: f.mise, dureeMois: terrain ? null : Math.round(ans! * 12),
        reprise: lie ? null : { au: f.repriseAu, amorti }, ateliers: parts, notes: f.notes.trim() || null, ...(bien && { versionLue: bien.version }),
      })
      toast({ title: bien ? "Bien modifié" : "Bien enregistré", description: f.libelle.trim() })
      onFait()
    })
  }
  return (
    <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{bien ? "Modifier le bien" : achat ? "Suivre cet achat" : "Bien acheté avant Gleba"}</DialogTitle>
        <DialogDescription>{achat ? `Facture du ${jourAffiche(achat.date)}, ${argent(achat.montant)}. Elle ne change pas, ni son règlement.` : lie ? "Relié à son achat, qui ne change pas." : "Reprenez les chiffres de vos comptes d’alors."}</DialogDescription>
      </DialogHeader>
      <form onChange={() => setErreur(null)} noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); enregistrer() }}>
        <Champ id={`${id}-nom`} label="Nom"><Input id={`${id}-nom`} required maxLength={200} value={f.libelle} onChange={(e) => changer({ libelle: e.target.value })} /></Champ>
        <div className="grid gap-4 sm:grid-cols-2">
          <Champ id={`${id}-nature`} label="Nature"><SelectNatif id={`${id}-nature`} value={f.nature} onChange={(e) => { const nature = e.target.value as NatureImmobilisation; changer({ nature, ans: enTexte((NATURES_IMMOBILISATION[nature].dureeMois ?? 0) / 12) }) }}>{Object.entries(NATURES_IMMOBILISATION).map(([cle, n]) => <option key={cle} value={cle}>{n.libelle}</option>)}</SelectNatif></Champ>
          <Champ id={`${id}-montant`} label="Montant" aide={achat ? "Hors taxe si vous récupérez la TVA. Réduisez-le si la facture porte aussi autre chose." : undefined}><ChampDecimal id={`${id}-montant`} required aria-describedby={achat ? `${id}-montant-aide` : undefined} value={f.montant} onValeur={(v) => changer({ montant: v })} /></Champ>
          {!dateFixe && <Champ id={`${id}-achat`} label="Acheté le"><Input id={`${id}-achat`} type="date" required value={f.acquisLe} onChange={(e) => changer({ acquisLe: e.target.value, ...(!f.mise && { mise: e.target.value }) })} /></Champ>}
          <Champ id={`${id}-mise`} label="Sert depuis le"><Input id={`${id}-mise`} type="date" required min={f.acquisLe || undefined} value={f.mise} onChange={(e) => changer({ mise: e.target.value })} /></Champ>
          {!terrain && <Champ id={`${id}-duree`} label="Durée d’usage, en années" aide={ans! > 0 && montant! > 0 ? `Soit ${argent(montant! / Math.max(1, ans!))} par année pleine.` : undefined}><ChampDecimal id={`${id}-duree`} required value={f.ans} onValeur={(v) => changer({ ans: v })} /></Champ>}
          {!lie && <>
            <Champ id={`${id}-repris`} label="Comptes repris au soir du" aide={exerciceClos !== null ? `Après ${exerciceClos}, que vous avez clos.` : "Le plus souvent, le 31 décembre de votre dernier exercice."}><Input id={`${id}-repris`} type="date" required value={f.repriseAu} onChange={(e) => changer({ repriseAu: e.target.value })} /></Champ>
            <Champ id={`${id}-amorti`} label="Déjà amorti ce soir-là"><ChampDecimal id={`${id}-amorti`} required value={f.amorti} onValeur={(v) => changer({ amorti: v })} /></Champ>
          </>}
        </div>
        {terrain && <p className="text-sm text-muted-foreground">Un terrain ne s’use pas : il garde sa valeur d’achat.</p>}
        <ChampAteliers id={`${id}-atelier`} valeur={ateliers} onChange={setAteliers} />
        <Champ id={`${id}-notes`} label="Notes"><Textarea id={`${id}-notes`} rows={2} maxLength={2000} value={f.notes} onChange={(e) => changer({ notes: e.target.value })} /></Champ>
        <Refus message={erreur} />
        <DialogFooter><Button type="submit" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer"}</Button></DialogFooter>
      </form>
    </DialogContent>
  )
}

function Sortie({ bien, ventes, argent, onFait }: { bien: FicheBien; ventes: Vente[]; argent: (n: number) => string; onFait: () => void }) {
  const id = React.useId(), { toast } = useToast(), { erreur, setErreur, envoi, envoyer } = useEnvoi()
  const [motif, setMotif] = React.useState<MotifSortie>("vente"), [vente, setVente] = React.useState(""), [jour, setJour] = React.useState(todayLocalISO())
  const choisie = ventes.find((v) => String(v.id) === vente)
  const enregistrer = () => {
    if (!jour) return setErreur("Indiquez le jour de la sortie.")
    if (motif === "vente" && !vente) return setErreur("Choisissez la vente, ou « Vendu sur facture ».")
    if (choisie && choisie.date.slice(0, 4) !== jour.slice(0, 4)) return setErreur(`La vente est de ${choisie.date.slice(0, 4)} : la sortie tombe la même année.`)
    void envoyer(async () => {
      await envoyerSaisie(`/api/comptabilite/immobilisations/${bien.id}/sortie`, "PUT", { cedeLe: jour, motif, venteId: motif === "vente" && vente !== "facture" ? Number(vente) : null, versionLue: bien.version })
      toast({ title: "Sortie enregistrée", description: bien.libelle })
      onFait()
    })
  }
  return (
    <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
      <DialogHeader><DialogTitle>Vendre ou sortir</DialogTitle><DialogDescription>{bien.libelle}. Son usure s’arrête ce jour-là ; ce qu’il valait encore devient une charge, en face du prix de vente.</DialogDescription></DialogHeader>
      <form onChange={() => setErreur(null)} noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); enregistrer() }}>
        <Champ id={`${id}-motif`} label="Que devient-il ?"><SelectNatif id={`${id}-motif`} value={motif} onChange={(e) => setMotif(e.target.value as MotifSortie)}>{Object.entries(MOTIFS_SORTIE).map(([cle, nom]) => <option key={cle} value={cle}>{nom}</option>)}</SelectNatif></Champ>
        {motif === "vente" && (
          <Champ id={`${id}-vente`} label="Vente" aide={<>Vente déjà notée dans la catégorie « Vente d’un matériel », ou facture déjà émise : le prix n’est compté qu’une fois. <Link href="/comptabilite/transactions?tab=revenus" className="text-primary underline">Noter la vente</Link></>}>
            <SelectNatif id={`${id}-vente`} value={vente} onChange={(e) => { setVente(e.target.value); const v = ventes.find((x) => String(x.id) === e.target.value); if (v) setJour(v.date) }}>
              <option value="">Choisir…</option><option value="facture">Vendu sur facture</option>{ventes.map((v) => <option key={v.id} value={v.id}>{jourAffiche(v.date)} · {v.description} · {argent(v.montant)}</option>)}
            </SelectNatif>
          </Champ>
        )}
        <Champ id={`${id}-jour`} label="Sorti le"><Input id={`${id}-jour`} type="date" required max={todayLocalISO()} value={jour} onChange={(e) => setJour(e.target.value)} /></Champ>
        {choisie && <p className="text-sm text-muted-foreground">Prix retenu dans les comptes : {argent(choisie.montant)}.</p>}
        <Refus message={erreur} />
        <DialogFooter><Button type="submit" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer la sortie"}</Button></DialogFooter>
      </form>
    </DialogContent>
  )
}
