"use client"

import { saisieInvalide } from "@/lib/saisie/saisies-invalides"
import { lireJson, useLecture } from "@/hooks/use-chargement"
import { useDevise } from "@/hooks/use-devise"
import { useAnneeSousOnglet } from "@/hooks/use-annee-sous-onglet"
import { rangeeAilleurs } from "@/lib/rangement-annee"

/**
 * Sous-onglet Livraisons laiterie & paie du lait — PROMPT 26.
 * Pour les exploitations qui livrent au collecteur (vs transformation ferme).
 */

import * as React from "react"
import { Truck, Plus, Trash2, Euro, Calculator } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import { lireNombreSaisi } from "@/lib/saisie/nombre"
import { Label } from "@/components/ui/label"
import { useToast } from "@/hooks/use-toast"
import { ZoneSaisie } from "@/components/exploitation/ZoneSaisie"
import { confirmDialog } from "@/lib/global-dialog"
import { envoyerAvecConfirmationLait } from "@/lib/elevage/confirmation-lait"
import { formatNombre, symboleDevise, formatMontantDevise, todayLocalISO } from "@/lib/format-utils"
import { estimePrimeQualite, montantPaie, qualiteLivraisonsPonderee } from "@/lib/elevage/paie-lait"
import { jourCivilStocke, jourAffiche } from "@/lib/jour-civil"

const MOIS = ["Jan", "Fév", "Mar", "Avr", "Mai", "Juin", "Juil", "Août", "Sep", "Oct", "Nov", "Déc"]

type Livraison = {
  id: string
  date: string
  litres: string | number
  laiterie: string | null
  tb: string | number | null
  tp: string | number | null
  cellules: number | null
  germes: number | null
}
type Paie = {
  id: string
  annee: number
  mois: number
  litres: string | number
  prixBaseMille: string | number
  primeQualite: string | number
  penalite: string | number
  montantHT: string | number
  laiterie: string | null
}

