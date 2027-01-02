"use client"

/**
 * Commandes à livrer, semaine par semaine, face aux récoltes prévues (#14).
 * Une commande ne sort aucun stock : le bon de livraison garde ce rôle.
 */
import * as React from "react"
import Link from "next/link"
import { lienChezMoiEspece } from "@/lib/especes/fiche-url"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { SelectNatif } from "@/components/ui/select-natif"
import { Skeleton } from "@/components/ui/skeleton"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { useToast } from "@/hooks/use-toast"
import { LIBELLES_PREPARATION, LIBELLES_STATUT_COMMANDE, bonALivrer, estAHonorer, type ContenuCommande, type StatutCommande } from "@/lib/commandes/regles"
import type { BesoinVu, CommandeVue, TableauCommandes } from "@/lib/commandes/service"
import type { AutreCanal } from "@/lib/commandes/stock-promis"
import { confirmDialog } from "@/lib/global-dialog"
import { formatQuantite } from "@/lib/recolte/quantites"
import { FormulaireCommande } from "./FormulaireCommande"
import { jourCourt, jourLong, jourAvecOptions as jour, requeteCommandes as requete } from "./commun"

/** Ce que le serveur a rendu au stock libre en recalant les lots mis de côté. */
type LotsRendus = { produit: string; unite: Parameters<typeof formatQuantite>[1]; quantite: number }[]
const enListe = (lots: LotsRendus) => lots.map((l) => `${formatQuantite(l.quantite, l.unite)} de ${l.produit}`).join(", ")

const API = "/api/planification/commandes"

const titreSemaine = (lundi: string) => `Semaine du ${jour(lundi, { day: "numeric", month: "long", year: "numeric" })}`

const AILLEURS: Record<AutreCanal["canal"], (a: AutreCanal, q: string) => string> = {
  bon: (a, q) => `${q} promis sur ${a.reference ? `le bon ${a.reference}` : "un bon en brouillon"}`,
  devis: (a, q) => `${q} promis sur le devis ${a.reference ?? ""}`.trim(),
  marche: (_, q) => `${q} au marché`,
  boutique: (_, q) => `${q} en vente dans votre boutique`,
  delai: (_, q) => `${q} sous délai avant récolte après un traitement`,
  bloque: (_, q) => `${q} dans un lot bloqué`,
}

function Besoin({ b }: { b: BesoinVu }) {
  const q = (n: number) => formatQuantite(n, b.unite)
  // Une culture doit en donner, sans qu'on sache combien : ce n'est pas un manque annoncé.
  const aEstimer = b.previsionInconnue && b.verdict === "manque"
  const [texte, couleur] = aEstimer ? [`Il manquera ${q(b.manque)}, sans compter la récolte à estimer`, "text-amber-800"] : {
    couvert: ["Couvert", "text-green-800"],
    verifier: ["À vérifier : durée de garde inconnue", "text-amber-800"],
    hypothese: [`Il manquera ${q(b.manqueSiConfirme)} si tout se confirme`, "text-amber-800"],
    manque: [`Il manquera ${q(b.manque)}`, "text-red-700"],
  }[b.verdict]
  const demande = [b.confirme > 0 && `${q(b.confirme)} confirmés`, b.aConfirmer > 0 && `${q(b.aConfirmer)} à confirmer`]
  const servi = [
    b.stock > 0 && `${q(b.stock)} en stock`,
    b.recolte > 0 && `${q(b.recolte)}${b.previsionInconnue ? " au moins" : ""} de récolte prévue`,
    b.sansDate > 0 && `${q(b.sansDate)} en stock sans date de péremption`,
    b.garde > 0 && `${q(b.garde)} de récolte des semaines d’avant`,
  ].filter(Boolean)
  const ecarte = [
    b.perime && b.perime.quantite > 0 && `${q(b.perime.quantite)} à vendre jusqu’au ${jourCourt(b.perime.jusquAu)}`,
    ...b.ailleurs.map((a) => AILLEURS[a.canal](a, q(a.quantite))),
  ].filter(Boolean)
  return (
    <li className="space-y-0.5 py-2">
      <p className="flex flex-wrap justify-between gap-x-3 text-sm"><span className="font-medium">{b.nom}, {jourLong(b.jour)}</span><span className={`font-medium ${couleur}`}>{texte}</span></p>
      <p className="text-sm text-muted-foreground">{demande.filter(Boolean).join(" · ")}</p>
      <p className="text-sm text-muted-foreground">{servi.length > 0 ? `Servi par : ${servi.join(" · ")}` : b.previsionInconnue ? "Récolte prévue, quantité inconnue" : "Ni stock ni récolte prévue pour ce jour"}</p>
      {b.verdict === "manque" && b.manqueSiConfirme > 0 && <p className="text-sm text-muted-foreground">{q(b.manqueSiConfirme)} de plus si les commandes à confirmer se confirment</p>}
      {ecarte.length > 0 && <p className="text-sm text-muted-foreground">Non compté : {ecarte.join(" · ")}{b.physique > 0 && `. À la ferme aujourd’hui : ${q(b.physique)}`}</p>}
      {b.previsionInconnue && b.verdict !== "couvert" && <Link href={lienChezMoiEspece(b.especeId)} className="text-sm text-primary underline">Renseigner le rendement de l’espèce</Link>}
    </li>
  )
}

