"use client"

/** Un inventaire de stock : compter, donner un coût, valider ; puis lire la variation. */

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { AfficherPlus } from "@/components/ui/afficher-plus"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { useAffichageProgressif } from "@/hooks/use-affichage-progressif"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { useToast } from "@/hooks/use-toast"
import { FAMILLES_STOCK, manqueLigne, METHODES_COUT, NOTES_GLEBA, TRAITEMENTS, valeurInventaire, valeurLigne, type ComparaisonStocks, type FamilleStock, type LigneInventaire, type MethodeCout, type Traitement } from "@/lib/comptabilite/inventaire-stocks"
import type { FicheInventaire } from "@/lib/comptabilite/inventaire-stocks.server"
import { MODULE_COMPTA_LABELS, MODULES_COMPTA, type ModuleCompta } from "@/lib/comptabilite/modules"
import { formatPrixUnitaire } from "@/lib/comptabilite/prix-unitaire"
import { formatNombre, symboleDevise } from "@/lib/format-utils"
import { confirmDialog } from "@/lib/global-dialog"
import { jourAffiche } from "@/lib/jour-civil"
import { lireNombreSaisi } from "@/lib/saisie/nombre"
import { Champ, enTexte, envoyerSaisie, montantEn, Refus, useEnvoi, useSaisieNonEnregistree } from "./patrimoine-commun"

/**
 * Coût unitaire d'une ligne, avec ses décimales utiles (jusqu'à quatre en euros) : au centime, 500 graines
 * à 0,0048 € s'affichaient « à 0,00 € » à côté de leurs 2,40 € (fiche du 2026-12-31). La valeur de la
 * ligne, elle, reste au centime.
 */
const coutUnitaireEn = (cout: number, devise: string) =>
  devise === "EUR" || devise === "XPF" ? `${formatPrixUnitaire(cout, devise)} ${symboleDevise(devise)}` : `${formatNombre(cout, 4)} ${devise}`

type Changer = (cle: string, x: Partial<LigneInventaire>) => void
/** Les autres traitements n'ont de sens que pour leur famille ; un achat ou une récolte se compte, ou pas. */
const traitementsDe = (l: LigneInventaire) => (Object.keys(TRAITEMENTS) as Traitement[]).filter((t) => t === l.traitement || t === "stock" || t === "exclu" || (t === "durable" && (l.famille === "animaux" || l.categorie === "Arbres")))

export function InventaireStock({ id }: { id: number }) {
  const { donnees, erreur, recharger } = useChargement<FicheInventaire>(`inventaire:${id}`, (signal) => lireJson<{ data: FicheInventaire }>(`/api/comptabilite/inventaires/${id}`, signal).then((r) => r.data))
  return (
    <main className="container mx-auto max-w-4xl space-y-5 px-4 py-6">
      <Link href="/comptabilite/inventaires" className="text-sm text-primary underline">Inventaires</Link>
      {!!erreur && !donnees && <EchecChargement message="Cet inventaire n’a pas pu être lu." onReessayer={() => void recharger()} />}
      {!donnees && !erreur && <Skeleton className="h-96 w-full" />}
      {donnees && (donnees.statut === "brouillon" ? <Comptage key={`${donnees.id}:${donnees.version}`} i={donnees} recharger={recharger} /> : <Fige i={donnees} />)}
    </main>
  )
}

const Entete = ({ i, children }: { i: FicheInventaire; children?: React.ReactNode }) => (
  <div className="space-y-1">
    <h1 className="text-2xl font-bold">Stock au {jourAffiche(i.date)}</h1>
    {i.motif && <p className="text-sm">Édition {i.edition}. {i.motif}</p>}
    {children}
  </div>
)

