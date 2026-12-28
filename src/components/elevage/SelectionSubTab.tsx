"use client"

/**
 * Sélection (Phase 1 — filière compagnie/équin) :
 *  - Compatibilité d'accouplement (COI) : détection d'ancêtres communs entre
 *    deux reproducteurs via /api/elevage/consanguinite.
 *  - Tests santé / génétiques par animal (dysplasie A-E, coude 0-3, panels ADN,
 *    ADN de filiation ISAG…), via /api/elevage/tests-sante.
 * Le pedigree complet reste accessible depuis la fiche de l'animal.
 */

import { saisieInvalide } from "@/lib/saisie/saisies-invalides"
import type { ReponseConsanguinite } from "@/lib/reproduction"
import * as React from "react"
import { ouvrirApercu } from "@/lib/apercu-document"
import Link from "next/link"
import { Dna, HeartPulse, Plus, Trash2, ExternalLink } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { refusDansDialogue, useVersionFiche } from "@/hooks/use-version-fiche"
import { AnimalCombobox } from "./AnimalCombobox"
import { confirmDialog } from "@/lib/global-dialog"
import { useFiliereSelection, filiereMatch } from "@/lib/elevage/filiere-context"
import { type Filiere } from "@/lib/elevage/filiere"
import { peuventSeReproduire } from "@/lib/elevage/espece-base"
import { choixValable } from "@/lib/saisie/choix-valable"
import { lireJson } from "@/hooks/use-chargement"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { lignesDe, lireListesDeChoix, useListesDeChoix } from "@/hooks/use-listes-de-choix"
import { ListesNonLues } from "@/components/ui/listes-non-lues"
import type { TypeTestSante } from "@/lib/elevage/tests-sante"
import { usePeutEcrire, ZoneSaisie } from "@/components/exploitation/ZoneSaisie"
import { jourCivilStocke, jourAffiche } from "@/lib/jour-civil"

type Animal = { id: number; nom: string | null; identifiant: string | null; sexe: string | null; race: string | null; especeAnimale?: { id: string; nom?: string | null; filiere: string | null } | null }
type TestSante = { id: string; animalId: number; type: string; resultat: string | null; laboratoire: string | null; reference: string | null; date: string | null; notes: string | null }

type TestType = { v: TypeTestSante; label: string; hint: string }

// Catalogues de tests par filière : le chien/chat, le cheval et les NAC n'ont
// pas les mêmes examens de sélection (feedback Guillaume 2026-07-25).
const TESTS_COMPAGNIE: TestType[] = [
  { v: "dysplasie_hanche", label: "Dysplasie hanche", hint: "A / B / C / D / E" },
  { v: "dysplasie_coude", label: "Dysplasie coude", hint: "0 / SL / 1 / 2 / 3" },
  { v: "oeil", label: "Tares oculaires", hint: "indemne / atteint (APR, AOC…)" },
  { v: "adn_maladie", label: "Panel ADN (maladie)", hint: "indemne / porteur / atteint" },
  { v: "adn_filiation", label: "ADN de filiation (ISAG)", hint: "conforme / n° carte" },
  { v: "autre", label: "Autre", hint: "" },
]
const TESTS_EQUIN: TestType[] = [
  { v: "radio_osteochondrose", label: "Radios (ostéochondrose)", hint: "indemne / OCD / kyste…" },
  { v: "adn_maladie", label: "Panel ADN (SCID, PSSM1, HYPP…)", hint: "indemne / porteur / atteint" },
  { v: "adn_filiation", label: "ADN / filiation (SNP)", hint: "conforme / n° carte" },
  { v: "aie", label: "Anémie infectieuse (Coggins)", hint: "négatif / positif" },
  { v: "autre", label: "Autre", hint: "" },
]
const TESTS_NAC: TestType[] = [
  { v: "adn_maladie", label: "Test génétique", hint: "indemne / porteur / atteint" },
  { v: "bilan_sante", label: "Bilan santé vétérinaire", hint: "RAS / anomalie" },
  { v: "autre", label: "Autre", hint: "" },
]
const ALL_TESTS: TestType[] = [...TESTS_COMPAGNIE, ...TESTS_EQUIN, ...TESTS_NAC]
const typeLabel = (v: string) => ALL_TESTS.find((t) => t.v === v)?.label ?? v