export function LivraisonLaitSubTab({ year }: { year?: number } = {}) {
  const devise = useDevise()
  const symbole = devise === null ? "—" : symboleDevise(devise)
  const formatMontant = (value: number) => devise === null ? "—" : formatMontantDevise(value, devise)
  // Primes et pénalités de la paie : montants en devise sur le mois, affichés
  // par ce même formateur. Un arrondi local à l'unité leur faisait perdre les
  // centimes, et la ligne ne se recomposait plus (défaut D11 de l'équipe debug).
  const { toast } = useToast()
  const { annee, setAnnee, annees } = useAnneeSousOnglet(year, 6)
  const [livraisons, setLivraisons] = React.useState<Livraison[]>([])
  const [paies, setPaies] = React.useState<Paie[]>([])
  const [paieStats, setPaieStats] = React.useState<{ montantTotal: number; litresTotal: number; prixMoyenMille: number | null } | null>(null)
  const [livStats, setLivStats] = React.useState<{ nb: number; litresTotal: number } | null>(null)
  const [nonCharge, setNonCharge] = React.useState(false)

  const [livForm, setLivForm] = React.useState({ date: todayLocalISO(), litres: "", laiterie: "", tb: "", tp: "", cellules: "", germes: "" })
  const [paieForm, setPaieForm] = React.useState({ mois: new Date().getMonth() + 1, litres: "", prixBaseMille: "700", primeQualite: "0", penalite: "0", laiterie: "" })
  // Ce que « Estimer » a rempli, et pour quelle période : changer de mois ou d'année
  // retire ces valeurs-là (le lait de décembre 2026 se payait sur décembre 2025), et
  // laisse ce qui a été tapé à la main.
  const [estimation, setEstimation] = React.useState<{ annee: number; mois: number; litres: string; primeQualite: string; penalite: string } | null>(null)
  const [estimationRetiree, setEstimationRetiree] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (!estimation || (estimation.annee === annee && estimation.mois === paieForm.mois)) return
    setPaieForm((f) => ({
      ...f,
      litres: f.litres === estimation.litres ? "" : f.litres,
      primeQualite: f.primeQualite === estimation.primeQualite ? "0" : f.primeQualite,
      penalite: f.penalite === estimation.penalite ? "0" : f.penalite,
    }))
    setEstimationRetiree(`${MOIS[estimation.mois - 1]} ${estimation.annee}`)
    setEstimation(null)
  }, [annee, paieForm.mois, estimation])

  // Livraisons et paies de l'année affichée. Au changement d'année, les lignes
  // de l'ancienne ne restent ni visibles ni actionnables, et sa réponse en
  // retard est ignorée : « Estimer » remplissait la paie depuis une autre
  // année, et le contrôle de doublon se faisait sur elle.
  type Lu<L, S> = { data?: L[]; stats?: S | null }
  const { recharger: reload } = useLecture(
    `livraisons-paies:${annee}`,
    async (signal) => {
      const [livraisonsLues, paiesLues] = await Promise.all([
        lireJson<Lu<Livraison, NonNullable<typeof livStats>>>(`/api/elevage/livraisons-lait?annee=${annee}`, signal),
        lireJson<Lu<Paie, NonNullable<typeof paieStats>>>(`/api/elevage/paies-lait?annee=${annee}`, signal),
      ])
      return { livraisonsLues, paiesLues }
    },
    (reponse) => {
      setNonCharge(reponse.etat === "erreur")
      if (reponse.etat === "pret") {
        setLivraisons(reponse.donnees.livraisonsLues.data || [])
        setLivStats(reponse.donnees.livraisonsLues.stats || null)
        setPaies(reponse.donnees.paiesLues.data || [])
        setPaieStats(reponse.donnees.paiesLues.stats || null)
      } else if (reponse.etat === "erreur" || !reponse.rafraichissement) {
        setLivraisons([]); setLivStats(null); setPaies([]); setPaieStats(null)
      }
    },
  )

  // Un seul envoi à la fois : deux appuis créaient deux livraisons.
  const [envoi, setEnvoi] = React.useState<null | "livraison" | "paie">(null)
  const envoiEnCours = React.useRef(false)
  const unSeulEnvoi = async (quoi: "livraison" | "paie", action: () => Promise<void>) => {
    if (envoiEnCours.current) return
    envoiEnCours.current = true
    setEnvoi(quoi)
    try {
      await action()
    } catch {
      toast({ variant: "destructive", title: "Erreur", description: "L'enregistrement n'a pas abouti. Vérifiez la connexion avant de recommencer." })
    } finally {
      envoiEnCours.current = false
      setEnvoi(null)
    }
  }
  // Une suppression refusée (paie portant des versements…) se dit, au lieu de
  // recharger la liste comme si de rien n'était.
  const supprimer = async (url: string) => {
    const res = await fetch(url, { method: "DELETE" })
    if (!res.ok) {
      const j = await res.json().catch(() => ({}))
      toast({ variant: "destructive", title: "Suppression impossible", description: j.error || "Réessayez." })
    }
    reload()
  }

  const zoneLivraison = React.useRef<HTMLDivElement>(null)
  const submitLiv = () => { if (!saisieInvalide(zoneLivraison.current)) void unSeulEnvoi("livraison", envoyerLivraison) }
  const envoyerLivraison = async () => {
    if (!livForm.litres) { toast({ variant: "destructive", title: "Litres requis" }); return }
    // D360 — la saisie est relue ici (« 2,50 » comme « 2.50 ») : le serveur
    // refusait la virgule, que le champ numérique du navigateur avalait.
    const nombres = { litres: lireNombreSaisi(livForm.litres), tb: lireNombreSaisi(livForm.tb), tp: lireNombreSaisi(livForm.tp), cellules: lireNombreSaisi(livForm.cellules), germes: lireNombreSaisi(livForm.germes) }
    if (Object.values(nombres).some((v) => Number.isNaN(v))) { toast({ variant: "destructive", title: "Nombre invalide", description: "Vérifiez les valeurs saisies (exemple : 2,5)." }); return }
    if (nombres.litres !== null && Math.round(nombres.litres * 100) <= 0) { toast({ variant: "destructive", title: "Volume trop petit", description: "La livraison se saisit au centilitre près (0,01 L au moins)." }); return }
    const corps = { date: livForm.date, laiterie: livForm.laiterie || null, ...nombres }
    // Bilan matière du lait (2026-11-03) : une livraison au-delà de la traite
    // des 7 derniers jours demande confirmation.
    const envoi = await envoyerAvecConfirmationLait((confirmer) => fetch("/api/elevage/livraisons-lait", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(confirmer ? { ...corps, confirmerLaitIndisponible: true } : corps),
    }))
    if (!envoi) return
    if (envoi.res.ok) { toast({ title: "Livraison enregistrée", description: rangeeAilleurs(livForm.date, annee) ?? undefined }); setLivForm({ date: todayLocalISO(), litres: "", laiterie: "", tb: "", tp: "", cellules: "", germes: "" }); reload() }
    else toast({ variant: "destructive", title: "Erreur", description: envoi.json.error })
  }
  const delLiv = async (l: Livraison) => {
    if (!(await confirmDialog("Supprimer cette livraison ?"))) return
    await supprimer(`/api/elevage/livraisons-lait?id=${l.id}`)
  }

  // Estimation prime/pénalité à partir des livraisons du mois sélectionné
  const estimerPaie = () => {
    // Mois du jour civil stocké : `new Date(l.date).getMonth()` lisait le mois
    // dans le fuseau du navigateur.
    const moisLiv = livraisons.filter((l) => Number(jourCivilStocke(l.date)?.slice(5, 7)) === paieForm.mois)
    const litres = moisLiv.reduce((s, l) => s + Number(l.litres), 0)
    // Taux pondérés par le volume de chaque livraison (D99).
    const { prime, penalite } = estimePrimeQualite(qualiteLivraisonsPonderee(moisLiv), litres || 0)
    // Un mois sans livraison vide les litres : garder ceux du mois estimé
    // précédemment les publiait sous le mauvais mois (équipe debug, D112).
    const estimee = { litres: litres > 0 ? String(Math.round(litres * 100) / 100) : "", primeQualite: String(prime), penalite: String(penalite) }
    setPaieForm((f) => ({ ...f, ...estimee }))
    setEstimation({ annee, mois: paieForm.mois, ...estimee })
    setEstimationRetiree(null)
    toast(moisLiv.length
      ? { title: "Estimation calculée", description: `${moisLiv.length} livraison(s) du mois — grille indicative` }
      : { title: "Aucune livraison ce mois", description: "Les litres ont été vidés : saisissez le relevé du collecteur." })
  }

  const submitPaie = () => unSeulEnvoi("paie", envoyerPaie)
  const envoyerPaie = async () => {
    if (!paieForm.litres || !paieForm.prixBaseMille) { toast({ variant: "destructive", title: "Litres et prix de base requis" }); return }
    const paieLue = { litres: lireNombreSaisi(paieForm.litres), prixBaseMille: lireNombreSaisi(paieForm.prixBaseMille), primeQualite: lireNombreSaisi(paieForm.primeQualite) ?? 0, penalite: lireNombreSaisi(paieForm.penalite) ?? 0 }
    if (Object.values(paieLue).some((v) => Number.isNaN(v))) { toast({ variant: "destructive", title: "Nombre invalide", description: "Vérifiez les valeurs saisies (exemple : 2,5)." }); return }
    // Une seule paie par mois : en enregistrer une seconde REMPLACE la première
    // (litres, montant, laiterie, notes), donc sa recette. On le dit avant.
    // Le contrôle relit les paies de l'année au moment de l'envoi : la liste à
    // l'écran est vide pendant un chargement ou après une lecture en échec, et
    // la paie du mois (donc sa recette) était alors remplacée sans prévenir.
    let paiesAnnee = paies
    try {
      paiesAnnee = (await lireJson<Lu<Paie, NonNullable<typeof paieStats>>>(`/api/elevage/paies-lait?annee=${annee}`)).data || []
    } catch {
      toast({ variant: "destructive", title: "Paies illisibles", description: "Impossible de vérifier si ce mois est déjà saisi. Réessayez." })
      return
    }
    const dejaSaisie = paiesAnnee.find((p) => p.mois === paieForm.mois)
    if (dejaSaisie && !(await confirmDialog(
      `Une paie est déjà enregistrée pour ${MOIS[paieForm.mois - 1]}${dejaSaisie.laiterie ? ` (${dejaSaisie.laiterie})` : ""}. L'enregistrer de nouveau la remplace, avec sa recette en comptabilité. Continuer ?`,
    ))) return
    if (montantEstime < 0 && !(await confirmDialog(
      `Cette paie est négative (${formatMontant(montantEstime)} hors taxe) : les pénalités dépassent le prix du lait. Elle sera enregistrée comme une baisse de vos ventes de lait, dans vos comptes et dans l’export comptable. Continuer ?`,
      { title: "Paie négative", confirmLabel: "Enregistrer la paie", variant: "warning" },
    ))) return
    const res = await fetch("/api/elevage/paies-lait", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ annee, mois: paieForm.mois, ...paieLue, laiterie: paieForm.laiterie || null }),
    })
    if (res.ok) { toast({ title: "Paie enregistrée" }); setEstimation(null); reload() }
    else {
      const j = await res.json().catch(() => ({}))
      toast({ variant: "destructive", title: "Erreur", description: j.error || "La paie n'a pas été enregistrée." })
    }
  }
  const delPaie = async (p: Paie) => {
    if (!(await confirmDialog(`Supprimer la paie de ${MOIS[p.mois - 1]} ?`))) return
    await supprimer(`/api/elevage/paies-lait?id=${p.id}`)
  }

  const montantEstime = montantPaie(lireNombreSaisi(paieForm.litres) || 0, lireNombreSaisi(paieForm.prixBaseMille) || 0, lireNombreSaisi(paieForm.primeQualite) || 0, lireNombreSaisi(paieForm.penalite) || 0)

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-end">
        <select aria-label="Année" className="h-9 rounded-md border border-slate-300 px-2 bg-white text-sm" value={annee} onChange={(e) => setAnnee(parseInt(e.target.value, 10))}>
          {annees.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
      </div>

      {nonCharge && (
        <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Les livraisons et les paies n’ont pas pu être chargées. Rechargez la page.
        </p>
      )}

      <ZoneSaisie espace="space-y-4">
      {/* Paie du lait */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Euro className="h-5 w-5 text-emerald-600" />Paie du lait {annee}</CardTitle>
          <CardDescription>Relevé mensuel du collecteur. Le montant = (litres/1000 × prix base) + prime − pénalité.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {paieStats && (
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-lg border p-3"><div className="text-xs text-slate-500">Litres payés</div><div className="text-xl font-semibold">{paieStats.litresTotal.toLocaleString("fr-FR")} L</div></div>
              <div className="rounded-lg border p-3"><div className="text-xs text-slate-500">Recette lait</div><div className="text-xl font-semibold">{formatMontant(paieStats.montantTotal)}</div></div>
              <div className="rounded-lg border p-3"><div className="text-xs text-slate-500">Prix moyen /1000 L</div><div className="text-xl font-semibold">{paieStats.prixMoyenMille === null ? "—" : formatMontant(paieStats.prixMoyenMille)}</div></div>
            </div>
          )}
          {/* Formulaire paie */}
          <div className="grid grid-cols-2 md:grid-cols-6 gap-2 items-end border rounded-lg p-3 bg-slate-50">
            <div><Label className="text-xs">Mois</Label><select className="block h-9 w-full rounded-md border border-slate-300 px-1 bg-white text-sm" value={paieForm.mois} onChange={(e) => setPaieForm((f) => ({ ...f, mois: parseInt(e.target.value, 10) }))}>{MOIS.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}</select></div>
            <div><Label className="text-xs">Litres</Label><ChampDecimal value={paieForm.litres} onValeur={(v) => setPaieForm((f) => ({ ...f, litres: v }))} /></div>
            <div><Label className="text-xs">Prix /1000L</Label><ChampDecimal value={paieForm.prixBaseMille} onValeur={(v) => setPaieForm((f) => ({ ...f, prixBaseMille: v }))} /></div>
            <div><Label className="text-xs">Prime {symbole}</Label><ChampDecimal value={paieForm.primeQualite} onValeur={(v) => setPaieForm((f) => ({ ...f, primeQualite: v }))} /></div>
            <div><Label className="text-xs">Pénalité {symbole}</Label><ChampDecimal value={paieForm.penalite} onValeur={(v) => setPaieForm((f) => ({ ...f, penalite: v }))} /></div>
            <div className="flex gap-1">
              <Button size="sm" variant="outline" onClick={estimerPaie} title="Estimer d'après les livraisons du mois"><Calculator className="h-4 w-4" /></Button>
              <Button size="sm" onClick={submitPaie} disabled={envoi !== null}>{formatMontant(montantEstime)}</Button>
            </div>
          </div>
          {estimationRetiree && <p role="status" className="text-sm text-amber-800">L’estimation de {estimationRetiree} a été retirée : recalculez-la pour {MOIS[paieForm.mois - 1]} {annee}, ou saisissez le relevé du collecteur.</p>}
          {montantEstime < 0 && <p role="status" className="text-sm text-amber-800">Paie négative : les pénalités dépassent le prix du lait. Elle sera enregistrée comme une baisse de vos ventes de lait.</p>}
          {paies.length > 0 && (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="border-b"><tr><th className="p-2 text-left">Mois</th><th className="p-2 text-right">Litres</th><th className="p-2 text-right">Prix/1000L</th><th className="p-2 text-right">Prime</th><th className="p-2 text-right">Pénalité</th><th className="p-2 text-right">Montant HT</th><th className="p-2"></th></tr></thead>
                <tbody>
                  {paies.map((p) => (
                    <tr key={p.id} className="border-b hover:bg-slate-50">
                      <td className="p-2 font-medium">{MOIS[p.mois - 1]}</td>
                      <td className="p-2 text-right">{Number(p.litres).toLocaleString("fr-FR")}</td>
                      <td className="p-2 text-right">{formatMontant(Number(p.prixBaseMille))}</td>
                      <td className="p-2 text-right text-emerald-700">{devise === null ? "—" : `${Number(p.primeQualite) > 0 ? "+" : ""}${formatMontant(Number(p.primeQualite))}`}</td>
                      <td className="p-2 text-right text-red-700">{devise === null ? "—" : `${Number(p.penalite) > 0 ? "−" : ""}${formatMontant(Number(p.penalite))}`}</td>
                      <td className="p-2 text-right font-semibold">{formatMontant(Number(p.montantHT))}</td>
                      <td className="p-2 text-right"><Button variant="ghost" size="sm" onClick={() => delPaie(p)} aria-label={`Supprimer la paie de ${MOIS[p.mois - 1]}`}><Trash2 className="h-4 w-4" /></Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Livraisons au tank */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Truck className="h-5 w-5 text-blue-600" />Livraisons au collecteur</CardTitle>
          <CardDescription>Volumes livrés au centilitre près et analyses du tank (TB, TP, cellules, germes), base de la paie.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div ref={zoneLivraison} className="grid grid-cols-2 md:grid-cols-7 gap-2 items-end border rounded-lg p-3 bg-slate-50">
            <div><Label className="text-xs">Date</Label><Input type="date" required max={todayLocalISO()} value={livForm.date} onChange={(e) => setLivForm((f) => ({ ...f, date: e.target.value }))} /></div>
            <div><Label className="text-xs">Litres</Label><ChampDecimal value={livForm.litres} onValeur={(v) => setLivForm((f) => ({ ...f, litres: v }))} /></div>
            <div><Label className="text-xs">TB g/L</Label><ChampDecimal value={livForm.tb} onValeur={(v) => setLivForm((f) => ({ ...f, tb: v }))} /></div>
            <div><Label className="text-xs">TP g/L</Label><ChampDecimal value={livForm.tp} onValeur={(v) => setLivForm((f) => ({ ...f, tp: v }))} /></div>
            <div><Label className="text-xs">Cellules (×1000/mL)</Label><ChampDecimal placeholder="ex. 650" value={livForm.cellules} onValeur={(v) => setLivForm((f) => ({ ...f, cellules: v }))} /></div>
            <div><Label className="text-xs">Germes (×1000/mL)</Label><ChampDecimal placeholder="ex. 25" value={livForm.germes} onValeur={(v) => setLivForm((f) => ({ ...f, germes: v }))} /></div>
            <div><Button size="sm" onClick={submitLiv} disabled={envoi !== null}><Plus className="h-4 w-4 mr-1" />Ajouter</Button></div>
          </div>
          {livStats && <p className="text-xs text-slate-500">{livStats.nb} livraison(s) · {livStats.litresTotal.toLocaleString("fr-FR")} L livrés en {annee}</p>}
          {livraisons.length > 0 && (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="border-b"><tr><th className="p-2 text-left">Date</th><th className="p-2 text-right">Litres</th><th className="p-2 text-right">TB/TP</th><th className="p-2 text-right">Cellules</th><th className="p-2 text-right">Germes</th><th className="p-2"></th></tr></thead>
                <tbody>
                  {livraisons.map((l) => (
                    <tr key={l.id} className="border-b hover:bg-slate-50">
                      <td className="p-2">{jourAffiche(l.date)}</td>
                      <td className="p-2 text-right font-medium">{Number(l.litres).toLocaleString("fr-FR")} L</td>
                      <td className="p-2 text-right text-slate-600">{l.tb != null ? formatNombre(Number(l.tb), 2) : "—"} / {l.tp != null ? formatNombre(Number(l.tp), 2) : "—"}</td>
                      <td className="p-2 text-right text-slate-600">{l.cellules != null ? `${l.cellules} k` : "—"}</td>
                      <td className="p-2 text-right text-slate-600">{l.germes != null ? `${l.germes} k` : "—"}</td>
                      <td className="p-2 text-right"><Button variant="ghost" size="sm" onClick={() => delLiv(l)} aria-label={`Supprimer la livraison du ${jourAffiche(l.date)}`}><Trash2 className="h-4 w-4" /></Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
      </ZoneSaisie>
    </div>
  )
}