function Comptage({ i, recharger }: { i: FicheInventaire; recharger: () => Promise<void> }) {
  const [lignes, setLignes] = React.useState(i.contenu), [notes, setNotes] = React.useState(i.notes ?? ""), [ajout, setAjout] = React.useState(false), [choisies, setChoisies] = React.useState<ReadonlySet<string> | null>(null)
  /** Ce que le serveur a reçu en dernier : ce qui est tapé pendant l'envoi reste à l'écran, et reste à enregistrer. */
  const [enregistre, setEnregistre] = React.useState({ lignes: i.contenu, notes: i.notes ?? "", version: i.version }), [gele, setGele] = React.useState(false)
  const { erreur, setErreur, envoi, envoyer } = useEnvoi(), { toast } = useToast(), routeur = useRouter(), peutEcrire = usePeutEcrire() && !gele
  const modifie = lignes !== enregistre.lignes || notes !== enregistre.notes
  useSaisieNonEnregistree(modifie)
  const changer: Changer = React.useCallback((cle, x) => { setErreur(null); setLignes((l) => l.map((v) => (v.cle === cle ? { ...v, ...x } : v))) }, [setErreur])
  const manques = lignes.filter((l) => manqueLigne(l)), memeJour = i.releveLe === i.date
  const aReprendre = lignes.filter((l) => l.traitement === "stock" && l.compte === null && l.releve !== null), estimees = lignes.filter((l) => l.traitement === "stock" && METHODES_COUT[l.methode].estime && !l.accepte && l.cout !== null && l.compte !== 0)
  // Les lignes à compléter sont retenues au moment du choix : une ligne ne disparaît pas au premier chiffre tapé.
  const montrerManques = () => setChoisies(new Set(manques.map((l) => l.cle)))
  const visibles = choisies ? lignes.filter((l) => choisies.has(l.cle)) : lignes, categories = [...new Set(visibles.map((l) => l.categorie))]
  const enregistrer = async (valider: boolean) => {
    if (valider) {
      if (manques.length) { montrerManques(); return setErreur(`${manques.length === 1 ? "Une ligne reste" : `${manques.length} lignes restent`} à compléter.`) }
      if (!(await confirmDialog(`${montantEn(valeurInventaire(lignes) / 100, i.devise)} de stock au ${jourAffiche(i.date)}. Validé, l’inventaire ne bouge plus ; une erreur se corrige par une nouvelle édition.`, { title: "Valider l’inventaire", confirmLabel: "Valider" }))) return
    }
    setGele(valider)
    await envoyer(async () => {
      await envoyerSaisie(`/api/comptabilite/inventaires/${i.id}`, "PUT", { lignes, notes: notes.trim() || null, valider, versionLue: enregistre.version })
      setEnregistre({ lignes, notes, version: enregistre.version + 1 })
      toast({ title: valider ? "Inventaire validé" : "Comptage enregistré" })
      if (valider) await recharger()
    })
    setGele(false)
  }
  const relire = async () => {
    if (modifie) return setErreur("Enregistrez d’abord votre comptage.")
    setGele(true)
    await envoyer(async () => { await envoyerSaisie(`/api/comptabilite/inventaires/${i.id}/releve`, "PUT", { versionLue: enregistre.version }); toast({ title: "Quantités relues" }); await recharger() })
    setGele(false)
  }
  const abandonner = async () => {
    // La réponse vaut pour le comptage affiché quand la question s'ouvre : sa version part avec l'abandon.
    const versionLue = enregistre.version
    if (await confirmDialog("Ce comptage sera perdu. Vos stocks ne changent pas.", { title: "Abandonner ce comptage", confirmLabel: "Abandonner", variant: "destructive" })) await envoyer(async () => {
      try {
        await envoyerSaisie(`/api/comptabilite/inventaires/${i.id}`, "DELETE", { versionLue })
      } catch (e) {
        if ((e as { code?: string } | null)?.code !== "MODIFIE_AILLEURS") throw e
        // Enregistré depuis sur un autre poste : rien n'est abandonné, le comptage à jour s'affiche.
        toast({ variant: "destructive", title: "Abandon refusé", description: "Ce comptage a été enregistré depuis sur un autre poste. Il vient d’être relu : vérifiez-le avant de l’abandonner." })
        return void await recharger()
      }
      toast({ title: "Comptage abandonné" }); routeur.push("/comptabilite/inventaires")
    })
  }
  return (
    <>
      <Entete i={i}><p className="max-w-2xl text-sm text-muted-foreground">{memeJour ? "Comptez ce qui reste, puis donnez à chaque article ce qu’il vous a coûté." : `Notez ce qui restait ce jour-là. Les quantités de Gleba sont celles du ${jourAffiche(i.releveLe)}, pas du ${jourAffiche(i.date)}. Un article épuisé entre-temps n’est pas dans la liste : ajoutez-le.`}</p></Entete>
      <div className="flex flex-wrap items-baseline justify-between gap-3"><p className="text-3xl font-bold tabular-nums">{montantEn(valeurInventaire(lignes) / 100, i.devise)}</p><p role="status" className="text-sm text-muted-foreground">{manques.length ? `${manques.length} ligne${manques.length > 1 ? "s" : ""} à compléter` : "Tout est renseigné"}</p></div>
      {peutEcrire && (
        <div className="flex flex-wrap gap-2">
          {aReprendre.length > 0 && <Button variant="outline" onClick={() => setLignes((l) => l.map((v) => (v.traitement === "stock" && v.compte === null && v.releve !== null ? { ...v, compte: v.releve } : v)))}>Reprendre {aReprendre.length === 1 ? "la quantité" : `les ${aReprendre.length} quantités`} {memeJour ? "de Gleba" : `du ${jourAffiche(i.releveLe)}`}</Button>}
          {estimees.length > 0 && <Button variant="outline" onClick={() => setLignes((l) => l.map((v) => (METHODES_COUT[v.methode].estime && v.cout !== null ? { ...v, accepte: true } : v)))}>Accepter {estimees.length === 1 ? "l’estimation" : `les ${estimees.length} estimations`} de coût</Button>}
          <Button variant="outline" onClick={() => setAjout(true)}>Ajouter un article</Button>
          {(manques.length > 0 || choisies) && <Button variant="outline" aria-pressed={!!choisies} onClick={() => (choisies ? setChoisies(null) : montrerManques())}>{choisies ? "Tout afficher" : "Seulement à compléter"}</Button>}
        </div>
      )}
      {categories.map((c) => <Categorie key={c} nom={c} lignes={visibles.filter((l) => l.categorie === c)} devise={i.devise} memeJour={memeJour} peutEcrire={peutEcrire} changer={changer} retirer={(cle) => setLignes((l) => l.filter((v) => v.cle !== cle))} />)}
      {lignes.length === 0 && <p className="text-sm text-muted-foreground">Aucun article. Ajoutez-les, ou validez tel quel s’il ne restait rien ce jour-là.</p>}
      <Champ id="inventaire-notes" label="Notes"><Textarea id="inventaire-notes" rows={2} maxLength={2000} value={notes} disabled={!peutEcrire} onChange={(e) => setNotes(e.target.value)} /></Champ>
      <Refus message={erreur} />
      {peutEcrire && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={envoi} onClick={() => void enregistrer(true)}>{envoi ? "Enregistrement…" : "Valider l’inventaire"}</Button>
          <Button variant="outline" disabled={envoi || !modifie} onClick={() => void enregistrer(false)}>Enregistrer le comptage</Button>
          <Button variant="outline" disabled={envoi} onClick={() => void relire()}>Relire les quantités</Button>
          <Button variant="outline" disabled={envoi} onClick={() => void abandonner()}>Abandonner</Button>
        </div>
      )}
      <Dialog open={ajout} onOpenChange={setAjout}>{ajout && <Ajout onAjout={(l) => { setLignes((v) => [...v, l]); setChoisies((c) => c && new Set([...c, l.cle])); setAjout(false) }} />}</Dialog>
    </>
  )
}