const EMPTY_TEST = { animalId: "", type: "dysplasie_hanche", resultat: "", laboratoire: "", reference: "", date: "", notes: "" }
const COTATION_LABEL: Record<number, string> = { 1: "Confirmé", 2: "Reconnu", 3: "Sélectionné", 4: "Recommandé", 5: "Élite B", 6: "Élite A" }
const EMPTY_PED = { numeroLof: "", cotation: "", confirmationLof: false, dateConfirmation: "", titres: "" }

type SelConfig = {
  testTypes: TestType[]
  testsDescription: string
  registreLabel: string
  showCotation: boolean
  confirmationLabel: string
  titresLabel: string
  titresPlaceholder: string
  pedigreeTitle: string
}
function selConfig(filiere: Filiere): SelConfig {
  if (filiere === "equin") return {
    testTypes: TESTS_EQUIN,
    testsDescription: "Radios (ostéochondrose), panels ADN équins (SCID, PSSM1, HYPP…), filiation, anémie infectieuse. Le pedigree complet est sur la fiche.",
    registreLabel: "N° SIRE / UELN",
    showCotation: false,
    confirmationLabel: "Inscrit au stud-book",
    titresLabel: "Indices / qualifications",
    titresPlaceholder: "Indice de saut, qualification, résultat de concours…",
    pedigreeTitle: "Papiers & stud-book",
  }
  if (filiere === "nac") return {
    testTypes: TESTS_NAC,
    testsDescription: "Tests génétiques éventuels et bilan santé vétérinaire selon l'espèce. Le pedigree complet est sur la fiche.",
    registreLabel: "N° de registre / élevage",
    showCotation: false,
    confirmationLabel: "Inscrit au registre",
    titresLabel: "Résultats d'exposition",
    titresPlaceholder: "Titre de club, concours…",
    pedigreeTitle: "Pedigree & registre",
  }
  return {
    testTypes: TESTS_COMPAGNIE,
    testsDescription: "Dysplasie (hanche A-E, coude 0-3), tares oculaires, panels ADN, ADN de filiation. Le pedigree complet est sur la fiche de l'animal.",
    registreLabel: "N° LOF / LOOF",
    showCotation: true,
    confirmationLabel: "Confirmé(e)",
    titresLabel: "Titres / résultats d'expo",
    titresPlaceholder: "CACS Paris 2025, Champion de France…",
    pedigreeTitle: "Pedigree & cotation",
  }
}

