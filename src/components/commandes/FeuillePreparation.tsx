"use client"

/**
 * Feuille de préparation d'un jour (évolution du 2026-12-27), pour le téléphone
 * et l'imprimante : ce qu'il faut prendre, cueillir ou trouver, puis chaque client.
 * Mettre un lot de côté ne vend rien et ne sort rien du stock.
 */
import { CODE_LOT_CHANGE } from "@/lib/api/lot-change"
import * as React from "react"
import Link from "next/link"
import { Printer } from "lucide-react"
import { EtiquettesCaisses } from "@/components/etiquettes/EtiquettesCaisses"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { Skeleton } from "@/components/ui/skeleton"
import { useChargement } from "@/hooks/use-chargement"
import { useToast } from "@/hooks/use-toast"
import { confirmDialog } from "@/lib/global-dialog"
import { ETATS_PREPARATION, LIBELLES_PREPARATION, bonALivrer, type EtatPreparation, type SuiviProduit } from "@/lib/commandes/regles"
import type { FeuillePreparation as Feuille, LotProposable, ProduitFeuille } from "@/lib/commandes/preparation"
import type { CommandeVue } from "@/lib/commandes/service"
import { formatQuantite } from "@/lib/recolte/quantites"
import { enVirgule, lireNombreSaisi } from "@/lib/saisie/nombre"
import { jourCourt, jourLong, requeteCommandes } from "./commun"

const API = "/api/planification/commandes"

function ProduitDuJour({ p, tournee }: { p: ProduitFeuille; tournee: string | null }) {
  const q = (n: number) => formatQuantite(n, p.unite)
  return (
    <li className="py-3 print:break-inside-avoid print:py-1">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="font-medium">{p.nom}</span><span className="text-lg font-semibold tabular-nums">{q(p.total)}</span></p>
      <p className="text-sm tabular-nums">
        {[p.enStock > 0 && `${q(p.enStock)} mis de côté`, p.aChoisir > 0 && `${q(p.aChoisir)} à prendre dans un lot en stock`, p.aCueillir > 0 && `${q(p.aCueillir)} à ${p.especeId ? "cueillir" : "préparer"}`].filter(Boolean).join(" · ")}
      </p>
      {!!p.introuvable && <p className="text-sm font-medium text-red-700">{tournee ? `Manquant pour toute la journée : ${q(p.manqueJour)}` : `Manquant : ${q(p.introuvable)}`}, ni en stock libre ni en récolte prévue</p>}
    </li>
  )
}

const duProduit = (p: SuiviProduit) => (l: LotProposable) => l.especeId === p.especeId && l.unite === p.unite
type LotSaisi = { cle: string; recolteId: string; quantite: string; caisse: string }
type Saisie = { etat: EtatPreparation; responsable: string; lots: LotSaisi[] }
const empreinteDe = ({ etat, responsable, lots }: Saisie) => JSON.stringify([etat, responsable.trim(), lots.map(({ recolteId, quantite, caisse }) => [recolteId, quantite, caisse.trim()])])