function Categorie({ nom, lignes, ...suite }: { nom: string; lignes: LigneInventaire[]; devise: string; memeJour: boolean; peutEcrire: boolean; changer: Changer; retirer: (cle: string) => void }) {
  const affichage = useAffichageProgressif(lignes, nom)
  return (
    <Card>
      <CardHeader className="flex-row items-baseline justify-between gap-3 space-y-0 pb-1"><CardTitle className="text-lg">{nom}</CardTitle><p className="text-sm tabular-nums text-muted-foreground">{montantEn(valeurInventaire(lignes) / 100, suite.devise)}</p></CardHeader>
      <CardContent><ul className="divide-y">{affichage.visibles.map((l) => <Article key={l.cle} l={l} {...suite} />)}</ul><AfficherPlus {...affichage} nom="articles" /></CardContent>
    </Card>
  )
}

const nombre = (texte: string) => { const n = texte.trim() ? lireNombreSaisi(texte) : null; return n !== null && Number.isFinite(n) ? n : null }
const Article = React.memo(function Article({ l, devise, memeJour, peutEcrire, changer, retirer }: { l: LigneInventaire; devise: string; memeJour: boolean; peutEcrire: boolean; changer: Changer; retirer: (cle: string) => void }) {
  const id = React.useId(), manque = manqueLigne(l), compte = l.traitement === "stock", ecart = memeJour && l.compte !== null && l.releve !== null ? Math.round((l.compte - l.releve) * 1000) / 1000 : 0
  const [quantite, setQuantite] = React.useState(l.compte === null ? "" : enTexte(l.compte)), [cout, setCout] = React.useState(l.cout === null ? "" : enTexte(l.cout))
  // Une ligne sans rien à saisir reste repliée : une ferme en a vite cent. Une ligne ouverte le reste une fois complétée.
  const [ouvert, setOuvert] = React.useState(!!manque)
  if (manque && !ouvert) setOuvert(true)
  // « Reprendre » change la quantité depuis l'extérieur du champ.
  React.useEffect(() => { setQuantite((t) => (nombre(t) === l.compte ? t : l.compte === null ? "" : enTexte(l.compte))) }, [l.compte])
  return (
    <li className="space-y-2 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><p className="break-words font-medium">{l.nom}</p><p className="text-sm text-muted-foreground">{MODULE_COMPTA_LABELS[l.atelier]}{l.releve !== null && ` · Gleba : ${formatNombre(l.releve, 3)} ${l.unite}`}{ecart !== 0 && `, écart ${ecart > 0 ? "+" : "−"}${formatNombre(Math.abs(ecart), 3)}`}</p></div>
        <p className="shrink-0 font-medium tabular-nums">{compte ? montantEn(valeurLigne(l) / 100, devise) : TRAITEMENTS[l.traitement]}</p>
      </div>
      {!ouvert && (
        <p className="flex flex-wrap items-baseline gap-x-4 text-sm text-muted-foreground">
          <span className="min-w-0 break-words">{compte ? `${formatNombre(l.compte ?? 0, 3)} ${l.unite} à ${coutUnitaireEn(l.cout ?? 0, devise)}. ${l.note || METHODES_COUT[l.methode].libelle}` : l.note}</span>
          {peutEcrire && <button type="button" className="py-2 text-primary underline underline-offset-2 sm:py-0.5" aria-label={`Modifier ${l.nom}`} onClick={() => setOuvert(true)}>Modifier</button>}
        </p>
      )}
      {ouvert && <fieldset disabled={!peutEcrire} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <legend className="sr-only">{l.nom}</legend>
        <div className="col-span-2 sm:col-span-1"><Label htmlFor={`${id}-t`}>Traitement</Label><SelectNatif id={`${id}-t`} value={l.traitement} onChange={(e) => changer(l.cle, { traitement: e.target.value as Traitement, note: l.famille === "animaux" && e.target.value === "durable" && !l.note ? NOTES_GLEBA.reproducteurs : l.note })}>{traitementsDe(l).map((t) => <option key={t} value={t} disabled={t === "a_choisir"}>{TRAITEMENTS[t]}</option>)}</SelectNatif></div>
        {compte && <>
          <div><Label htmlFor={`${id}-q`}>Compté{l.unite && `, ${l.unite}`}</Label><ChampDecimal id={`${id}-q`} value={quantite} onValeur={(v) => { setQuantite(v); changer(l.cle, { compte: nombre(v) }) }} /></div>
          <div><Label htmlFor={`${id}-c`}>Coût unitaire</Label><ChampDecimal id={`${id}-c`} value={cout} onValeur={(v) => { setCout(v); changer(l.cle, { cout: nombre(v), accepte: true, ...(METHODES_COUT[l.methode].estime && { methode: "autre" as const }) }) }} /></div>
          <div className="col-span-2 sm:col-span-1"><Label htmlFor={`${id}-m`}>D’où vient ce coût</Label><SelectNatif id={`${id}-m`} value={l.methode} onChange={(e) => changer(l.cle, { methode: e.target.value as MethodeCout })}>{Object.entries(METHODES_COUT).map(([cle, m]) => <option key={cle} value={cle}>{m.libelle}</option>)}</SelectNatif></div>
        </>}
        {(l.methode === "autre" || !compte || l.note) && l.traitement !== "a_choisir" && <div className="col-span-2 sm:col-span-4"><Label htmlFor={`${id}-n`}>{compte && l.methode === "autre" ? "Comment vous l’avez calculé" : "Note"}</Label><Input id={`${id}-n`} maxLength={500} value={l.note} onChange={(e) => changer(l.cle, { note: e.target.value })} /></div>}
      </fieldset>}
      {(manque || l.cle.startsWith("libre:")) && (
        <p className="flex flex-wrap items-center gap-x-4 text-sm">
          {manque && <span className="text-amber-800">{manque}</span>}
          {peutEcrire && compte && l.compte === null && l.releve !== null && <button type="button" className="py-2 text-primary underline underline-offset-2 sm:py-0.5" aria-label={`Reprendre ${formatNombre(l.releve, 3)} ${l.unite}, ${l.nom}`} onClick={() => changer(l.cle, { compte: l.releve })}>Reprendre {formatNombre(l.releve, 3)}</button>}
          {peutEcrire && compte && !!l.compte && l.cout !== null && METHODES_COUT[l.methode].estime && !l.accepte && <button type="button" className="py-2 text-primary underline underline-offset-2 sm:py-0.5" aria-label={`Accepter l’estimation, ${l.nom}`} onClick={() => changer(l.cle, { accepte: true })}>Accepter</button>}
          {peutEcrire && l.cle.startsWith("libre:") && <button type="button" className="py-2 text-primary underline underline-offset-2 sm:py-0.5" aria-label={`Retirer ${l.nom}`} onClick={() => retirer(l.cle)}>Retirer</button>}
        </p>
      )}
    </li>
  )
})

