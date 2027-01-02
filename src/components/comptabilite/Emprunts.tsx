"use client"

/** Emprunts : ce qui reste à rendre, l'échéancier de la banque, et le paiement de chaque échéance. */

import * as React from "react"
import Link from "next/link"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { AfficherPlus } from "@/components/ui/afficher-plus"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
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
import { lireEcheancierColle, PERIODICITES, plusMois, proposerEcheancier, totalEcheance, type Echeance, type Periodicite } from "@/lib/comptabilite/emprunts"
import type { FicheEmprunt, LigneEcheance } from "@/lib/comptabilite/emprunts.server"
import { CODE_FICHE_CHANGEE } from "@/lib/api/etat-vu"
import { CODE_ENVOI_ANNULE, DEJA_ENREGISTRE } from "@/lib/creation-cliente"
import { formatNombre, todayLocalISO } from "@/lib/format-utils"
import { confirmDialog } from "@/lib/global-dialog"
import { jourAffiche } from "@/lib/jour-civil"
import { lireNombreSaisi } from "@/lib/saisie/nombre"
import { MODES_ENCAISSEMENT } from "@/lib/validations/reglement"
import { Champ, ChampAteliers, Chiffre, decrireAteliers, DialogueSaisie, enTexte, envoyerSaisie, lireParts, montantEn, partsEnSaisie, Refus, repriseProposee, useEnvoi } from "./patrimoine-commun"
import { ReglementsDialog } from "./ReglementsDialog"

type Lecture = { exerciceClos: number | null; emprunts: FicheEmprunt[]; biens: { id: number; libelle: string }[]; devise: string; totaux: { restantDu: number; prochain: number; enRetard: number; autreDevise: number } }
type Ouverte = { type: "emprunt"; emprunt: FicheEmprunt | null } | { type: "paiement" | "annulation"; emprunt: FicheEmprunt; echeance: LigneEcheance }
const ETATS: Record<LigneEcheance["etat"], string> = { payee: "Payée", partielle: "Payée en partie", retard: "En retard", a_venir: "À venir" }

export function Emprunts() {
  const { donnees, erreur, recharger } = useChargement<Lecture>("emprunts", (signal) => lireJson<{ data: Lecture }>("/api/comptabilite/emprunts", signal).then((r) => r.data))
  const [ouverte, setOuverte] = React.useState<Ouverte | null>(null)
  const peutEcrire = usePeutEcrire()
  const fermer = () => setOuverte(null), changee = () => { fermer(); void recharger() }
  const argent = (n: number) => montantEn(n, donnees?.devise ?? "EUR")
  return (
    <main className="container mx-auto max-w-4xl space-y-5 px-4 py-6">
      <div>
        <Link href="/comptabilite" className="text-sm text-primary underline">Comptabilité</Link>
        <h1 className="text-2xl font-bold">Emprunts</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">Rendre le capital réduit votre dette ; seuls les intérêts et l’assurance sont des charges. Gleba les écrit le jour de chaque échéance.</p>
      </div>
      {peutEcrire && donnees && <Button onClick={() => setOuverte({ type: "emprunt", emprunt: null })}>Ajouter un emprunt</Button>}
      {!!erreur && <EchecChargement message="Les emprunts n’ont pas pu être lus." onReessayer={() => void recharger()} />}
      {!donnees && !erreur && <Skeleton className="h-64 w-full" />}
      {donnees?.emprunts.length === 0 && <p className="text-sm text-muted-foreground">Aucun emprunt suivi. Un prêt déjà en cours s’ajoute avec ce qu’il reste à rendre.</p>}
      {donnees && donnees.emprunts.length > 0 && (
        <>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Chiffre nom="Reste à rendre" note="Hors intérêts à venir">{argent(donnees.totaux.restantDu)}</Chiffre>
            <Chiffre nom="À payer sous 30 jours" note={donnees.totaux.enRetard > 0 ? <span className="text-amber-800">dont {argent(donnees.totaux.enRetard)} en retard</span> : undefined}>{argent(donnees.totaux.prochain)}</Chiffre>
          </dl>
          {donnees.totaux.autreDevise > 0 && <p className="text-sm text-amber-800">Ces totaux laissent de côté les emprunts notés dans une autre devise.</p>}
          {donnees.emprunts.map((e) => <Pret key={e.id} e={e} peutEcrire={peutEcrire} ouvrir={setOuverte} onChange={() => void recharger()} />)}
        </>
      )}
      <DialogueSaisie ouvert={ouverte !== null} onFermer={fermer}>
        {ouverte?.type === "emprunt" && donnees && <Fiche emprunt={ouverte.emprunt} biens={donnees.biens} devise={donnees.devise} exerciceClos={donnees.exerciceClos} onFait={changee} />}
        {ouverte?.type === "paiement" && <Paiement emprunt={ouverte.emprunt} echeance={ouverte.echeance} onFait={changee} />}
        {ouverte?.type === "annulation" && <Annulation emprunt={ouverte.emprunt} echeance={ouverte.echeance} onFait={changee} />}
      </DialogueSaisie>
    </main>
  )
}