function CommandeAPreparer({ c, lots, aujourdhui, onRelire, onModifiee }: { c: CommandeVue; lots: LotProposable[]; aujourdhui: string; onRelire: () => void; onModifiee: (id: string, modifiee: boolean) => void }) {
  /** Vendable le jour de la livraison : pas périmé avant, et pas daté d'après (une pesée du lendemain). */
  const sertCetteLivraison = (l: LotProposable) => (!l.jusquAu || l.jusquAu >= c.dateLivraison) && l.recolteLe <= (c.dateLivraison > aujourdhui ? c.dateLivraison : aujourdhui)
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const parId = new Map(lots.map((l) => [String(l.id), l]))
  // Vendu, jeté ou plus vendable depuis : l'écran n'a plus rien à montrer de ce lot,
  // et le renvoyer bloquait l'enregistrement sans dire quoi retirer. De même un lot daté d'après cette
  // livraison (récolte redatée, mise de côté ancienne) : la carte restait « Prête » avec lui, et
  // l'impression le portait sans réserve (contre-relecture du 2027-01-01).
  const dateApres = (l: LotProposable) => l.recolteLe > (c.dateLivraison > aujourdhui ? c.dateLivraison : aujourdhui)
  const perdus = c.lots.filter((l) => { const lot = parId.get(String(l.recolteId)); return !lot || dateApres(lot) })
  const enregistree = (): Saisie => ({
    // Une caisse dont le lot n'est plus utilisable est à refaire : la carte, l'impression et l'enregistrement
    // suivant ne la disent plus « Prête ».
    etat: c.preparation === "prete" && perdus.length ? (perdus.length < c.lots.length ? "en_cours" : "a_preparer") : c.preparation, responsable: c.responsable ?? "",
    lots: c.lots.filter((l) => !perdus.includes(l)).map((l) => ({ cle: crypto.randomUUID(), recolteId: String(l.recolteId), quantite: enVirgule(String(l.quantite)), caisse: l.caisse ?? "" })),
  })
  const [{ etat, responsable, lots: saisis }, setSaisie] = React.useState<Saisie>(enregistree)
  const [erreur, setErreur] = React.useState("")
  const [envoi, setEnvoi] = React.useState(false)
  const [changeeAilleurs, setChangeeAilleurs] = React.useState(false)
  const empreinte = empreinteDe({ etat, responsable, lots: saisis })
  const [depart, setDepart] = React.useState(empreinte)
  const modifiee = empreinte !== depart
  /** Choisi ici, puis parti ou corrigé ailleurs : aucun produit ne le montre plus. */
  const montre = (s: LotSaisi) => { const lot = parId.get(s.recolteId); return !!lot && c.suivi.some((p) => p.reste > 0 && duProduit(p)(lot)) }
  const oublies = saisis.filter((s) => !montre(s))
  const setSaisis = (suite: (ls: LotSaisi[]) => LotSaisi[]) => setSaisie((s) => ({ ...s, lots: suite(s.lots) }))
  React.useEffect(() => {
    onModifiee(c.id, modifiee)
    return () => onModifiee(c.id, false)
  }, [onModifiee, c.id, modifiee])
  // Commande relue : l'écran la reprend, sauf si une saisie est en cours.
  const [version, setVersion] = React.useState(c.version)
  if (version !== c.version) {
    setVersion(c.version)
    if (modifiee) setChangeeAilleurs(true)
    else {
      const relue = enregistree()
      setSaisie(relue)
      setDepart(empreinteDe(relue))
      setChangeeAilleurs(false)
    }
  }
  // Le champ qu'on vient d'ajouter, ou le produit dont on retire un lot : le clavier ne repart pas du haut.
  const aFocaliser = React.useRef("")
  React.useEffect(() => {
    if (!aFocaliser.current) return
    document.getElementById(aFocaliser.current)?.focus()
    aFocaliser.current = ""
  })
  const prefixe = `prepa-${c.id}`
  const changer = (cle: string, champs: Partial<LotSaisi>) => setSaisis((ls) => ls.map((l) => (l.cle === cle ? { ...l, ...champs } : l)))
  /** Ce que les autres commandes laissent de ce lot. */
  const libre = (l: LotProposable) => Math.max(0, Math.round((l.libre - l.reserves.filter((r) => r.commandeId !== c.id).reduce((s, r) => s + r.quantite, 0)) * 1000) / 1000)
  const pris = (lotId: string, sauf?: string) => saisis.filter((s) => s.recolteId === lotId && s.cle !== sauf).reduce((s, l) => s + (lireNombreSaisi(l.quantite) ?? 0), 0)
  function ajouter(p: SuiviProduit) {
    const deja = saisis.filter((s) => { const lot = parId.get(s.recolteId); return lot && duProduit(p)(lot) }).reduce((s, l) => s + (lireNombreSaisi(l.quantite) ?? 0), 0)
    // Le plus proche de sa date d'abord ; le serveur les range ainsi.
    const lot = lots.filter(duProduit(p)).find((l) => sertCetteLivraison(l) && libre(l) - pris(String(l.id)) > 0)
    if (!lot) return
    const quantite = Math.round(Math.min(Math.max(0, p.reste - deja), libre(lot) - pris(String(lot.id))) * 1000) / 1000
    const cle = crypto.randomUUID()
    setSaisis((ls) => [...ls, { cle, recolteId: String(lot.id), quantite: quantite > 0 ? enVirgule(String(quantite)) : "", caisse: "" }])
    aFocaliser.current = `${prefixe}-${cle}-lot`
  }

  async function enregistrer() {
    if (envoi) return
    const choisis = saisis.filter(montre).map((l) => ({ recolteId: Number(l.recolteId), quantite: lireNombreSaisi(l.quantite), caisse: l.caisse, especeLue: parId.get(l.recolteId)?.especeId }))
    if (choisis.some((l) => !l.quantite || l.quantite <= 0)) return setErreur("Indiquez la quantité prise dans chaque lot")
    setErreur("")
    setEnvoi(true)
    try {
      await requeteCommandes(`${API}/${c.id}/preparation`, "PUT", { preparation: etat, responsable, lots: choisis, versionLue: c.version })
      toast({ title: `Commande de ${c.clientNom} : préparation enregistrée` })
      setDepart(empreinte)
      setChangeeAilleurs(false)
      onRelire()
    } catch (e) {
      // La saisie reste : la commande relue donne sa version, un second envoi l'impose.
      if ((e as { code?: string }).code === "MODIFIE_AILLEURS") onRelire()
      else {
        setErreur(e instanceof Error ? e.message : "Enregistrement impossible")
        // Lot rangé sous une autre espèce : la feuille le montre à sa place avant un nouvel envoi.
        if ((e as { code?: string }).code === CODE_LOT_CHANGE) onRelire()
      }
    } finally {
      setEnvoi(false)
    }
  }

  return (
    <li className="space-y-3 rounded-lg border bg-white p-3 print:break-inside-avoid print:space-y-1 print:p-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 break-words font-medium">{c.clientNom}</h3>
        {c.enRetard && <Badge variant="destructive">En retard depuis le {jourCourt(c.dateLivraison)}</Badge>}
        {c.tournee && <span className="text-sm text-muted-foreground">{c.tournee}</span>}
        <span className="hidden text-sm print:inline">{LIBELLES_PREPARATION[etat]}{responsable && `, ${responsable}`}</span>
      </div>
      <ul className="divide-y">
        {c.suivi.filter((p) => p.reste > 0).map((p) => {
          const q = (n: number) => formatQuantite(n, p.unite)
          const produit = `${p.especeId ?? p.produit}|${p.unite}`
          const siens = saisis.filter((s) => { const lot = parId.get(s.recolteId); return lot && duProduit(p)(lot) })
          const mis = siens.reduce((s, l) => s + (lireNombreSaisi(l.quantite) ?? 0), 0)
          const aCueillir = Math.max(0, Math.round((p.reste - mis) * 1000) / 1000)
          const reste = lots.filter(duProduit(p)).some((l) => sertCetteLivraison(l) && libre(l) - pris(String(l.id)) > 0)
          return (
            <li key={produit} id={`${prefixe}-${produit}`} tabIndex={-1} className="space-y-2 py-2 first:pt-0">
              <p className="flex flex-wrap justify-between gap-x-3 text-sm"><span><span aria-hidden="true" className="mr-2 hidden h-3 w-3 border border-black print:inline-block" />{p.produit}</span><span className="font-medium tabular-nums">{q(p.reste)}</span></p>
              {siens.map((s, i) => {
                const lot = parId.get(s.recolteId)!
                const id = `${prefixe}-${s.cle}`
                return (
                  <div key={s.cle}>
                    <p className="hidden text-sm print:block">Lot {lot.numero} : {q(lireNombreSaisi(s.quantite) ?? 0)}{s.caisse.trim() && `, caisse ${s.caisse.trim()}`}</p>
                    <div className="grid gap-2 rounded-md bg-slate-50 p-2 sm:grid-cols-[1fr_auto] print:hidden">
                    <fieldset disabled={!peutEcrire} className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-[2fr_1fr_1fr]">
                      <legend className="sr-only">{p.produit}, lot {i + 1}</legend>
                      <div className="col-span-2 min-w-0 sm:col-span-1">
                        <Label htmlFor={`${id}-lot`}>Lot</Label>
                        <SelectNatif id={`${id}-lot`} value={s.recolteId} onChange={(e) => changer(s.cle, { recolteId: e.target.value })}>
                          {lots.filter(duProduit(p)).map((l) => (
                            <option key={l.id} value={l.id} disabled={!sertCetteLivraison(l)}>
                              {l.numero}, {q(libre(l))} libres{l.jusquAu ? `, à vendre jusqu’au ${jourCourt(l.jusquAu)}` : ", sans date"}{l.recolteLe > (c.dateLivraison > aujourdhui ? c.dateLivraison : aujourdhui) ? `, daté du ${jourCourt(l.recolteLe)}, après cette livraison` : ""}
                            </option>
                          ))}
                        </SelectNatif>
                      </div>
                      <div><Label htmlFor={`${id}-quantite`}>Quantité</Label><ChampDecimal id={`${id}-quantite`} value={s.quantite} onValeur={(quantite) => changer(s.cle, { quantite })} /></div>
                      <div><Label htmlFor={`${id}-caisse`}>Caisse</Label><Input id={`${id}-caisse`} maxLength={40} value={s.caisse} onChange={(e) => changer(s.cle, { caisse: e.target.value })} /></div>
                    </fieldset>
                      {/* Hors du groupe : une étiquette s'imprime aussi en consultation. */}
                      <div className="flex flex-wrap items-end gap-2">
                        <EtiquettesCaisses api={`/api/recoltes/${lot.id}`} quantite={lireNombreSaisi(s.quantite) ?? lot.libre} nom={`${p.produit}, lot ${lot.numero}`} />
                        {peutEcrire && <Button type="button" variant="ghost" size="sm" aria-label={`Retirer le lot ${i + 1} de ${p.produit}`} onClick={() => { aFocaliser.current = `${prefixe}-${produit}`; setSaisis((ls) => ls.filter((x) => x.cle !== s.cle)) }}>Retirer</Button>}
                      </div>
                    </div>
                  </div>
                )
              })}
              {siens.length > 0 && aCueillir > 0 && <p className="text-sm tabular-nums">Reste à cueillir : {q(aCueillir)}</p>}
              {/* Plus mis de côté que la commande ne demande (réduite depuis, ou saisie en trop) : dit ici, avant qu'un
                  autre départ ne se voie refuser ce lot. L'enregistrement le refuserait de toute façon. */}
              {mis > p.reste + 1e-6 && <p role="alert" className="text-sm font-medium text-amber-800">{q(Math.round((mis - p.reste) * 1000) / 1000)} de trop : la commande ne demande plus que {q(p.reste)}. Réduisez ses caisses, puis enregistrez.</p>}
              {peutEcrire && p.especeId && aCueillir > 0 && (reste
                ? <Button type="button" variant="outline" size="sm" className="print:hidden" onClick={() => ajouter(p)}>Prendre dans un lot</Button>
                : siens.length === 0 && <p className="text-sm text-muted-foreground print:hidden">Aucun lot libre à cette date. Une fois cueilli et noté en récolte, le lot se choisit ici.</p>)}
            </li>
          )
        })}
      </ul>
      {c.notes && <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{c.notes}</p>}
      <fieldset disabled={!peutEcrire} className="grid gap-3 sm:grid-cols-2 print:hidden">
        <legend className="sr-only">Suivi de la préparation</legend>
        <div>
          <Label htmlFor={`${prefixe}-etat`}>Préparation</Label>
          <SelectNatif id={`${prefixe}-etat`} value={etat} onChange={(e) => { const etat = e.target.value as EtatPreparation; setSaisie((s) => ({ ...s, etat })) }}>
            {ETATS_PREPARATION.map((v) => <option key={v} value={v}>{LIBELLES_PREPARATION[v]}</option>)}
          </SelectNatif>
        </div>
        <div>
          <Label htmlFor={`${prefixe}-responsable`}>Responsable</Label>
          <Input id={`${prefixe}-responsable`} maxLength={80} list="prepa-responsables" value={responsable} onChange={(e) => { const responsable = e.target.value; setSaisie((s) => ({ ...s, responsable })) }} />
        </div>
      </fieldset>
      {c.bloques.length > 0 && (
        <div role="status" className="space-y-1 text-sm text-red-800">
          <ul className="space-y-1 font-medium">
            {c.bloques.map((l, i) => (
              <li key={`${l.recolteId}|${i}`}>{l.caisse && `${l.caisse}, `}{formatQuantite(l.quantite, l.unite)} de « {c.suivi.find((p) => p.especeId === l.especeId && p.unite === l.unite)?.produit ?? "produit retiré"} » : à mettre à l’écart, ne pas livrer. {l.motif.replace(/[.\s]+$/, "")}.{l.surBon && " Un bon en attente porte encore ce lot : refaites-le avec un autre, ou notez sa livraison si elle a eu lieu avant."}</li>
            ))}
          </ul>
          {c.bloques.some((l) => !l.surBon) && <p className="print:hidden">Choisissez un autre lot, puis enregistrez : la caisse écartée quitte alors la commande.</p>}
        </div>
      )}
      {perdus.length + oublies.length > 0 && (
        <p role="status" className="text-sm text-amber-800">
          {!perdus.length ? "Un des lots choisis n’est plus disponible." : `${perdus.map((l) => `${formatQuantite(l.quantite, l.unite)} de « ${c.suivi.find((p) => p.especeId === l.especeId && p.unite === l.unite)?.produit ?? "produit retiré"} »`).join(", ")} mis de côté : le lot n’est plus utilisable pour cette livraison.`} <span className="print:hidden">Choisissez-en un autre, ou enregistrez pour l’oublier.</span>
        </p>
      )}
      {changeeAilleurs && <p role="alert" className="text-sm text-amber-800">Cette commande a changé pendant votre saisie, qui est gardée. Vérifiez les quantités, puis enregistrez.</p>}
      {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {peutEcrire && <Button size="sm" disabled={(!modifiee && !perdus.length && !c.bloques.length) || envoi} onClick={() => void enregistrer()}>{envoi ? "Enregistrement…" : "Enregistrer la préparation"}</Button>}
        {c.bons.filter(bonALivrer).map((b) => (
          <Button key={b.id} size="sm" variant="outline" asChild><Link href={`/comptabilite/factures?tab=livraisons&document=${b.id}`}>{b.statut === "brouillon" ? "Ouvrir le bon en brouillon" : `Ouvrir le bon ${b.numero}`}</Link></Button>
        ))}
        {peutEcrire && !modifiee && c.suivi.some((p) => p.aPreparer > 0) && <Button size="sm" variant="outline" asChild><Link href={`/comptabilite/factures?tab=livraisons&commande=${c.id}`}>Préparer le bon de livraison</Link></Button>}
      </div>
    </li>
  )
}

export function FeuillePreparation() {
  const [jour, setJour] = React.useState("")
  const [tournee, setTournee] = React.useState("")
  const { donnees, erreur, recharger } = useChargement<Feuille>(`preparation:${jour}:${tournee}`, React.useCallback(async () => {
    const q = new URLSearchParams({ ...(jour && { jour }), ...(tournee && { tournee }) })
    return requeteCommandes<Feuille>(`${API}/preparation${q.size ? `?${q}` : ""}`)
  }, [jour, tournee]))
  const f = donnees ?? null
  const responsables = [...new Set((f?.commandes ?? []).flatMap((c) => c.responsable ?? []))]
  const nb = f?.commandes.length ?? 0
  const modifiees = React.useRef(new Set<string>())
  const noterModifiee = React.useCallback((id: string, modifiee: boolean) => { modifiees.current[modifiee ? "add" : "delete"](id) }, [])
  /** Changer de vue ou imprimer avec une saisie en cours : la première la perdait, la seconde imprimait un état jamais enregistré. */
  const siEnregistre = async (question: string, confirmer: string, suite: () => void) => {
    if (!modifiees.current.size || await confirmDialog(question, { title: "Préparation non enregistrée", confirmLabel: confirmer, cancelLabel: "Revenir" })) suite()
  }
  const changerDeVue = (suite: () => void) => void siEnregistre("Vos derniers changements n’ont pas été enregistrés et seront perdus.", "Continuer sans enregistrer", suite)
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <Link href="/maraichage/planification/commandes" className="text-sm text-primary underline print:hidden">Commandes à livrer</Link>
          <h1 className="text-2xl font-bold">Préparer les livraisons</h1>
          <p className="hidden text-sm first-letter:uppercase print:block">{f && jourLong(f.jour)}{f?.tournee && `, ${f.tournee}`}</p>
          <p className="text-sm text-muted-foreground print:hidden">Les commandes confirmées d’un jour. Mettre un lot de côté ne vend rien : le stock sort quand vous marquez le bon livré.</p>
        </div>
        <Button variant="outline" className="print:hidden" disabled={!nb} onClick={() => void siEnregistre("La feuille imprimée portera des changements qui ne sont pas encore enregistrés.", "Imprimer quand même", () => window.print())}><Printer className="mr-2 h-4 w-4" aria-hidden="true" />Imprimer</Button>
      </div>

      {!!erreur && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 print:hidden">
          {erreur instanceof Error ? erreur.message : "La feuille n’a pas pu être chargée."}<Button variant="outline" size="sm" onClick={() => void recharger()}>Réessayer</Button>
        </div>
      )}
      {!f && !erreur && <Skeleton className="h-48 w-full" />}
      {f && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 print:hidden">
            <div>
              <Label htmlFor="prepa-jour">Jour de livraison</Label>
              <SelectNatif id="prepa-jour" value={f.jour} onChange={(e) => { const choisi = e.target.value; changerDeVue(() => { setJour(choisi); setTournee("") }) }}>
                {!f.jours.some((j) => j.jour === f.jour) && <option value={f.jour}>{jourLong(f.jour)}</option>}
                {f.jours.map((j) => <option key={j.jour} value={j.jour}>{j.jour === f.aujourdhui ? "Aujourd’hui, " : ""}{jourLong(j.jour)} ({j.commandes} commande{j.commandes > 1 ? "s" : ""})</option>)}
              </SelectNatif>
            </div>
            {f.tournees.length > 0 && (
              <div>
                <Label htmlFor="prepa-tournee">Tournée</Label>
                <SelectNatif id="prepa-tournee" value={f.tournee ?? ""} onChange={(e) => { const choisie = e.target.value; changerDeVue(() => { setJour(f.jour); setTournee(choisie) }) }}>
                  <option value="">Toutes</option>
                  {f.tournees.map((t) => <option key={t} value={t}>{t}</option>)}
                </SelectNatif>
              </div>
            )}
          </div>
          {nb === 0 ? (
            <Card><CardContent className="p-6 text-sm text-muted-foreground">Aucune commande confirmée à livrer ce jour. Une commande à confirmer n’apparaît pas ici : confirmez-la d’abord dans <Link href="/maraichage/planification/commandes" className="text-primary underline">Commandes à livrer</Link>.</CardContent></Card>
          ) : (
            <>
              <Card className="print:border-0 print:shadow-none">
                <CardHeader className="pb-2 print:p-0"><CardTitle className="text-lg">À réunir</CardTitle></CardHeader>
                <CardContent className="print:p-0"><ul className="divide-y">{f.produits.map((p) => <ProduitDuJour key={p.cle} p={p} tournee={f.tournee} />)}</ul></CardContent>
              </Card>
              <section className="space-y-3">
                <h2 className="text-lg font-semibold">Par client</h2>
                <datalist id="prepa-responsables">{responsables.map((r) => <option key={r} value={r} />)}</datalist>
                <ul className="space-y-3">{f.commandes.map((c) => <CommandeAPreparer key={c.id} c={c} lots={f.lots} aujourdhui={f.aujourdhui} onRelire={() => void recharger()} onModifiee={noterModifiee} />)}</ul>
              </section>
            </>
          )}
        </>
      )}
    </div>
  )
}