function Ajout({ onAjout }: { onAjout: (l: LigneInventaire) => void }) {
  const id = React.useId(), [erreur, setErreur] = React.useState<string | null>(null)
  const [f, setF] = React.useState({ nom: "", famille: "approvisionnement" as FamilleStock, atelier: "autre" as ModuleCompta, quantite: "1", unite: "", cout: "", note: "" })
  const x = (v: Partial<typeof f>) => setF((a) => ({ ...a, ...v }))
  const ajouter = () => {
    const compte = nombre(f.quantite), cout = nombre(f.cout)
    if (!f.nom.trim()) return setErreur("Donnez un nom à cet article.")
    if (compte === null || compte < 0) return setErreur("Indiquez la quantité.")
    if (cout === null || cout < 0) return setErreur("Indiquez le coût unitaire.")
    if (f.note.trim().length < 3) return setErreur("Dites d’où vient ce coût : une facture, votre comptable…")
    onAjout({ cle: `libre:${crypto.randomUUID()}`, categorie: "Ajouts", famille: f.famille, atelier: f.atelier, nom: f.nom.trim(), unite: f.unite.trim(), releve: null, compte, cout, methode: "autre", accepte: true, traitement: "stock", note: f.note.trim() })
  }
  return (
    <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
      <DialogHeader><DialogTitle>Ajouter un article</DialogTitle><DialogDescription>Ce que Gleba ne suit pas : emballages, gazole, bocaux. Ou un article épuisé depuis. Pour un total donné par votre comptable, mettez une quantité de 1.</DialogDescription></DialogHeader>
      <form onChange={() => setErreur(null)} noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); ajouter() }}>
        <Champ id={`${id}-nom`} label="Article"><Input id={`${id}-nom`} required maxLength={300} value={f.nom} onChange={(e) => x({ nom: e.target.value })} /></Champ>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2 sm:col-span-1"><Champ id={`${id}-f`} label="Nature"><SelectNatif id={`${id}-f`} value={f.famille} onChange={(e) => x({ famille: e.target.value as FamilleStock })}>{Object.entries(FAMILLES_STOCK).map(([cle, v]) => <option key={cle} value={cle}>{v.libelle}</option>)}</SelectNatif></Champ></div>
          <div className="col-span-2 sm:col-span-1"><Champ id={`${id}-a`} label="Atelier"><SelectNatif id={`${id}-a`} value={f.atelier} onChange={(e) => x({ atelier: e.target.value as ModuleCompta })}>{MODULES_COMPTA.map((m) => <option key={m} value={m}>{MODULE_COMPTA_LABELS[m]}</option>)}</SelectNatif></Champ></div>
          <Champ id={`${id}-q`} label="Quantité"><ChampDecimal id={`${id}-q`} value={f.quantite} onValeur={(v) => x({ quantite: v })} /></Champ>
          <Champ id={`${id}-u`} label="Unité"><Input id={`${id}-u`} maxLength={40} placeholder="kg, litres…" value={f.unite} onChange={(e) => x({ unite: e.target.value })} /></Champ>
        </div>
        <Champ id={`${id}-c`} label="Coût unitaire"><ChampDecimal id={`${id}-c`} value={f.cout} onValeur={(v) => x({ cout: v })} /></Champ>
        <Champ id={`${id}-n`} label="D’où vient ce coût"><Input id={`${id}-n`} maxLength={500} value={f.note} onChange={(e) => x({ note: e.target.value })} /></Champ>
        <Refus message={erreur} />
        <DialogFooter><Button type="submit">Ajouter</Button></DialogFooter>
      </form>
    </DialogContent>
  )
}