export function SelectionSubTab() {
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const filiereSel = useFiliereSelection()
  const cfg = selConfig(filiereSel === "equin" ? "equin" : filiereSel === "nac" ? "nac" : "compagnie")
  const [animaux, setAnimaux] = React.useState<Animal[]>([])
  // Scope par filière d'atelier (ne mélange pas cheptel / compagnie / équin / NAC).
  const animauxF = animaux.filter((a) => filiereMatch(filiereSel, a.especeAnimale?.filiere))
  // COI
  const [femelleChoisie, setFemelleId] = React.useState("")
  const [maleChoisi, setMaleId] = React.useState("")
  const femelles = animauxF.filter((a) => a.sexe === "femelle")
  const femelleId = choixValable(femelles, femelleChoisie)
  // Seuls les mâles compatibles avec la femelle choisie sont proposés.
  const femelleSel = femelles.find((a) => String(a.id) === femelleId)
  const males = animauxF.filter((a) => a.sexe === "male" && peuventSeReproduire(femelleSel?.especeAnimale?.id, a.especeAnimale?.id))
  const maleId = choixValable(males, maleChoisi)
  const [coi, setCoi] = React.useState<ReponseConsanguinite | null>(null)
  const [coiLoading, setCoiLoading] = React.useState(false)
  // Tests
  const [animalVu, setTestAnimalId] = React.useState("")
  const testAnimalId = choixValable(animauxF, animalVu)
  const [tests, setTests] = React.useState<TestSante[]>([])
  const [testsNonLus, setTestsNonLus] = React.useState(false)
  const [form, setForm] = React.useState(EMPTY_TEST)
  const animalTest = choixValable(animauxF, form.animalId)
  const [isSubmittingTest, setIsSubmittingTest] = React.useState(false)
  const [ped, setPed] = React.useState(EMPTY_PED)
  // Animal auquel appartient le pedigree affiché. Tant qu'il diffère de
  // l'animal choisi, le formulaire porte encore les valeurs d'un autre : on
  // n'enregistre pas (D80, le n° LOF du premier écrasait celui du second).
  const [pedPour, setPedPour] = React.useState<string | null>(null)
  const [isSavingPed, setIsSavingPed] = React.useState(false)
  const versionPed = useVersionFiche()

  const listes = useListesDeChoix(React.useCallback(() => lireListesDeChoix({
    "animaux": { url: "/api/elevage/animaux?statut=actif", recevoir: (json) => setAnimaux(lignesDe<Animal>(json)) },
  }), []))

  // Numéro de la dernière demande de tests : une réponse plus ancienne (animal
  // précédent) ne remplace pas la liste de l'animal affiché.
  const demandeTests = React.useRef(0)
  const chargerTests = React.useCallback((animalId: string) => {
    const n = ++demandeTests.current
    if (!animalId) { setTests([]); return }
    setTests([])
    setTestsNonLus(false)
    lireJson<{ data?: TestSante[] }>(`/api/elevage/tests-sante?animalId=${animalId}`)
      .then((j) => { if (n === demandeTests.current) setTests(j.data ?? []) })
      .catch(() => { if (n === demandeTests.current) setTestsNonLus(true) })
  }, [])
  React.useEffect(() => { chargerTests(testAnimalId) }, [testAnimalId, chargerTests])
  // Le type de test par défaut dépend de la filière (dysplasie pour un chien,
  // radios pour un cheval…) : on réaligne form.type si l'atelier change.
  React.useEffect(() => {
    setForm((f) => (cfg.testTypes.some((t) => t.v === f.type) ? f : { ...f, type: cfg.testTypes[0].v }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filiereSel])
  React.useEffect(() => {
    let annule = false
    setPed(EMPTY_PED)
    setPedPour(null)
    if (!testAnimalId) return
    fetch(`/api/elevage/pedigree?animalId=${testAnimalId}`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error("pedigree illisible")
        return r.json()
      })
      .then((j) => {
        if (annule) return
        const d = j.data
        // `null` : l'animal n'a pas encore de pedigree (création attendue).
        versionPed.retenir(d ?? null)
        setPed(d ? {
          numeroLof: d.numeroLof ?? "", cotation: d.cotation != null ? String(d.cotation) : "",
          confirmationLof: !!d.confirmationLof, dateConfirmation: jourCivilStocke(d.dateConfirmation) ?? "", titres: d.titres ?? "",
        } : EMPTY_PED)
        setPedPour(testAnimalId)
      })
      // Lecture en échec : `pedPour` reste nul, l'enregistrement reste fermé
      // (un formulaire vide enregistré effacerait le pedigree existant).
      .catch(() => {})
    return () => { annule = true }
  }, [testAnimalId, versionPed])
  // Un résultat de compatibilité ne vaut que pour le couple qui l'a produit :
  // une réponse arrivée après un changement d'animal ne s'affiche plus.
  const demandeCoi = React.useRef(0)
  React.useEffect(() => { demandeCoi.current++; setCoi(null); setCoiLoading(false) }, [femelleId, maleId])

  const lancerCoi = async () => {
    if (!femelleId || !maleId) { toast({ variant: "destructive", title: "Choisissez la femelle et le mâle" }); return }
    const n = ++demandeCoi.current
    setCoiLoading(true); setCoi(null)
    try {
      const r = await fetch(`/api/elevage/consanguinite?femelleId=${femelleId}&maleId=${maleId}&generations=4`)
      const j = await r.json().catch(() => null)
      if (n !== demandeCoi.current) return
      if (!r.ok || !j) { toast({ variant: "destructive", title: "Vérification impossible", description: j?.error ?? "Réessayez dans un instant." }); return }
      setCoi(j)
    } catch {
      if (n === demandeCoi.current) toast({ variant: "destructive", title: "Vérification impossible", description: "Connexion interrompue, réessayez." })
    } finally { if (n === demandeCoi.current) setCoiLoading(false) }
  }

  const ajouterTest = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmittingTest) return
    if (!animalTest || !form.type) { toast({ variant: "destructive", title: "Animal et type requis" }); return }
    setIsSubmittingTest(true)
    try {
      const res = await fetch("/api/elevage/tests-sante", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, animalId: Number(animalTest) }),
      })
      if (!res.ok) { const j = await res.json().catch(() => null); toast({ variant: "destructive", title: "Erreur", description: j?.error }); return }
      toast({ title: "Test enregistré" })
      setForm((f) => ({ ...EMPTY_TEST, animalId: f.animalId, type: f.type }))
      if (animalTest === testAnimalId) chargerTests(testAnimalId)
      else setTestAnimalId(animalTest)
    } finally {
      setIsSubmittingTest(false)
    }
  }

  const supprimerTest = async (t: TestSante) => {
    if (!(await confirmDialog("Supprimer ce test ?"))) return
    const res = await fetch(`/api/elevage/tests-sante?id=${t.id}`, { method: "DELETE" })
    if (res.ok) chargerTests(testAnimalId); else toast({ variant: "destructive", title: "Erreur" })
  }

  const savePed = async () => {
    if (isSavingPed || !pedPour || pedPour !== testAnimalId || saisieInvalide()) return
    setIsSavingPed(true)
    try {
      const res = await fetch("/api/elevage/pedigree", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(versionPed.joindre({ animalId: Number(pedPour), ...ped, cotation: ped.cotation || null })),
      })
      // Pedigree modifié ailleurs : la saisie reste à l'écran, un second envoi l'impose.
      const refusVersion = await refusDansDialogue(res, versionPed)
      if (refusVersion) { toast({ variant: "destructive", title: "Modifié ailleurs", description: refusVersion }); return }
      if (res.ok) {
        // Le panneau reste ouvert : la version enregistrée devient celle retenue.
        versionPed.retenir((await res.json().catch(() => null))?.data)
        toast({ title: "Pedigree & cotation enregistrés" })
      } else {
        const j = await res.json().catch(() => null)
        toast({ variant: "destructive", title: "Pedigree non enregistré", description: j?.error })
      }
    } catch {
      toast({ variant: "destructive", title: "Pedigree non enregistré", description: "Connexion interrompue, réessayez." })
    } finally {
      setIsSavingPed(false)
    }
  }

  const hint = cfg.testTypes.find((t) => t.v === form.type)?.hint

  return (
    <div className="space-y-4">
      <ListesNonLues listes={listes} suite="" />
      {/* COI / compatibilité d'accouplement */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><HeartPulse className="h-5 w-5 text-rose-600" />Compatibilité d’accouplement</CardTitle>
          <CardDescription>Détecte les ancêtres communs entre deux reproducteurs (consanguinité) sur 4 générations, avant de planifier une saillie.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2"><Label>Femelle</Label><AnimalCombobox animaux={femelles} value={femelleId} onChange={setFemelleId} placeholder="N° ou nom…" emptyLabel="Choisir la femelle…" /></div>
            <div className="space-y-2"><Label>Mâle</Label><AnimalCombobox animaux={males} value={maleId} onChange={setMaleId} placeholder="N° ou nom…" emptyLabel="Choisir le mâle…" /></div>
          </div>
          <Button size="sm" onClick={lancerCoi} disabled={coiLoading || !femelleId || !maleId}>{coiLoading ? "Analyse…" : "Vérifier la compatibilité"}</Button>
          {coi && (
            <div className={`rounded-lg border p-3 text-sm ${coi.consanguinite ? "border-amber-300 bg-amber-50 text-amber-900" : "border-emerald-300 bg-emerald-50 text-emerald-800"}`}>
              {coi.consanguinite
                ? <><strong>⚠️ Consanguinité détectée</strong> — {coi.ancetres.length} ancêtre(s) commun(s) : {coi.ancetres.map((a) => a.nom || a.identifiant || `animal n° ${a.id}`).join(", ")}</>
                : <><strong>✓ Aucun ancêtre commun</strong> sur 4 générations.</>}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Tests santé / génétiques */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Dna className="h-5 w-5 text-blue-600" />Tests santé & génétiques</CardTitle>
          <CardDescription>{cfg.testsDescription}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ZoneSaisie espace="space-y-4">
          <form onSubmit={ajouterTest} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 items-end">
            <div className="space-y-1 lg:col-span-2">
              <Label className="text-xs">Animal</Label>
              <AnimalCombobox animaux={animauxF} value={animalTest} onChange={(v) => setForm((f) => ({ ...f, animalId: v }))} placeholder="N° ou nom…" emptyLabel="Choisir…" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Type</Label>
              <Select value={form.type} onValueChange={(v) => setForm((f) => ({ ...f, type: v }))}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>{cfg.testTypes.map((t) => <SelectItem key={t.v} value={t.v}>{t.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1"><Label className="text-xs">Résultat</Label><Input className="h-9" value={form.resultat} onChange={(e) => setForm((f) => ({ ...f, resultat: e.target.value }))} placeholder={hint} /></div>
            <div className="space-y-1"><Label className="text-xs">Labo</Label><Input className="h-9" value={form.laboratoire} onChange={(e) => setForm((f) => ({ ...f, laboratoire: e.target.value }))} /></div>
            <div className="space-y-1"><Label className="text-xs">Date</Label><Input className="h-9" type="date" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} /></div>
            <div className="lg:col-span-6"><Button type="submit" size="sm" disabled={!peutEcrire || isSubmittingTest || !animalTest}><Plus className="h-4 w-4 mr-1" />{isSubmittingTest ? "Enregistrement..." : "Ajouter le test"}</Button></div>
          </form>
          </ZoneSaisie>

          <div className="space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Label className="text-xs text-muted-foreground">Voir les tests de :</Label>
              <div className="w-64"><AnimalCombobox animaux={animauxF} value={testAnimalId} onChange={setTestAnimalId} placeholder="Choisir un animal…" emptyLabel="Choisir un animal…" /></div>
              {testAnimalId && <Link href={`/elevage/animaux/${testAnimalId}`} className="text-xs text-blue-600 inline-flex items-center gap-1 hover:underline"><ExternalLink className="h-3 w-3" />Pedigree / fiche</Link>}
            </div>
            {testAnimalId && (
              testsNonLus ? (
                <EchecChargement message="Les tests de cet animal n’ont pas pu être chargés." onReessayer={() => chargerTests(testAnimalId)} />
              ) : tests.length === 0 ? (
                <p className="text-xs text-muted-foreground">Aucun test enregistré pour cet animal.</p>
              ) : (
                <div className="divide-y border rounded-lg">
                  {tests.map((t) => (
                    <div key={t.id} className="flex items-center gap-2 p-2 text-sm">
                      {/* Au téléphone, le texte passe à la ligne : la corbeille sortait de l'écran. */}
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                        <Badge variant="outline" className="text-xs">{typeLabel(t.type)}</Badge>
                        <span className="font-medium break-words">{t.resultat || "—"}</span>
                        <span className="min-w-0 break-words text-xs text-muted-foreground">{[t.laboratoire, t.reference, t.date ? jourAffiche(t.date) : null].filter(Boolean).join(" · ")}</span>
                      </div>
                      {peutEcrire && <Button variant="ghost" size="sm" className="shrink-0 text-red-600" onClick={() => supprimerTest(t)} aria-label={`Supprimer le test ${typeLabel(t.type)}`}><Trash2 className="h-4 w-4" /></Button>}
                    </div>
                  ))}
                </div>
              )
            )}
            {testAnimalId && (
              <div className="border-t pt-3 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <Label className="text-sm font-medium flex items-center gap-2"><Dna className="h-4 w-4 text-blue-600" />{cfg.pedigreeTitle}</Label>
                  <Button size="sm" variant="outline" onClick={() => ouvrirApercu(`/api/elevage/animaux/${testAnimalId}/pedigree`, cfg.pedigreeTitle)}><ExternalLink className="h-4 w-4 mr-1" />Exporter le pedigree (PDF)</Button>
                </div>
                {/* Champs fermés tant que la fiche n'est pas chargée : sur connexion lente,
                    la réponse remplaçait le numéro en cours de saisie (D188). */}
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end" aria-busy={pedPour !== testAnimalId}>
                  <div className="space-y-1"><Label className="text-xs">{cfg.registreLabel}</Label><Input className="h-9" disabled={!peutEcrire || pedPour !== testAnimalId} value={ped.numeroLof} onChange={(e) => setPed((p) => ({ ...p, numeroLof: e.target.value }))} /></div>
                  {cfg.showCotation && (
                    <div className="space-y-1">
                      <Label className="text-xs">Cotation (1-6)</Label>
                      <Select disabled={!peutEcrire || pedPour !== testAnimalId} value={ped.cotation || "__none__"} onValueChange={(v) => setPed((p) => ({ ...p, cotation: v === "__none__" ? "" : v }))}>
                        <SelectTrigger className="h-9"><SelectValue placeholder="—" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">—</SelectItem>
                          {[1, 2, 3, 4, 5, 6].map((n) => <SelectItem key={n} value={String(n)}>{n} — {COTATION_LABEL[n]}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                  <div className="space-y-1"><Label className="text-xs">Confirmation</Label><label className="flex h-9 items-center gap-2 text-sm"><input type="checkbox" disabled={!peutEcrire || pedPour !== testAnimalId} checked={ped.confirmationLof} onChange={(e) => setPed((p) => ({ ...p, confirmationLof: e.target.checked }))} />{cfg.confirmationLabel}</label></div>
                  <div className="space-y-1"><Label className="text-xs">Date confirmation</Label><Input className="h-9" type="date" disabled={!peutEcrire || pedPour !== testAnimalId} value={ped.dateConfirmation} onChange={(e) => setPed((p) => ({ ...p, dateConfirmation: e.target.value }))} /></div>
                  <div className="space-y-1 lg:col-span-3"><Label className="text-xs">{cfg.titresLabel}</Label><Input className="h-9" disabled={!peutEcrire || pedPour !== testAnimalId} value={ped.titres} onChange={(e) => setPed((p) => ({ ...p, titres: e.target.value }))} placeholder={cfg.titresPlaceholder} /></div>
                  <div><Button size="sm" onClick={savePed} disabled={!peutEcrire || isSavingPed || pedPour !== testAnimalId}>{isSavingPed ? "Enregistrement…" : pedPour !== testAnimalId ? "Chargement…" : "Enregistrer"}</Button></div>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