function Pret({ e, peutEcrire, ouvrir, onChange }: { e: FicheEmprunt; peutEcrire: boolean; ouvrir: (o: Ouverte) => void; onChange: () => void }) {
  const argent = (n: number) => montantEn(n, e.devise)
  const { toast } = useToast(), { erreur, envoi, envoyer } = useEnvoi()
  const affichage = useAffichageProgressif(e.echeances, `emprunt:${e.id}`)
  const supprimer = async () => {
    if (await confirmDialog(`Supprimer « ${e.libelle} » et son échéancier ?`, { title: "Supprimer l’emprunt", confirmLabel: "Supprimer", variant: "destructive" })) await envoyer(async () => {
      // La version du prêt affiché : corrigé depuis sur un autre poste (montant, échéancier), il n'est pas
      // supprimé. La question ouverte avant la correction effaçait le prêt corrigé (fiche du 2026-12-31).
      try {
        await envoyerSaisie(`/api/comptabilite/emprunts/${e.id}`, "DELETE", { versionLue: e.version })
      } catch (x) {
        if ((x as { code?: string } | null)?.code !== "MODIFIE_AILLEURS") throw x
        toast({ variant: "destructive", title: "Suppression refusée", description: `« ${e.libelle} » a été corrigé depuis sur un autre poste. Rien n’est supprimé : la liste vient d’être relue, vérifiez l’emprunt avant de recommencer.` })
        return onChange()
      }
      toast({ title: "Emprunt supprimé", description: e.libelle })
      onChange()
    })
  }
  const prochaine = e.echeances.find((l) => l.id === e.prochaine?.id)
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0 pb-3">
        <div className="min-w-0"><CardTitle className="break-words text-lg">{e.libelle}</CardTitle><p className="break-words text-sm text-muted-foreground">{[e.preteur, `${argent(e.capital)} le ${jourAffiche(e.dateDeblocage)}`, e.tauxAnnuel !== null && `${formatNombre(e.tauxAnnuel, 2)} %`, e.bien && `pour ${e.bien.libelle}`, decrireAteliers(e.ateliers)].filter(Boolean).join(" · ")}</p></div>
        <p className="text-right tabular-nums"><span className="block font-semibold">{argent(e.restantDu)}</span><span className="text-sm text-muted-foreground">à rendre</span></p>
      </CardHeader>
      <CardContent className="space-y-3">
        {e.reprise && <p className="text-sm text-muted-foreground">Repris le {jourAffiche(e.reprise.au)} avec {argent(e.reprise.restant)} à rendre.</p>}
        {prochaine ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm">{prochaine.etat === "retard" ? <span className="text-amber-800">Échéance du {jourAffiche(prochaine.date)} en retard</span> : <>Prochaine échéance le {jourAffiche(prochaine.date)}</>} : <span className="font-medium tabular-nums">{argent(prochaine.reste)}</span>{e.enRetard > 1 && `, ${e.enRetard} échéances en retard`}</p>
            {peutEcrire && <Button size="sm" className="min-h-11 sm:min-h-9" aria-label={`Noter le paiement de l’échéance du ${jourAffiche(prochaine.date)}, ${e.libelle}`} onClick={() => ouvrir({ type: "paiement", emprunt: e, echeance: prochaine })}>Noter le paiement</Button>}
          </div>
        ) : <p className="text-sm">Toutes les échéances sont payées.</p>}
        {e.verse && e.verse.recu < e.verse.attendu && e.dateDeblocage <= todayLocalISO() && <p className="text-sm text-amber-800">Versement du prêt à noter : {argent(e.verse.attendu - e.verse.recu)}. Si la banque a payé le vendeur directement, notez le même jour ce versement et le paiement de la facture.</p>}
        <Refus message={erreur} />
        <details className="text-sm">
          <summary className="cursor-pointer py-2 text-primary sm:py-1">Échéancier<span className="sr-only"> de {e.libelle}</span></summary>
          <ul className="divide-y">
            {affichage.visibles.map((l) => (
              <li key={l.id} className="flex items-start justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p>{jourAffiche(l.date)} <span className={l.etat === "retard" || l.etat === "partielle" ? "text-amber-800" : "text-muted-foreground"}>{ETATS[l.etat]}{l.payeLe && l.payeLe !== l.date && ` le ${jourAffiche(l.payeLe)}`}{l.rapprochee && ", vue au relevé"}</span></p>
                  <p className="text-muted-foreground">Capital {argent(l.capital)}, intérêts {argent(l.interets)}{l.assurance > 0 && `, assurance ${argent(l.assurance)}`}. Reste {argent(l.restantDu)}</p>
                  {peutEcrire && (l.id !== prochaine?.id || l.etat === "partielle") && (l.etat === "payee" || l.etat === "partielle"
                    ? <button type="button" className="py-2 text-primary underline underline-offset-2 sm:py-0.5" aria-label={`Annuler le paiement du ${jourAffiche(l.date)}`} onClick={() => ouvrir({ type: "annulation", emprunt: e, echeance: l })}>Annuler le paiement</button>
                    : <button type="button" className="py-2 text-primary underline underline-offset-2 sm:py-0.5" aria-label={`Noter le paiement du ${jourAffiche(l.date)}`} onClick={() => ouvrir({ type: "paiement", emprunt: e, echeance: l })}>Noter le paiement</button>)}
                </div>
                <span className="shrink-0 font-medium tabular-nums">{argent(l.total)}</span>
              </li>
            ))}
          </ul>
          <AfficherPlus {...affichage} nom="échéances" />
        </details>
        {e.notes && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{e.notes}</p>}
        {peutEcrire && (
          <div className="flex flex-wrap gap-2">
            {e.verse && <ReglementsDialog type="Emprunt" id={e.id} label={e.verse.recu < e.verse.attendu ? "Noter le versement" : "Versement reçu"} onChange={onChange} />}
            <Button variant="outline" size="sm" aria-label={`Modifier ${e.libelle}`} onClick={() => ouvrir({ type: "emprunt", emprunt: e })}>Modifier</Button>
            <Button variant="ghost" size="sm" disabled={envoi} aria-label={`Supprimer ${e.libelle}`} onClick={() => void supprimer()}>Supprimer</Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function Paiement({ emprunt, echeance, onFait }: { emprunt: FicheEmprunt; echeance: LigneEcheance; onFait: () => void }) {
  const id = React.useId(), { toast } = useToast(), { erreur, setErreur, envoi, envoyer } = useEnvoi(), auj = todayLocalISO()
  const [jour, setJour] = React.useState(echeance.date <= auj ? echeance.date : auj), [mode, setMode] = React.useState("Prélèvement"), [reference, setReference] = React.useState("")
  const [cle] = React.useState(() => crypto.randomUUID())
  const enregistrer = () => {
    if (!jour) return setErreur("Indiquez le jour du paiement.")
    void envoyer(async () => {
      // `vu` : l'échéance telle qu'elle est affichée ici (montant, date, paiements). Corrigée depuis sur un
      // autre poste, rien n'est payé : la fenêtre se referme et la liste se relit sur le nouveau montant.
      try {
        await envoyerSaisie(`/api/comptabilite/emprunts/echeances/${echeance.id}/paiement`, "POST", { date: jour, modeReglement: mode, reference: reference.trim() || undefined, cleIdempotence: cle, vu: echeance.vu })
      } catch (x) {
        // Changée ailleurs, ou déjà réglée par un premier envoi resté sans réponse : la liste relue dit ce qui est.
        const code = (x as { code?: string } | null)?.code
        if (![CODE_FICHE_CHANGEE, DEJA_ENREGISTRE, CODE_ENVOI_ANNULE].includes(code ?? "")) throw x
        toast({ variant: "destructive", title: code === DEJA_ENREGISTRE ? "Paiement déjà noté" : "Paiement non noté", description: x instanceof Error ? x.message : undefined })
        return onFait()
      }
      toast({ title: "Paiement noté", description: `${emprunt.libelle}, échéance du ${jourAffiche(echeance.date)}` })
      onFait()
    })
  }
  return (
    <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
      <DialogHeader><DialogTitle>Noter le paiement</DialogTitle><DialogDescription>{emprunt.libelle}, échéance du {jourAffiche(echeance.date)} : {montantEn(echeance.reste, emprunt.devise)}, capital et charges ensemble. Avec un relevé importé, rapprochez plutôt le prélèvement dans <Link href="/comptabilite/banque" className="text-primary underline">Banque</Link>.</DialogDescription></DialogHeader>
      <form onChange={() => setErreur(null)} noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); enregistrer() }}>
        <div className="grid grid-cols-2 gap-3">
          <Champ id={`${id}-jour`} label="Payé le"><Input id={`${id}-jour`} type="date" required max={auj} value={jour} onChange={(e) => setJour(e.target.value)} /></Champ>
          <Champ id={`${id}-mode`} label="Mode"><SelectNatif id={`${id}-mode`} value={mode} onChange={(e) => setMode(e.target.value)}>{MODES_ENCAISSEMENT.map((m) => <option key={m} value={m}>{m}</option>)}</SelectNatif></Champ>
        </div>
        <Champ id={`${id}-ref`} label="Référence"><Input id={`${id}-ref`} maxLength={200} value={reference} onChange={(e) => setReference(e.target.value)} /></Champ>
        <Refus message={erreur} />
        <DialogFooter><Button type="submit" disabled={envoi}>{envoi ? "Enregistrement…" : "Noter le paiement"}</Button></DialogFooter>
      </form>
    </DialogContent>
  )
}