function Variation({ c, depuis, devise }: { c: ComparaisonStocks; depuis: string; devise: string }) {
  const m = (centimes: number) => montantEn(centimes / 100, devise), signe = (centimes: number) => `${centimes > 0 ? "+" : centimes < 0 ? "−" : ""}${m(Math.abs(centimes))}`
  const affichage = useAffichageProgressif(c.causes, "causes")
  return (
    <Card>
      <CardHeader className="pb-1"><CardTitle className="text-lg">Variation depuis le {jourAffiche(depuis)}</CardTitle><CardDescription>{m(c.ouverture)} à l’ouverture, {m(c.cloture)} à la clôture : {signe(c.variation)}. Le bilan et l’export comptable la reprennent.</CardDescription></CardHeader>
      <CardContent className="space-y-3">
        {c.groupes.length > 0 && <Table>
          <TableHeader><TableRow><TableHead>Atelier</TableHead><TableHead className="hidden text-right sm:table-cell">Ouverture</TableHead><TableHead className="hidden text-right sm:table-cell">Clôture</TableHead><TableHead className="text-right">Variation</TableHead></TableRow></TableHeader>
          <TableBody>{c.groupes.map((g) => <TableRow key={`${g.atelier}|${g.famille}`}><TableCell>{MODULE_COMPTA_LABELS[g.atelier]}<span className="block text-sm text-muted-foreground">{FAMILLES_STOCK[g.famille].libelle}</span></TableCell><TableCell className="hidden text-right tabular-nums sm:table-cell">{m(g.ouverture)}</TableCell><TableCell className="hidden text-right tabular-nums sm:table-cell">{m(g.cloture)}</TableCell><TableCell className="text-right font-medium tabular-nums">{signe(g.variation)}</TableCell></TableRow>)}</TableBody>
        </Table>}
        {c.causes.length > 0 && <details className="text-sm"><summary className="cursor-pointer py-2 text-primary">Ce qui a changé</summary><ul className="divide-y">{affichage.visibles.map((x, i) => <li key={i} className="flex justify-between gap-3 py-2"><span className="min-w-0 break-words">{x.nom}<span className="block text-muted-foreground">{x.cout === 0 ? "Quantité" : x.quantite === 0 ? "Coût" : `Quantité ${signe(x.quantite)}, coût ${signe(x.cout)}`}</span></span><span className="shrink-0 tabular-nums">{signe(x.variation)}</span></li>)}</ul><AfficherPlus {...affichage} nom="articles" /></details>}
      </CardContent>
    </Card>
  )
}

