"use client"

import { useDevise } from "@/hooks/use-devise"
import { formatNombre, formatMontantDevise } from "@/lib/format-utils"

import * as React from "react"
import Link from "next/link"
import { ArrowLeft, AlertTriangle, CheckCircle2 } from "lucide-react"
import { AppHeader } from "@/components/shell/AppHeader"
import { ZoneSaisie } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { jourCivilStocke, jourAffiche } from "@/lib/jour-civil"
import { anneeAMemoriser, lireAnneeMemorisee } from "@/lib/annee-memorisee"
import { getAvailableYears } from "@/components/year-selector"
import { resolveDashboardYear } from "@/lib/dashboard-year"
import { updateDashboardSearchParams } from "@/lib/dashboard-navigation"

type Atelier = { code: string; libelle: string; effectif: number; couts: { total: number }; revenus: { total: number }; marge: number; production: { oeufs: number; litresLivres: number; kgCarcasse: number; kgMiel?: number }; metriques: { coutParOeuf: number | null; coutParKgCarcasse: number | null; coutParLitre: number | null; coutParKgMiel?: number | null } }
type Rapprochement = { mois: number; litresLivres: number; litresPayes: number; ecartLitres: number; montantHT: number; statut: string }
type Analyse = { ateliers: Atelier[]; rapprochementLait: Rapprochement[]; stats: { totalCouts: number; totalRevenus: number; margeGlobale: number }; methode: Record<string, string> }
type Administration = { contrats: { id: string; client: string; production: string; dateDebut: string; dateFin: string | null; prix: string | null; notes: string | null; actif: boolean }[]; echeances: { id: string; libelle: string; categorie: string; dateEcheance: string; statut: string }[] }
const coutUnitaire = (atelier: Atelier, formatUnitaire: (value: number) => string) => {
  const { coutParOeuf, coutParKgCarcasse, coutParLitre, coutParKgMiel } = atelier.metriques
  const parts: string[] = []
  if (coutParOeuf != null) parts.push(`${formatUnitaire(coutParOeuf)} / œuf`)
  if (coutParKgCarcasse != null) parts.push(`${formatUnitaire(coutParKgCarcasse)} / kg carcasse`)
  if (coutParLitre != null) parts.push(`${formatUnitaire(coutParLitre)} / L`)
  // QA cmswxw80j — l'atelier apicole affichait « — » malgré une récolte de miel
  // et des coûts réels : sa production n'entrait dans aucun dénominateur.
  if (coutParKgMiel != null) parts.push(`${formatUnitaire(coutParKgMiel)} / kg de miel`)
  return parts.length ? parts.join(" · ") : "—"
}
const jourFr = (date: string) => (jourCivilStocke(date) ?? '').split('-').reverse().join('/')
/** Année choisie en tête du module d'élevage, dans le navigateur. */
const CLE_ANNEE_ELEVAGE = "gleba_elevage_year"
const mois = ["Jan.", "Fév.", "Mars", "Avr.", "Mai", "Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov.", "Déc."]

