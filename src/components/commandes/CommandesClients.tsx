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
import { SelectNatif } from "@/components/ui/select-natif"
import { Skeleton } from "@/components/ui/skeleton"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { useToast } from "@/hooks/use-toast"
import { LIBELLES_STATUT_COMMANDE, bonALivrer, estAHonorer, type ContenuCommande, type StatutCommande } from "@/lib/commandes/regles"
import type { BesoinVu, CommandeVue, TableauCommandes } from "@/lib/commandes/service"
import { confirmDialog } from "@/lib/global-dialog"
import { formatQuantite } from "@/lib/recolte/quantites"
import { FormulaireCommande } from "./FormulaireCommande"

const API = "/api/planification/commandes"

async function requete<T>(url: string, method = "GET", corps?: unknown): Promise<T> {
  const r = await fetch(url, { method, ...(corps !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) }) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(j.error || "La demande n’a pas abouti. Réessayez dans un instant."), { code: j.code as string | undefined, versionActuelle: j.versionActuelle as number | undefined })
  return j.data as T
}

const jour = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC", ...options })
const jourLong = (iso: string) => jour(iso, { weekday: "long", day: "numeric", month: "long" })
const titreSemaine = (lundi: string) => `Semaine du ${jour(lundi, { day: "numeric", month: "long", year: "numeric" })}`

function Besoin({ b }: { b: BesoinVu }) {
  const q = (n: number) => formatQuantite(n, b.unite)
  // Une culture doit en donner, sans qu'on sache combien : ce n'est pas un manque annoncé.
  const aEstimer = b.previsionInconnue && b.verdict === "manque"
  const [texte, couleur] = aEstimer ? [`Il manquera ${q(b.manque)}, sans compter la récolte à estimer`, "text-amber-800"] : {
    couvert: ["Couvert", "text-green-800"],
    si_garde: ["À vérifier : compte sur le reste des semaines d’avant", "text-amber-800"],
    manque: [`Il manquera ${q(b.manque)}`, "text-red-700"],
  }[b.verdict]
  const detail = [
    `${q(b.commande)} en commande${b.aConfirmer > 0 ? ` (dont ${q(b.aConfirmer)} à confirmer)` : ""}`,
    b.previsionInconnue ? `${b.prevu > 0 ? `${q(b.prevu)} au moins` : "quantité inconnue"} en récolte prévue` : `${q(b.prevu)} en récolte prévue`,
    b.stock > 0 && `${q(b.stock)} en stock`,
    b.garde > 0 && `${q(b.garde)} de reste`,
  ].filter(Boolean)
  return (
    <li className="py-2">
      <p className="flex flex-wrap justify-between gap-x-3 text-sm"><span className="font-medium">{b.nom}</span><span className={`font-medium ${couleur}`}>{texte}</span></p>
      <p className="text-sm text-muted-foreground">{detail.join(" · ")}</p>
      {b.previsionInconnue && <Link href={lienChezMoiEspece(b.especeId)} className="text-sm text-primary underline">Renseigner le rendement de l’espèce</Link>}
    </li>
  )
}

function FicheCommande({ c, children }: { c: CommandeVue; children?: React.ReactNode }) {
  return (
    <li className="space-y-2 rounded-lg border bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 break-words font-medium">{c.clientNom}</span>
        <Badge variant={c.statut === "confirmee" || c.statut === "livree" ? "default" : "outline"}>{LIBELLES_STATUT_COMMANDE[c.statut]}</Badge>
        {c.enRetard && <Badge variant="destructive">En retard</Badge>}
        <span className="text-sm text-muted-foreground first-letter:uppercase">{jourLong(c.dateLivraison)}</span>
      </div>
      <p className="break-words text-sm">{c.lignes.map((l) => `${l.produit} : ${formatQuantite(l.quantite, l.unite)}`).join(", ")}</p>
      {c.bon && (
        <p className="text-sm text-muted-foreground">
          <Link href={`/comptabilite/factures?tab=livraisons&document=${c.bon.id}`} className="text-primary underline">{c.bon.statut === "brouillon" ? "Bon de livraison en brouillon" : `Bon de livraison ${c.bon.numero}`}</Link>
          {estAHonorer(c.statut) && bonALivrer(c.bon) && " : la commande sera livrée quand vous marquerez ce bon livré."}
        </p>
      )}
      {c.notes && <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{c.notes}</p>}
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </li>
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
    try {
      await (commande ? requete(`${API}/${commande.id}`, "PUT", { ...contenu, versionLue: commande.version }) : requete(API, "POST", { ...contenu, cle }))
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
    toast({ title: "Commande enregistrée" })
    actualiser()
  }

  async function changerStatut(c: CommandeVue, statut: StatutCommande) {
    if (enCours) return
    if (statut === "annulee" && !await confirmDialog(`La commande de ${c.clientNom} ne comptera plus. Vous pourrez la rouvrir depuis les commandes passées.`, { title: "Annuler cette commande ?", confirmLabel: "Annuler la commande", cancelLabel: "Revenir" })) return
    setEnCours(c.id)
    try {
      await requete(`${API}/${c.id}`, "PATCH", { statut, versionLue: c.version })
      toast({ title: `Commande de ${c.clientNom} : ${LIBELLES_STATUT_COMMANDE[statut].toLowerCase()}` })
    } catch (e) {
      toast({ variant: "destructive", title: "Rien n’a été changé", description: e instanceof Error ? e.message : undefined })
    } finally {
      setEnCours("")
      actualiser()
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <h1 className="text-2xl font-bold">Commandes à livrer</h1>
          <p className="text-sm text-muted-foreground">
            Gleba compare vos commandes avec votre stock du jour et les récoltes prévues de vos cultures créées. Une récolte qui dure plusieurs semaines est répartie à parts égales. Une semaine passée ne compte plus : si la récolte a du retard, corrigez ses dates.
          </p>
        </div>
        <Button disabled={!peutEcrire || !tableau} onClick={() => setSaisie({ cle: crypto.randomUUID() })}>Nouvelle commande</Button>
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
            {s.besoins.length > 0 && <ul aria-label="Produits commandés" className="divide-y">{s.besoins.map((b) => <Besoin key={`${b.especeId}|${b.unite}`} b={b} />)}</ul>}
            <ul aria-label="Commandes" className="space-y-2">
              {s.commandes.map((c) => (
                <FicheCommande key={c.id} c={c}>
                  {peutEcrire && <>
                    {c.statut === "a_confirmer" && <Button size="sm" disabled={!!enCours} onClick={() => void changerStatut(c, "confirmee")}>Confirmer</Button>}
                    {c.statut === "confirmee" && !bonALivrer(c.bon) && <Button size="sm" disabled={!!enCours} onClick={() => void changerStatut(c, "livree")}>Marquer livrée</Button>}
                    {c.statut === "confirmee" && !c.bon && <Button size="sm" variant="outline" asChild><Link href={`/comptabilite/factures?tab=livraisons&commande=${c.id}`}>Préparer le bon de livraison</Link></Button>}
                    <Button size="sm" variant="outline" disabled={!!enCours} onClick={() => setSaisie({ cle: c.id, commande: c })}>Modifier</Button>
                    <Button size="sm" variant="ghost" disabled={!!enCours} onClick={() => void changerStatut(c, "annulee")}>Annuler</Button>
                  </>}
                </FicheCommande>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
      {tableau && tableau.semaines.length > 0 && <p className="text-sm text-muted-foreground">« Marquer livrée » ne retire rien du stock. Le bon de livraison le fait, pour les produits reliés à un lot. Le stock mis en vente dans votre boutique n’est pas compté ici.</p>}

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