function Annulation({ emprunt, echeance, onFait }: { emprunt: FicheEmprunt; echeance: LigneEcheance; onFait: () => void }) {
  const id = React.useId(), { toast } = useToast(), { erreur, setErreur, envoi, envoyer } = useEnvoi()
  const [motif, setMotif] = React.useState(""), [nature, setNature] = React.useState<"erreur" | "rejet">("erreur")
  const enregistrer = () => {
    if (motif.trim().length < 3) return setErreur("Indiquez pourquoi, en quelques mots.")
    void envoyer(async () => {
      // `vu` désigne le paiement que cette question montre : annulé puis remplacé depuis, le nouveau reste.
      try {
        await envoyerSaisie(`/api/comptabilite/emprunts/echeances/${echeance.id}/paiement`, "DELETE", { motif: motif.trim(), nature, vu: echeance.vu })
      } catch (x) {
        if ((x as { code?: string } | null)?.code !== "FICHE_CHANGEE") throw x
        toast({ variant: "destructive", title: "Paiement non annulé", description: x instanceof Error ? x.message : undefined })
        return onFait()
      }
      toast({ title: "Paiement annulé", description: `${emprunt.libelle}, échéance du ${jourAffiche(echeance.date)}` })
      onFait()
    })
  }
  return (
    <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
      <DialogHeader><DialogTitle>Annuler le paiement</DialogTitle><DialogDescription>{echeance.payeLe ? `Paiement du ${jourAffiche(echeance.payeLe)}${echeance.mode ? `, ${echeance.mode.toLowerCase()}` : ""} : l` : "L"}’échéance du {jourAffiche(echeance.date)} redevient à payer. La trace du paiement annulé reste.</DialogDescription></DialogHeader>
      <form onChange={() => setErreur(null)} noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); enregistrer() }}>
        <Champ id={`${id}-nature`} label="Que s’est-il passé ?"><SelectNatif id={`${id}-nature`} value={nature} onChange={(e) => setNature(e.target.value as typeof nature)}><option value="erreur">Je l’ai noté par erreur</option><option value="rejet">La banque a rejeté le prélèvement</option></SelectNatif></Champ>
        <Champ id={`${id}-motif`} label="Pourquoi"><Input id={`${id}-motif`} required maxLength={500} value={motif} onChange={(e) => setMotif(e.target.value)} /></Champ>
        <Refus message={erreur} />
        <DialogFooter><Button type="submit" variant="destructive" disabled={envoi}>{envoi ? "Annulation…" : "Annuler le paiement"}</Button></DialogFooter>
      </form>
    </DialogContent>
  )
}