function Fige({ i }: { i: FicheInventaire }) {
  const [corriger, setCorriger] = React.useState(false), peutEcrire = usePeutEcrire()
  const comptees = i.contenu.filter((l) => valeurLigne(l) !== 0 || (l.traitement === "stock" && !!l.compte)), hors = i.contenu.filter((l) => l.traitement !== "stock")
  const affichage = useAffichageProgressif(comptees, "comptees"), nommer = (l: LigneInventaire) => `${l.nom}, ${TRAITEMENTS[l.traitement].toLowerCase()}`
  return (
    <>
      <Entete i={i}><p className="text-sm text-muted-foreground">{i.statut === "remplace" ? `Édition ${i.edition}, remplacée le ${jourAffiche(i.remplaceLe)}. Elle ne compte plus.` : `Validé le ${jourAffiche(i.valideLe)}${i.validePar ? ` par ${i.validePar}` : ""}.`}</p></Entete>
      <p className="text-3xl font-bold tabular-nums">{montantEn(i.valeur, i.devise)}</p>
      <div className="flex flex-wrap gap-2"><Button asChild variant="outline"><a href={`/api/comptabilite/inventaires/${i.id}?format=csv`}>Télécharger le tableau</a></Button>{peutEcrire && i.statut === "valide" && <Button variant="outline" onClick={() => setCorriger(true)}>Corriger</Button>}</div>
      {i.comparaison && i.precedent ? <Variation c={i.comparaison} depuis={i.precedent.date} devise={i.devise} /> : i.statut === "valide" && <p className="text-sm">Premier inventaire : il sert de stock d’ouverture au suivant, sans variation. Pour expliquer celle de cette année, <Link href="/comptabilite/inventaires" className="text-primary underline">notez aussi le stock d’avant</Link>.</p>}
      <Card>
        <CardHeader className="pb-1"><CardTitle className="text-lg">Articles comptés</CardTitle></CardHeader>
        <CardContent>
          {comptees.length === 0 && <p className="text-sm text-muted-foreground">Aucun stock ce jour-là.</p>}
          <ul className="divide-y">{affichage.visibles.map((l) => <li key={l.cle} className="flex items-start justify-between gap-3 py-2"><div className="min-w-0"><p className="break-words">{l.nom}</p><p className="break-words text-sm text-muted-foreground">{formatNombre(l.compte ?? 0, 3)} {l.unite} à {coutUnitaireEn(l.cout ?? 0, i.devise)}, {METHODES_COUT[l.methode].libelle.toLowerCase()}{l.note && ` · ${l.note}`}</p></div><p className="shrink-0 tabular-nums">{montantEn(valeurLigne(l) / 100, i.devise)}</p></li>)}</ul>
          <AfficherPlus {...affichage} nom="articles" />
          {hors.length > 0 && <details className="text-sm"><summary className="cursor-pointer py-2 text-primary">Hors stock ({hors.length})</summary><ul className="space-y-1 text-muted-foreground">{hors.map((l) => <li key={l.cle}>{nommer(l)}{l.note && ` : ${l.note}`}</li>)}</ul></details>}
        </CardContent>
      </Card>
      {i.notes && <p className="whitespace-pre-wrap break-words text-sm">{i.notes}</p>}
      <Dialog open={corriger} onOpenChange={setCorriger}>{corriger && <Correction i={i} />}</Dialog>
    </>
  )
}