function FicheCommande({ c, children }: { c: CommandeVue; children?: React.ReactNode }) {
  // Soldée puis son bon rendu : ce qui n'est pas livré se voit encore.
  const entamee = c.bons.length > 0 || !!c.soldeMotif
  const ouverte = estAHonorer(c.statut)
  return (
    <li className="space-y-2 rounded-lg border bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 break-words font-medium">{c.clientNom}</span>
        <Badge variant={c.statut === "confirmee" || c.statut === "livree" ? "default" : "outline"}>{LIBELLES_STATUT_COMMANDE[c.statut]}</Badge>
        {c.enRetard && <Badge variant="destructive">En retard</Badge>}
        {c.statut === "confirmee" && c.preparation !== "a_preparer" && <Badge variant="outline">Préparation : {LIBELLES_PREPARATION[c.preparation].toLowerCase()}</Badge>}
        {ouverte && c.bloques.length > 0 && <Badge variant="destructive">{c.bloques.length > 1 ? "Caisses" : "Caisse"} à refaire : lot bloqué</Badge>}
        <span className="text-sm text-muted-foreground first-letter:uppercase">{jourLong(c.dateLivraison)}{c.tournee && `, ${c.tournee}`}</span>
      </div>
      {entamee ? (
        <ul aria-label="Avancement" className="space-y-1 text-sm">
          {c.suivi.map((p) => {
            const q = (n: number) => formatQuantite(n, p.unite)
            return (
              <li key={`${p.especeId ?? p.produit}|${p.unite}`} className="break-words">
                <span className="font-medium">{p.produit}</span> : {q(p.livre)} livrés sur {q(p.commande)}
                {p.enBon > 0 && `, ${q(p.enBon)} sur un bon`}
                {p.reste > 0 && <span className="font-medium">{ouverte ? `, reste ${q(p.reste)}` : c.nonComparees.length > 0 ? "" : `, ${q(p.reste)} non livrés`}</span>}
              </li>
            )
          })}
        </ul>
      ) : <p className="break-words text-sm">{c.lignes.map((l) => `${l.produit} : ${formatQuantite(l.quantite, l.unite)}`).join(", ")}</p>}
      {c.bons.length > 0 && (
        <ul aria-label="Bons de livraison" className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {c.bons.map((b) => (
            <li key={b.id}>
              <Link href={`/comptabilite/factures?tab=livraisons&document=${b.id}`} className="text-primary underline">{b.statut === "brouillon" ? "Bon en brouillon" : `Bon ${b.numero}`}</Link>
              {b.livreLe ? ` livré le ${jourCourt(b.livreLe)}` : " à livrer"}
            </li>
          ))}
        </ul>
      )}
      {c.nonComparees.length > 0 && (
        <p className={`text-sm ${ouverte ? "text-amber-800" : ""}`}>{ouverte ? "Sur un bon, mais pas déduit de la commande : " : "Livré aussi, dans une autre unité ou un autre produit : "}{c.nonComparees.map((l) => `« ${l.produit} » (${l.quantite.toLocaleString("fr-FR", { maximumFractionDigits: 3 })} ${l.unite})`).join(", ")}.{ouverte && !c.bons.some(bonALivrer) && c.suivi.some((p) => p.reste > 0) && " Si le client a tout reçu, soldez le reste."}</p>
      )}
      {c.soldeMotif && <p className="whitespace-pre-line break-words text-sm">Reste soldé : {c.soldeMotif}</p>}
      {c.notes && <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{c.notes}</p>}
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </li>
  )
}