type LigneSaisie = { cle: string; id: number | null; date: string; capital: string; interets: string; assurance: string; payee: boolean }
const enLigne = (e: Echeance): LigneSaisie => ({ cle: crypto.randomUUID(), id: null, date: e.date, capital: enTexte(e.capital / 100), interets: enTexte(e.interets / 100), assurance: enTexte(e.assurance / 100), payee: false })
const cents = (v: string) => Math.round((lireNombreSaisi(v) ?? 0) * 100)

function Fiche({ emprunt, biens, devise, exerciceClos, onFait }: { emprunt: FicheEmprunt | null; biens: Lecture["biens"]; devise: string; exerciceClos: number | null; onFait: () => void }) {
  const id = React.useId(), { toast } = useToast(), { erreur, setErreur, envoi, envoyer } = useEnvoi(), auj = todayLocalISO()
  const argent = (n: number) => montantEn(n, emprunt?.devise ?? devise)
  const [f, setF] = React.useState(() => ({
    libelle: emprunt?.libelle ?? "", preteur: emprunt?.preteur ?? "", capital: emprunt ? enTexte(emprunt.capital) : "", deblocage: emprunt?.dateDeblocage ?? auj, taux: emprunt?.tauxAnnuel != null ? enTexte(emprunt.tauxAnnuel) : "",
    enCours: emprunt?.reprise != null, repriseAu: emprunt?.reprise?.au ?? repriseProposee(exerciceClos), restant: emprunt?.reprise ? enTexte(emprunt.reprise.restant) : "", bien: emprunt?.bien ? String(emprunt.bien.id) : "", notes: emprunt?.notes ?? "",
  }))
  const [ateliers, setAteliers] = React.useState(() => partsEnSaisie(emprunt?.ateliers ?? [{ atelier: "autre", part: 100 }]))
  const [lignes, setLignes] = React.useState<LigneSaisie[]>(() => (emprunt?.echeances ?? []).map((l) => ({ cle: String(l.id), id: l.id, date: l.date, capital: enTexte(l.capital), interets: enTexte(l.interets), assurance: enTexte(l.assurance), payee: l.etat === "payee" || l.etat === "partielle" })))
  const [p, setP] = React.useState({ nombre: "", premiere: "", periodicite: 1 as Periodicite, mode: "constante" as "constante" | "capital", assurance: "" })
  const [colle, setColle] = React.useState<string | null>(null)
  const changer = (x: Partial<typeof f>) => setF((v) => ({ ...v, ...x }))
  const payees = lignes.filter((l) => l.payee), rendu = payees.reduce((s, l) => s + cents(l.capital), 0)
  const du = f.enCours ? cents(f.restant) : cents(f.capital), prevu = lignes.reduce((s, l) => s + cents(l.capital), 0)
  /** Les échéances déjà payées ne bougent pas : un nouveau tableau remplace la suite. */
  const remplacer = (nouvelles: Echeance[]) => { setLignes([...payees, ...nouvelles.map(enLigne)].sort((a, b) => a.date.localeCompare(b.date))); setErreur(null) }
  const proposer = () => {
    const nombre = lireNombreSaisi(p.nombre), taux = f.taux.trim() ? lireNombreSaisi(f.taux) : 0
    if (!(du - rendu > 0)) return setErreur(f.enCours ? "Indiquez d’abord ce qu’il reste à rendre." : "Indiquez d’abord le capital emprunté.")
    if (!(nombre! >= 1 && nombre! <= 600) || !Number.isInteger(nombre)) return setErreur("Indiquez le nombre d’échéances, de 1 à 600.")
    if (taux === null || !(taux >= 0)) return setErreur("Vérifiez le taux.")
    remplacer(proposerEcheancier({ capital: du - rendu, taux, nombre: nombre!, premiere: p.premiere || plusMois(payees.at(-1)?.date ?? (f.enCours ? f.repriseAu : f.deblocage), p.periodicite), periodicite: p.periodicite, mode: p.mode, assurance: cents(p.assurance) }))
  }
  const coller = () => {
    const lu = lireEcheancierColle(colle ?? "")
    if (lu.erreur) return setErreur(lu.erreur)
    // Les échéances déjà payées sont gardées : leurs lignes du tableau ne comptent pas une seconde fois.
    const dejaPayees = new Set(payees.map((x) => x.date))
    remplacer(lu.echeances.filter((e) => !dejaPayees.has(e.date)))
    setColle(null)
  }
  const ligne = (cle: string, x: Partial<LigneSaisie>) => setLignes((l) => l.map((v) => (v.cle === cle ? { ...v, ...x } : v)))
  const enregistrer = () => {
    const parts = lireParts(ateliers), taux = f.taux.trim() ? lireNombreSaisi(f.taux) : null
    if (!f.libelle.trim()) return setErreur("Nommez cet emprunt.")
    if (!(cents(f.capital) > 0) || !f.deblocage) return setErreur("Indiquez le capital emprunté et le jour du versement.")
    if (f.enCours && (!(du > 0) || !f.repriseAu)) return setErreur("Indiquez ce qu’il reste à rendre et depuis quel jour.")
    if (!lignes.length) return setErreur("Ajoutez l’échéancier : proposez-le ou collez celui de la banque.")
    if (lignes.some((l) => !l.date || [l.capital, l.interets, l.assurance].some((v) => v.trim() !== "" && lireNombreSaisi(v) === null))) return setErreur("Une échéance de l’échéancier est illisible.")
    if (prevu !== du) return setErreur(`Le capital des échéances fait ${argent(prevu / 100)}. Il doit faire ${argent(du / 100)}.`)
    if (typeof parts === "string") return setErreur(parts)
    void envoyer(async () => {
      await envoyerSaisie(emprunt ? `/api/comptabilite/emprunts/${emprunt.id}` : "/api/comptabilite/emprunts", emprunt ? "PUT" : "POST", {
        libelle: f.libelle.trim(), preteur: f.preteur.trim() || null, capital: cents(f.capital) / 100, dateDeblocage: f.deblocage, tauxAnnuel: taux, reprise: f.enCours ? { au: f.repriseAu, restant: du / 100 } : null,
        immobilisationId: f.bien ? Number(f.bien) : null, ateliers: parts, notes: f.notes.trim() || null,
        echeances: lignes.map((l) => ({ id: l.id, date: l.date, capital: cents(l.capital) / 100, interets: cents(l.interets) / 100, assurance: cents(l.assurance) / 100 })), ...(emprunt && { versionLue: emprunt.version }),
      })
      toast({ title: emprunt ? "Emprunt modifié" : "Emprunt enregistré", description: f.libelle.trim() })
      onFait()
    })
  }
  return (
    <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
      <DialogHeader><DialogTitle>{emprunt ? "Modifier l’emprunt" : "Ajouter un emprunt"}</DialogTitle><DialogDescription>Le tableau de votre banque fait foi. Une échéance déjà payée ne se modifie pas.</DialogDescription></DialogHeader>
      <form onChange={() => setErreur(null)} noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); enregistrer() }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Champ id={`${id}-nom`} label="Nom"><Input id={`${id}-nom`} required maxLength={200} placeholder="Prêt tracteur" value={f.libelle} onChange={(e) => changer({ libelle: e.target.value })} /></Champ>
          <Champ id={`${id}-preteur`} label="Prêteur"><Input id={`${id}-preteur`} maxLength={200} value={f.preteur} onChange={(e) => changer({ preteur: e.target.value })} /></Champ>
          <Champ id={`${id}-capital`} label="Capital emprunté"><ChampDecimal id={`${id}-capital`} required value={f.capital} onValeur={(v) => changer({ capital: v })} /></Champ>
          <Champ id={`${id}-deblocage`} label="Versé le"><Input id={`${id}-deblocage`} type="date" required value={f.deblocage} onChange={(e) => changer({ deblocage: e.target.value })} /></Champ>
          <Champ id={`${id}-taux`} label="Taux annuel, en %"><ChampDecimal id={`${id}-taux`} value={f.taux} onValeur={(v) => changer({ taux: v })} /></Champ>
          <Champ id={`${id}-bien`} label="Finance"><SelectNatif id={`${id}-bien`} value={f.bien} onChange={(e) => changer({ bien: e.target.value })}><option value="">Rien de précis</option>{biens.map((b) => <option key={b.id} value={b.id}>{b.libelle}</option>)}</SelectNatif></Champ>
        </div>
        <div className="space-y-3">
          <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-0"><input type="checkbox" className="h-4 w-4" checked={f.enCours} disabled={payees.length > 0 || (emprunt?.verse?.recu ?? 0) > 0} onChange={(e) => changer({ enCours: e.target.checked })} />J’ai commencé à le rembourser avant de le suivre ici</label>
          {f.enCours && <div className="grid gap-4 sm:grid-cols-2">
            <Champ id={`${id}-repris`} label="Comptes repris au soir du" aide={`${exerciceClos !== null ? `Après ${exerciceClos}, que vous avez clos. ` : ""}N’entrez que les échéances qui suivent ce jour, surtout si vous avez déjà noté les autres en dépenses.`}><Input id={`${id}-repris`} type="date" required value={f.repriseAu} onChange={(e) => changer({ repriseAu: e.target.value })} /></Champ>
            <Champ id={`${id}-restant`} label="Capital restant ce soir-là"><ChampDecimal id={`${id}-restant`} required value={f.restant} onValeur={(v) => changer({ restant: v })} /></Champ>
          </div>}
        </div>
        <ChampAteliers id={`${id}-atelier`} valeur={ateliers} onChange={setAteliers} />
        <fieldset className="space-y-3">
          <legend className="font-medium">Échéancier</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Champ id={`${id}-nombre`} label="Nombre d’échéances"><ChampDecimal id={`${id}-nombre`} value={p.nombre} onValeur={(v) => setP({ ...p, nombre: v })} /></Champ>
            <Champ id={`${id}-rythme`} label="Rythme"><SelectNatif id={`${id}-rythme`} value={String(p.periodicite)} onChange={(e) => setP({ ...p, periodicite: Number(e.target.value) as Periodicite })}>{Object.entries(PERIODICITES).map(([n, nom]) => <option key={n} value={n}>{nom}</option>)}</SelectNatif></Champ>
            <Champ id={`${id}-premiere`} label="Première le"><Input id={`${id}-premiere`} type="date" value={p.premiere} onChange={(e) => setP({ ...p, premiere: e.target.value })} /></Champ>
            <Champ id={`${id}-mode`} label="Montant"><SelectNatif id={`${id}-mode`} value={p.mode} onChange={(e) => setP({ ...p, mode: e.target.value as typeof p.mode })}><option value="constante">Toujours le même</option><option value="capital">Qui baisse, capital fixe</option></SelectNatif></Champ>
            <Champ id={`${id}-assurance`} label="Assurance par échéance"><ChampDecimal id={`${id}-assurance`} value={p.assurance} onValeur={(v) => setP({ ...p, assurance: v })} /></Champ>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={proposer}>{lignes.length > payees.length ? "Recalculer" : "Proposer l’échéancier"}</Button>
            <Button type="button" variant="outline" aria-expanded={colle !== null} onClick={() => setColle(colle === null ? "" : null)}>Coller celui de la banque</Button>
          </div>
          {colle !== null && <div className="space-y-2">
            <Champ id={`${id}-colle`} label="Tableau copié" aide="Quatre colonnes : date, capital, intérêts, assurance. Copiées d’un tableur, ou séparées par des points-virgules."><Textarea id={`${id}-colle`} rows={5} aria-describedby={`${id}-colle-aide`} placeholder={"05/01/2027;200,00;20,00;0"} value={colle} onChange={(e) => setColle(e.target.value)} /></Champ>
            <Button type="button" variant="outline" onClick={coller}>Lire ce tableau</Button>
          </div>}
          {lignes.length > 0 && <Tableau id={id} lignes={lignes} argent={argent} onLigne={ligne} onRetirer={(cle) => setLignes((l) => l.filter((x) => x.cle !== cle))} onAjouter={() => setLignes((l) => [...l, { ...enLigne({ date: l.length ? plusMois(l.at(-1)!.date, p.periodicite) : f.deblocage, capital: Math.max(0, du - prevu), interets: 0, assurance: cents(p.assurance) }) }])} />}
          {lignes.length > 0 && <p className={`text-sm ${prevu === du ? "text-muted-foreground" : "text-amber-800"}`} role="status">{prevu === du ? `Le capital est rendu en entier : ${argent(prevu / 100)}.` : `Capital des échéances : ${argent(prevu / 100)}, pour ${argent(du / 100)} à rendre.`} Intérêts et assurance : {argent(lignes.reduce((s, l) => s + cents(l.interets) + cents(l.assurance), 0) / 100)}.</p>}
        </fieldset>
        <Champ id={`${id}-notes`} label="Notes"><Textarea id={`${id}-notes`} rows={2} maxLength={2000} value={f.notes} onChange={(e) => changer({ notes: e.target.value })} /></Champ>
        <Refus message={erreur} />
        <DialogFooter><Button type="submit" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer"}</Button></DialogFooter>
      </form>
    </DialogContent>
  )
}