function Correction({ i }: { i: FicheInventaire }) {
  const id = React.useId(), routeur = useRouter(), { erreur, setErreur, envoi, envoyer } = useEnvoi(), [motif, setMotif] = React.useState("")
  const commencer = () => {
    if (motif.trim().length < 3) return setErreur("Indiquez pourquoi, en quelques mots.")
    void envoyer(async () => {
      const r = await fetch(`/api/comptabilite/inventaires/${i.id}/correction`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ motif }) }), lu = await r.json().catch(() => null)
      if (!r.ok || !lu?.data?.id) throw new Error(lu?.error || "L’enregistrement a été refusé.")
      routeur.push(`/comptabilite/inventaires/${lu.data.id}`)
    })
  }
  return (
    <DialogContent className="max-w-md">
      <DialogHeader><DialogTitle>Corriger cet inventaire</DialogTitle><DialogDescription>Une nouvelle édition reprend celle-ci. L’actuelle compte jusqu’à ce que vous validiez la nouvelle, puis reste lisible.</DialogDescription></DialogHeader>
      <form onChange={() => setErreur(null)} noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); commencer() }}>
        <Champ id={`${id}-motif`} label="Pourquoi"><Input id={`${id}-motif`} required maxLength={500} value={motif} onChange={(e) => setMotif(e.target.value)} /></Champ>
        <Refus message={erreur} />
        <DialogFooter><Button type="submit" disabled={envoi}>{envoi ? "Préparation…" : "Commencer la correction"}</Button></DialogFooter>
      </form>
    </DialogContent>
  )
}