/** Après un premier bon : le reste part un autre jour, ou ne partira pas. */
function ResteDeCommande({ c, aujourdhui, onReporter, onSolder }: {
  c: CommandeVue
  aujourdhui: string
  onReporter: (date: string) => Promise<void>
  onSolder: (motif: string) => Promise<void>
}) {
  const [choix, setChoix] = React.useState<"reporter" | "solder">("reporter")
  const [date, setDate] = React.useState("")
  const [motif, setMotif] = React.useState("")
  const [erreur, setErreur] = React.useState("")
  const [envoi, setEnvoi] = React.useState(false)
  async function valider(e: React.FormEvent) {
    e.preventDefault()
    if (envoi) return
    if (choix === "reporter" && !date) return setErreur("Indiquez la nouvelle date de livraison")
    if (choix === "solder" && !motif.trim()) return setErreur("Indiquez pourquoi le reste ne sera pas livré")
    setErreur("")
    setEnvoi(true)
    try {
      await (choix === "reporter" ? onReporter(date) : onSolder(motif.trim()))
    } catch (x) {
      setErreur(x instanceof Error ? x.message : "Rien n’a été changé")
      setEnvoi(false)
    }
  }
  return (
    <form onChange={() => setErreur("")} onSubmit={valider} noValidate className="space-y-4">
      <p className="text-sm">{c.suivi.filter((p) => p.reste > 0).map((p) => `${p.produit} : ${formatQuantite(p.reste, p.unite)}`).join(", ")}</p>
      <fieldset className="space-y-1">
        <legend className="sr-only">Que devient le reste ?</legend>
        {([["reporter", "Le livrer un autre jour"], ["solder", "Ne plus le livrer"]] as const).map(([valeur, libelle]) => (
          <label key={valeur} className="flex min-h-11 items-center gap-2 text-sm">
            <input type="radio" name="reste-commande" className="h-4 w-4" checked={choix === valeur} onChange={() => { setChoix(valeur); setErreur("") }} />{libelle}
          </label>
        ))}
      </fieldset>
      {choix === "reporter" ? (
        <div>
          <Label htmlFor="reste-date">Nouvelle date de livraison *</Label>
          <Input id="reste-date" type="date" min={aujourdhui} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      ) : (
        <div>
          <Label htmlFor="reste-motif">Pourquoi ? *</Label>
          <Textarea id="reste-motif" rows={2} maxLength={300} value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Le client n’en veut plus, récolte perdue…" />
          <p className="mt-1 text-sm text-muted-foreground">La commande sera close. Ses bons ne changent pas.</p>
        </div>
      )}
      {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
      <Button type="submit" disabled={envoi}>{choix === "reporter" ? "Reporter le reste" : "Solder le reste"}</Button>
    </form>
  )
}

export function CommandesClients() {
  const peutEcrire = usePeutEcrire()
  const { toast } = useToast()
  const [tableau, setTableau] = React.useState<TableauCommandes | null>(null)
  const [erreur, setErreur] = React.useState("")
  const [version, setVersion] = React.useState(0)
  const [saisie, setSaisie] = React.useState<{ cle: string; commande?: CommandeVue } | null>(null)
  const [enCours, setEnCours] = React.useState("")
  const [reste, setReste] = React.useState<CommandeVue | null>(null)
  // Changée ailleurs pendant la saisie : la fenêtre reprend la commande relue, le motif reste.
  const resteAJour = reste && (tableau?.semaines.flatMap((s) => s.commandes).find((c) => c.id === reste.id) ?? reste)

  React.useEffect(() => {
    let actif = true
    requete<TableauCommandes>(API)
      .then((t) => { if (actif) { setTableau(t); setErreur("") } })
      // Le tableau déjà affiché reste : une saisie ouverte ne disparaît pas avec la connexion.
      .catch((e: Error) => { if (actif) setErreur(e.message) })
    return () => { actif = false }
  }, [version])
  const actualiser = () => setVersion((v) => v + 1)
  const fermerSaisie = () => {
    setSaisie(null)
    actualiser()
  }

  async function enregistrer(contenu: ContenuCommande & { confirmee: boolean }) {
    if (!saisie) return
    const { cle, commande } = saisie
    // Ce qu'une commande réduite ne garde plus de côté : dit à l'enregistrement, pour que les caisses soient revues.
    let liberes: LotsRendus = []
    try {
      if (commande) liberes = (await requete<{ liberes?: LotsRendus } | undefined>(`${API}/${commande.id}`, "PUT", { ...contenu, versionLue: commande.version }))?.liberes ?? []
      else await requete(API, "POST", { ...contenu, cle })
      // « Déjà confirmée » se coche à la création seulement : gardée quand la
      // création s'est finie par une correction (réponse du premier envoi perdue).
      if (commande?.statut === "a_confirmer" && contenu.confirmee) await requete(`${API}/${commande.id}`, "PATCH", { statut: "confirmee" })
    } catch (e) {
      const refus = e as Error & { code?: string; versionActuelle?: number }
      if (!commande && refus.code === "COMMANDE_DEJA_CREEE") {
        // La suite corrige la commande du premier envoi au lieu d'en créer une autre.
        const premiere = await requete<CommandeVue>(`${API}/${cle}`)
        setSaisie({ cle, commande: premiere })
        actualiser()
        throw new Error(`${refus.message} Enregistrez de nouveau pour la remplacer par ce qui est affiché ici, ou fermez cette fenêtre pour garder la première version.`)
      }
      if (!commande || refus.code !== "MODIFIE_AILLEURS" || typeof refus.versionActuelle !== "number") {
        // Réponse perdue : la commande est peut-être enregistrée.
        actualiser()
        throw e
      }
      // La saisie reste ouverte ; un second enregistrement l'impose.
      setSaisie({ cle, commande: { ...commande, version: refus.versionActuelle } })
      actualiser()
      throw new Error(`${refus.message} Enregistrez de nouveau pour garder votre saisie, ou fermez cette fenêtre pour voir la commande à jour.`)
    }
    setSaisie(null)
    toast(liberes.length
      ? { title: "Commande enregistrée, caisses à revoir", description: `${enListe(liberes)} mis de côté ${liberes.length > 1 || liberes[0].quantite > 1 ? "sont libérés" : "est libéré"} : la commande en demande moins, ou ${liberes.length > 1 || liberes[0].quantite > 1 ? "ils ne sont plus libres" : "il n’est plus libre"} à sa nouvelle date. Vérifiez ses caisses dans « Préparer les livraisons ».`, duration: 20_000 }
      : { title: "Commande enregistrée" })
    actualiser()
  }

  async function changerStatut(c: CommandeVue, statut: StatutCommande) {
    if (enCours) return
    if (statut === "annulee" && !await confirmDialog(`La commande de ${c.clientNom} ne comptera plus. Vous pourrez la rouvrir depuis les commandes passées.`, { title: "Annuler cette commande ?", confirmLabel: "Annuler la commande", cancelLabel: "Revenir" })) return
    setEnCours(c.id)
    try {
      const aReaffecter = (await requete<{ aReaffecter?: LotsRendus } | undefined>(`${API}/${c.id}`, "PATCH", { statut, versionLue: c.version }))?.aReaffecter ?? []
      // Rouverte, la commande ne reprend de ses anciennes caisses que ce qui est encore libre : le reste se dit.
      toast(aReaffecter.length
        ? { title: `Commande de ${c.clientNom} : ${LIBELLES_STATUT_COMMANDE[statut].toLowerCase()}, lots à réaffecter`, description: `${enListe(aReaffecter)} de ses anciennes caisses ${aReaffecter.length > 1 || aReaffecter[0].quantite > 1 ? "ne sont plus libres" : "n’est plus libre"} : réservé depuis pour une autre commande, ou en trop. Choisissez d’autres lots dans « Préparer les livraisons ».`, duration: 20_000 }
        : { title: `Commande de ${c.clientNom} : ${LIBELLES_STATUT_COMMANDE[statut].toLowerCase()}` })
    } catch (e) {
      toast({ variant: "destructive", title: "Rien n’a été changé", description: e instanceof Error ? e.message : undefined })
    } finally {
      setEnCours("")
      actualiser()
    }
  }

  /** Suite donnée au reste ; l'erreur s'affiche dans la fenêtre, qui reste ouverte. */
  async function suiteDuReste(c: CommandeVue, corps: object, titre: string) {
    let aReaffecter: LotsRendus = []
    try {
      aReaffecter = (await requete<{ aReaffecter?: LotsRendus } | undefined>(`${API}/${c.id}`, "PATCH", { ...corps, versionLue: c.version }))?.aReaffecter ?? []
    } catch (e) {
      actualiser()
      throw e
    }
    setReste(null)
    // Reportée à un jour où ses caisses ne sont plus libres (lot réservé depuis, ou qui ne se garde pas jusque-là) : dit ici.
    toast(aReaffecter.length
      ? { title: `${titre}, lots à réaffecter`, description: `${enListe(aReaffecter)} de ses caisses ${aReaffecter.length > 1 || aReaffecter[0].quantite > 1 ? "ne sont plus libres" : "n’est plus libre"} à cette date. Choisissez d’autres lots dans « Préparer les livraisons ».`, duration: 20_000 }
      : { title: titre })
    actualiser()
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <h1 className="text-2xl font-bold">Commandes à livrer</h1>
          <p className="text-sm text-muted-foreground">
            Pour chaque jour de livraison, Gleba compte les lots encore vendables ce jour-là et les récoltes prévues. Les commandes confirmées se servent d’abord. Une récolte de plusieurs semaines est répartie à parts égales.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild><Link href="/maraichage/planification/commandes/preparation">Préparer les livraisons</Link></Button>
          <Button disabled={!peutEcrire || !tableau} onClick={() => setSaisie({ cle: crypto.randomUUID() })}>Nouvelle commande</Button>
        </div>
      </div>

      {erreur && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {erreur}<Button variant="outline" size="sm" onClick={actualiser}>Réessayer</Button>
        </div>
      )}
      {!tableau && !erreur && <Skeleton className="h-48 w-full" />}
      {tableau?.semaines.length === 0 && (
        <Card><CardContent className="p-6 text-sm text-muted-foreground">Aucune commande à livrer. Notez ici ce que vos clients vous demandent : Gleba vous dira si vos récoltes suffiront.</CardContent></Card>
      )}
      {tableau?.semaines.map((s) => (
        <Card key={s.lundi}>
          <CardHeader className="pb-2"><CardTitle className="text-lg">{titreSemaine(s.lundi)}</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {s.besoins.length > 0 && <ul aria-label="Produits commandés" className="divide-y">{s.besoins.map((b) => <Besoin key={`${b.jour}|${b.especeId}|${b.unite}`} b={b} />)}</ul>}
            <ul aria-label="Commandes" className="space-y-2">
              {s.commandes.map((c) => (
                <FicheCommande key={c.id} c={c}>
                  {peutEcrire && <>
                    {c.statut === "a_confirmer" && <Button size="sm" disabled={!!enCours} onClick={() => void changerStatut(c, "confirmee")}>Confirmer</Button>}
                    {c.statut === "confirmee" && c.suivi.some((p) => p.aPreparer > 0) && <Button size="sm" variant={c.bons.length ? "default" : "outline"} asChild><Link href={`/comptabilite/factures?tab=livraisons&commande=${c.id}`}>{c.bons.length ? "Préparer le bon du reste" : "Préparer le bon de livraison"}</Link></Button>}
                    {c.statut === "confirmee" && !c.bons.some(bonALivrer) && (!c.bons.length || c.suivi.every((p) => p.reste === 0)) && <Button size="sm" variant="outline" disabled={!!enCours} onClick={() => void changerStatut(c, "livree")}>Marquer livrée</Button>}
                    {c.bons.length > 0 && !c.bons.some(bonALivrer) && c.suivi.some((p) => p.reste > 0) && <Button size="sm" variant="outline" disabled={!!enCours} onClick={() => setReste(c)}>Reporter ou solder le reste</Button>}
                    <Button size="sm" variant="outline" disabled={!!enCours} onClick={() => setSaisie({ cle: c.id, commande: c })}>Modifier</Button>
                    {!c.bons.length && <Button size="sm" variant="ghost" disabled={!!enCours} onClick={() => void changerStatut(c, "annulee")}>Annuler</Button>}
                  </>}
                </FicheCommande>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
      {tableau && tableau.semaines.length > 0 && <p className="text-sm text-muted-foreground">« Marquer livrée » ne retire rien du stock. Le bon de livraison le fait, pour les produits reliés à un lot. Vous pouvez livrer une commande en plusieurs bons.</p>}

      <Dialog open={!!reste} onOpenChange={(ouvert) => { if (!ouvert) setReste(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reste à livrer</DialogTitle>
            <DialogDescription>{resteAJour?.clientNom}</DialogDescription>
          </DialogHeader>
          {resteAJour && tableau && (
            <ResteDeCommande c={resteAJour} aujourdhui={tableau.aujourdhui}
              onReporter={(dateLivraison) => suiteDuReste(resteAJour, { dateLivraison }, `Reste reporté au ${jourLong(dateLivraison)}`)}
              onSolder={(motif) => suiteDuReste(resteAJour, { statut: "livree", motif }, `Commande de ${resteAJour.clientNom} soldée`)} />
          )}
        </DialogContent>
      </Dialog>

      <CommandesPassees version={version} enCours={!!enCours} onRouvrir={peutEcrire ? (c) => void changerStatut(c, c.statut === "annulee" ? "a_confirmer" : "confirmee") : undefined} />

      <Dialog open={!!saisie} onOpenChange={(ouvert) => { if (!ouvert) fermerSaisie() }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{saisie?.commande ? "Modifier la commande" : "Nouvelle commande"}</DialogTitle>
            <DialogDescription>Les produits proposés sont ceux que vous avez en stock ou en culture.</DialogDescription>
          </DialogHeader>
          {saisie && tableau && <FormulaireCommande initiale={saisie.commande} produits={tableau.produits} aujourdhui={tableau.aujourdhui} onEnregistrer={enregistrer} onFermer={fermerSaisie} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Commandes livrées ou annulées, chargées à l'ouverture, filtrables par client. */
function CommandesPassees({ version, enCours, onRouvrir }: { version: number; enCours: boolean; onRouvrir?: (c: CommandeVue) => void }) {
  const [ouvert, setOuvert] = React.useState(false)
  const [commandes, setCommandes] = React.useState<CommandeVue[] | null>(null)
  const [erreur, setErreur] = React.useState("")
  const [client, setClient] = React.useState("")

  React.useEffect(() => {
    if (!ouvert) return
    let actif = true
    requete<CommandeVue[]>(`${API}?historique=1`)
      .then((d) => { if (actif) { setCommandes(d); setErreur("") } })
      .catch((e: Error) => { if (actif) setErreur(e.message) })
    return () => { actif = false }
  }, [ouvert, version])

  const noms = [...new Set((commandes ?? []).map((c) => c.clientNom))].sort((a, b) => a.localeCompare(b, "fr"))
  const choisi = noms.includes(client) ? client : ""
  const visibles = (commandes ?? []).filter((c) => !choisi || c.clientNom === choisi)
  return (
    <details className="rounded-lg border bg-white p-4" onToggle={(e) => setOuvert(e.currentTarget.open)}>
      <summary className="cursor-pointer font-medium">Commandes passées</summary>
      <div className="mt-3 space-y-3">
        {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
        {!commandes && !erreur && <Skeleton className="h-16 w-full" />}
        {commandes?.length === 0 && <p className="text-sm text-muted-foreground">Aucune commande livrée ou annulée.</p>}
        {noms.length > 1 && (
          <div className="max-w-xs">
            <Label htmlFor="commandes-client">Client</Label>
            <SelectNatif id="commandes-client" value={choisi} onChange={(e) => setClient(e.target.value)}>
              <option value="">Tous les clients</option>
              {noms.map((n) => <option key={n} value={n}>{n}</option>)}
            </SelectNatif>
          </div>
        )}
        <ul className="space-y-2">
          {visibles.map((c) => (
            <FicheCommande key={c.id} c={c}>
              {onRouvrir && <Button size="sm" variant="outline" disabled={enCours} onClick={() => onRouvrir(c)}>Rouvrir</Button>}
            </FicheCommande>
          ))}
        </ul>
        {commandes?.length === 100 && <p className="text-sm text-muted-foreground">Les 100 commandes les plus récentes sont affichées.</p>}
      </div>
    </details>
  )
}