export default function EconomieElevagePage() {
  const devise = useDevise()
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  // Garder les millièmes EUR pour les coûts unitaires très faibles.
  const formatUnitaire = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise, 3)
  const [annee, setAnnee] = React.useState(new Date().getFullYear())
  const [analyse, setAnalyse] = React.useState<Analyse | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [admin, setAdmin] = React.useState<Administration>({ contrats: [], echeances: [] })
  const [echeance, setEcheance] = React.useState({ libelle: "", categorie: "PAC", dateEcheance: "" })
  const [contrat, setContrat] = React.useState({ client: "", production: "", dateDebut: "", dateFin: "", prix: "" })
  // Lecture à part de l'enregistrement : une liste qu'on n'a pas pu relire ne
  // dit pas que la saisie s'est perdue (l'échéance était créée deux fois).
  const [listeNonRelue, setListeNonRelue] = React.useState(false)
  const refreshAdmin = React.useCallback(async () => {
    try {
      const r = await fetch('/api/elevage/administration')
      if (!r.ok) throw new Error()
      setAdmin((await r.json()).data)
      setListeNonRelue(false)
    } catch { setListeNonRelue(true) }
  }, [])
  React.useEffect(() => { void refreshAdmin() }, [refreshAdmin])
  // L'année du module d'élevage vaut aussi ici, et celle d'un lien l'emporte :
  // sous un en-tête réglé sur l'an dernier, la page ouvrait les marges de l'année.
  const [anneeLue, setAnneeLue] = React.useState(false)
  React.useEffect(() => {
    let memoire: string | null = null
    try { memoire = lireAnneeMemorisee(localStorage.getItem(CLE_ANNEE_ELEVAGE)) } catch { /* stockage indisponible : année en cours */ }
    setAnnee(resolveDashboardYear({
      queryValue: new URLSearchParams(window.location.search).get("annee"),
      storedValue: memoire,
      fallbackYear: new Date().getFullYear(),
      allowedYears: getAvailableYears(),
    }))
    setAnneeLue(true)
  }, [])
  const changerAnnee = (valeur: number) => {
    setAnnee(valeur)
    if (!getAvailableYears().includes(valeur)) return
    try { localStorage.setItem(CLE_ANNEE_ELEVAGE, anneeAMemoriser(valeur)) } catch { /* stockage indisponible */ }
    const params = new URLSearchParams(window.location.search)
    params.set("annee", String(valeur))
    updateDashboardSearchParams(params, "replace")
  }
  React.useEffect(() => {
    if (!anneeLue) return
    const controller = new AbortController()
    setLoading(true)
    setErreurAdmin(erreur => (erreur?.entity === 'analyse' ? null : erreur))
    fetch(`/api/elevage/analyse-couts?annee=${annee}`, { signal: controller.signal })
      .then(async r => {
        const lu = await r.json().catch(() => null)
        if (!r.ok) throw new Error(lu?.error || "Chargement impossible")
        return lu
      })
      .then(lu => { if (!controller.signal.aborted) setAnalyse(lu) })
      // Une année refusée n'affiche plus les chiffres du dernier exercice
      // consulté sous l'année saisie (équipe debug, D246).
      .catch(e => {
        if (controller.signal.aborted) return
        setAnalyse(null)
        setErreurAdmin({ entity: 'analyse', message: e instanceof Error ? e.message : "Chargement impossible" })
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [annee, anneeLue])
  // Un refus s'affiche et laisse la saisie en place : il était avalé et le
  // formulaire vidé (D174). Un seul envoi à la fois : un double clic créait
  // deux fois la même échéance (D175).
  const [erreurAdmin, setErreurAdmin] = React.useState<{ entity: string; message: string } | null>(null)
  const [envoi, setEnvoi] = React.useState<null | 'echeance' | 'contrat'>(null)
  const envoiEnCours = React.useRef(false)
  const createAdmin = async (body: { entity: 'echeance' | 'contrat' } & Record<string, unknown>): Promise<boolean> => {
    if (envoiEnCours.current) return false
    envoiEnCours.current = true
    setEnvoi(body.entity)
    setErreurAdmin(null)
    try {
      let response: Response
      try {
        response = await fetch('/api/elevage/administration', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      } catch {
        // Réponse perdue : enregistré ou non, seule la liste relue le dit.
        await refreshAdmin()
        setErreurAdmin({ entity: body.entity, message: "La réponse n'est pas arrivée. Regardez si la ligne figure dans la liste avant de recommencer." })
        return false
      }
      if (!response.ok) {
        const refus = await response.json().catch(() => null)
        const champ = refus?.details?.fieldErrors ? (Object.values(refus.details.fieldErrors).flat()[0] as string | undefined) : undefined
        setErreurAdmin({ entity: body.entity, message: String(champ || refus?.error || "L'enregistrement a été refusé.") })
        return false
      }
      await refreshAdmin()
      return true
    } finally {
      envoiEnCours.current = false
      setEnvoi(null)
    }
  }

  return <div className="min-h-screen bg-slate-50">
    <AppHeader current="elevage" />
    <main className="mx-auto max-w-7xl p-4 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold">Économie de l’élevage</h1><p className="text-sm text-muted-foreground">Marges par atelier et contrôle de la paie du lait.</p></div>
        <div className="flex gap-2"><ChampNombre entier aria-label="Année" className="w-24" value={annee} onChange={e => changerAnnee(Number(e.target.value))} /><Button asChild variant="outline"><Link href="/elevage"><ArrowLeft className="h-4 w-4 mr-1" />Retour</Link></Button></div>
      </div>
      {erreurAdmin?.entity === 'analyse' ? <Card role="alert"><CardContent className="p-8 text-center text-red-700">Année {annee} : {erreurAdmin.message}</CardContent></Card> : loading || !analyse ? <Card><CardContent className="p-8 text-center">Calcul en cours…</CardContent></Card> : <>
        <div className="grid gap-3 sm:grid-cols-3">
          <Card><CardHeader><CardTitle className="text-sm">Coûts</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{formatMontant(analyse.stats.totalCouts)}</CardContent></Card>
          <Card><CardHeader><CardTitle className="text-sm">Revenus</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{formatMontant(analyse.stats.totalRevenus)}</CardContent></Card>
          <Card><CardHeader><CardTitle className="text-sm">Marge</CardTitle></CardHeader><CardContent className={`text-2xl font-bold ${analyse.stats.margeGlobale < 0 ? "text-red-600" : "text-emerald-700"}`}>{formatMontant(analyse.stats.margeGlobale)}</CardContent></Card>
        </div>
        <Card><CardHeader><CardTitle>Ateliers</CardTitle></CardHeader><CardContent className="p-0"><Table><TableHeader><TableRow><TableHead>Atelier</TableHead><TableHead className="text-right">Effectif</TableHead><TableHead className="text-right">Coûts</TableHead><TableHead className="text-right">Revenus</TableHead><TableHead className="text-right">Marge</TableHead><TableHead className="text-right">Coût unitaire</TableHead></TableRow></TableHeader><TableBody>{analyse.ateliers.map(a => <TableRow key={a.code}><TableCell className="font-medium">{a.libelle}</TableCell><TableCell className="text-right">{a.effectif || "—"}</TableCell><TableCell className="text-right">{formatMontant(a.couts.total)}</TableCell><TableCell className="text-right">{formatMontant(a.revenus.total)}</TableCell><TableCell className={`text-right font-semibold ${a.marge < 0 ? "text-red-600" : "text-emerald-700"}`}>{formatMontant(a.marge)}</TableCell><TableCell className="text-right whitespace-nowrap text-sm text-muted-foreground">{coutUnitaire(a, formatUnitaire)}</TableCell></TableRow>)}</TableBody></Table></CardContent></Card>
        <Card><CardHeader><CardTitle>Rapprochement livraisons / paies du lait</CardTitle></CardHeader><CardContent className="p-0"><Table><TableHeader><TableRow><TableHead>Mois</TableHead><TableHead className="text-right">Livré</TableHead><TableHead className="text-right">Payé</TableHead><TableHead className="text-right">Écart</TableHead><TableHead className="text-right">Montant HT</TableHead><TableHead>Contrôle</TableHead></TableRow></TableHeader><TableBody>{analyse.rapprochementLait.filter(r => r.litresLivres || r.litresPayes).map(r => <TableRow key={r.mois}><TableCell>{mois[r.mois - 1]}</TableCell><TableCell className="text-right">{formatNombre(r.litresLivres, 3)} L</TableCell><TableCell className="text-right">{formatNombre(r.litresPayes, 3)} L</TableCell><TableCell className="text-right">{formatNombre(r.ecartLitres, 3)} L</TableCell><TableCell className="text-right">{formatMontant(r.montantHT)}</TableCell><TableCell>{r.statut === "ok" ? <span className="text-emerald-700 flex gap-1"><CheckCircle2 className="h-4 w-4" />OK</span> : <span className="text-amber-700 flex gap-1"><AlertTriangle className="h-4 w-4" />À vérifier</span>}</TableCell></TableRow>)}</TableBody></Table></CardContent></Card>
        <Card><CardHeader><CardTitle>Méthode de calcul</CardTitle></CardHeader><CardContent className="space-y-1 text-sm text-muted-foreground">{Object.values(analyse.methode).map(text => <p key={text}>• {text}</p>)}</CardContent></Card>
        <ZoneSaisie espace="space-y-4">
        {listeNonRelue && <p role="alert" className="flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Les échéances et les contrats n’ont pas pu être relus. Ce qui a été enregistré l’est : ne le saisissez pas une seconde fois.<Button type="button" variant="outline" size="sm" onClick={() => void refreshAdmin()}>Réessayer</Button></p>}
        <div className="grid gap-4 lg:grid-cols-2">
          <Card><CardHeader><CardTitle>Échéances et aides</CardTitle></CardHeader><CardContent className="space-y-3">
            <form className="grid gap-2 sm:grid-cols-4" onSubmit={async e => { e.preventDefault(); if (await createAdmin({ entity: 'echeance', ...echeance })) setEcheance({ libelle: '', categorie: 'PAC', dateEcheance: '' }) }}>
              <Input required maxLength={200} aria-label="Libellé (200 caractères au maximum)" placeholder="Libellé" value={echeance.libelle} onChange={e => setEcheance(v => ({ ...v, libelle: e.target.value }))} />
              <select aria-label="Catégorie" className="h-10 rounded-md border bg-white px-2" value={echeance.categorie} onChange={e => setEcheance(v => ({ ...v, categorie: e.target.value }))}><option>PAC</option><option>IDENTIFICATION</option><option>SANITAIRE</option><option>ASSURANCE</option><option>AUTRE</option></select>
              <Input required aria-label="Date de l’échéance" type="date" value={echeance.dateEcheance} onChange={e => setEcheance(v => ({ ...v, dateEcheance: e.target.value }))} />
              <Button type="submit" disabled={envoi !== null}>{envoi === 'echeance' ? 'Ajout…' : 'Ajouter'}</Button>
            </form>
            {erreurAdmin?.entity === 'echeance' && <p role="alert" className="text-sm text-red-700">{erreurAdmin.message}</p>}
            {admin.echeances.map(item => <div key={item.id} className="flex justify-between border-t pt-2 text-sm"><span>{item.categorie} · {item.libelle}</span><span>{jourAffiche(item.dateEcheance)}</span></div>)}
          </CardContent></Card>
          <Card><CardHeader><CardTitle>Contrats commerciaux</CardTitle></CardHeader><CardContent className="space-y-3">
            <form className="grid gap-2 sm:grid-cols-2" onSubmit={async e => { e.preventDefault(); if (await createAdmin({ entity: 'contrat', ...contrat, dateFin: contrat.dateFin || null })) setContrat({ client: '', production: '', dateDebut: '', dateFin: '', prix: '' }) }}>
              <Input required aria-label="Client ou collecteur" placeholder="Client / collecteur" value={contrat.client} onChange={e => setContrat(v => ({ ...v, client: e.target.value }))} />
              <Input required aria-label="Production" placeholder="Production" value={contrat.production} onChange={e => setContrat(v => ({ ...v, production: e.target.value }))} />
              <Input required aria-label="Début" type="date" value={contrat.dateDebut} onChange={e => setContrat(v => ({ ...v, dateDebut: e.target.value }))} />
              <Input aria-label="Fin" type="date" min={contrat.dateDebut || undefined} value={contrat.dateFin} onChange={e => setContrat(v => ({ ...v, dateFin: e.target.value }))} />
              <Input aria-label="Prix ou grille" placeholder="Prix / grille" value={contrat.prix} onChange={e => setContrat(v => ({ ...v, prix: e.target.value }))} />
              <Button type="submit" disabled={envoi !== null}>{envoi === 'contrat' ? 'Ajout…' : 'Ajouter le contrat'}</Button>
            </form>
            {erreurAdmin?.entity === 'contrat' && <p role="alert" className="text-sm text-red-700">{erreurAdmin.message}</p>}
            {admin.contrats.map(item => <div key={item.id} className="space-y-0.5 border-t pt-2 text-sm">
              <div className="flex flex-wrap justify-between gap-x-3"><span className="font-medium">{item.client} · {item.production}</span><span>{item.dateFin ? `du ${jourFr(item.dateDebut)} au ${jourFr(item.dateFin)}` : `depuis le ${jourFr(item.dateDebut)}, sans échéance`}</span></div>
              <p className="whitespace-pre-line break-words text-muted-foreground">Prix : {item.prix || 'non renseigné'}</p>
              {item.notes && <p className="whitespace-pre-line break-words text-muted-foreground">{item.notes}</p>}
            </div>)}
          </CardContent></Card>
        </div>
        </ZoneSaisie>
      </>}
    </main>
  </div>
}