function Tableau({ id, lignes, argent, onLigne, onRetirer, onAjouter }: { id: string; lignes: LigneSaisie[]; argent: (n: number) => string; onLigne: (cle: string, x: Partial<LigneSaisie>) => void; onRetirer: (cle: string) => void; onAjouter: () => void }) {
  const affichage = useAffichageProgressif(lignes, id)
  return (
    <div className="space-y-2">
      <ul className="divide-y">
        {affichage.visibles.map((l, i) => (
          <li key={l.cle} className="grid grid-cols-3 gap-2 py-2 sm:grid-cols-[9.5rem_1fr_1fr_1fr_6rem]">
            <div className="col-span-3 flex items-center gap-2 sm:col-span-1"><Input type="date" aria-label={`Date de l’échéance ${i + 1}`} disabled={l.payee} value={l.date} onChange={(e) => onLigne(l.cle, { date: e.target.value })} /></div>
            {(["capital", "interets", "assurance"] as const).map((c) => <div key={c}><span className="text-xs text-muted-foreground" aria-hidden="true">{c === "capital" ? "Capital" : c === "interets" ? "Intérêts" : "Assurance"}</span><ChampDecimal aria-label={`${c === "capital" ? "Capital" : c === "interets" ? "Intérêts" : "Assurance"} de l’échéance ${i + 1}`} disabled={l.payee} value={l[c]} onValeur={(v) => onLigne(l.cle, { [c]: v })} /></div>)}
            <div className="col-span-3 flex items-center justify-between gap-2 text-sm sm:col-span-1 sm:flex-col sm:items-end sm:justify-end"><span className="tabular-nums">{argent(totalEcheance({ capital: cents(l.capital), interets: cents(l.interets), assurance: cents(l.assurance) }) / 100)}</span>{l.payee ? <span className="text-muted-foreground">Payée</span> : <button type="button" className="py-2 text-primary underline underline-offset-2 sm:py-0" aria-label={`Retirer l’échéance ${i + 1}`} onClick={() => onRetirer(l.cle)}>Retirer</button>}</div>
          </li>
        ))}
      </ul>
      <AfficherPlus {...affichage} nom="échéances" />
      <Button type="button" variant="outline" size="sm" className="min-h-11 sm:min-h-9" onClick={onAjouter}>Ajouter une échéance</Button>
    </div>
  )
}
