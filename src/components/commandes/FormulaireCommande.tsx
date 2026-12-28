"use client"

/** Saisie d'une commande (#14) : client, jour de livraison, produits. Toujours dans un dialogue. */
import * as React from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import { SelectNatif } from "@/components/ui/select-natif"
import { contenuCommandeSchema, type ContenuCommande } from "@/lib/commandes/regles"
import type { CommandeVue, ProduitProposable } from "@/lib/commandes/service"
import { optionsClients, type FicheAChoisir } from "@/lib/comptabilite/rattachement-client"
import { UNITES_QUANTITE, libelleUniteQuantite, type UniteQuantite } from "@/lib/recolte/projection"
import { enVirgule, lireNombreSaisi } from "@/lib/saisie/nombre"

const AUTRE = "__autre__"
type LigneSaisie = { cle: string; choix: string; produit: string; quantite: string; unite: UniteQuantite }
const ligneVide = (): LigneSaisie => ({ cle: crypto.randomUUID(), choix: "", produit: "", quantite: "", unite: "kg" })

export function FormulaireCommande({ initiale, produits, aujourdhui, onEnregistrer, onFermer }: {
  initiale?: CommandeVue
  produits: ProduitProposable[]
  aujourdhui: string
  onEnregistrer: (contenu: ContenuCommande & { confirmee: boolean }) => Promise<void>
  onFermer: () => void
}) {
  const [clients, setClients] = React.useState<FicheAChoisir[] | null>(null)
  const [erreurClients, setErreurClients] = React.useState("")
  const [clientId, setClientId] = React.useState(String(initiale?.clientId ?? ""))
  const [date, setDate] = React.useState(initiale?.dateLivraison ?? "")
  const [notes, setNotes] = React.useState(initiale?.notes ?? "")
  const [tournee, setTournee] = React.useState(initiale?.tournee ?? "")
  const [confirmee, setConfirmee] = React.useState(false)
  const [lignes, setLignes] = React.useState<LigneSaisie[]>(() =>
    initiale?.lignes.map((l) => ({
      cle: crypto.randomUUID(),
      choix: l.especeId ?? AUTRE,
      produit: l.especeId ? "" : l.produit,
      quantite: enVirgule(String(l.quantite)),
      unite: l.unite,
    })) ?? [ligneVide()],
  )
  const [erreur, setErreur] = React.useState("")
  const [envoi, setEnvoi] = React.useState(false)

  React.useEffect(() => {
    let actif = true
    fetch("/api/comptabilite/clients?actif=true")
      .then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(r.status === 403 ? "Votre accès n’ouvre pas les fiches clients. Demandez-le au propriétaire de l’exploitation." : j.error || "La liste des clients n’a pas pu être chargée.")
        return j.data as FicheAChoisir[]
      })
      .then((fiches) => { if (actif) setClients(fiches) })
      .catch((e: Error) => { if (actif) { setClients([]); setErreurClients(e.message) } })
    return () => { actif = false }
  }, [])

  const options = optionsClients(clients ?? [])
  // Client mis en sommeil depuis la commande : elle le garde.
  const sommeil = initiale?.clientId && clients && !clients.some((c) => c.id === initiale.clientId) ? initiale : null
  const changer = (cle: string, champs: Partial<LigneSaisie>) =>
    setLignes((ls) => ls.map((l) => (l.cle === cle ? { ...l, ...champs } : l)))

  async function soumettre(event: React.FormEvent) {
    event.preventDefault()
    if (envoi) return
    const lu = contenuCommandeSchema.safeParse({
      clientId: clientId ? Number(clientId) : undefined,
      dateLivraison: date,
      notes,
      tournee,
      lignes: lignes.map((l) => ({
        especeId: l.choix && l.choix !== AUTRE ? l.choix : null,
        produit: l.choix === AUTRE ? l.produit : "",
        quantite: lireNombreSaisi(l.quantite) ?? undefined,
        unite: l.unite,
      })),
    })
    if (!lu.success) return setErreur(lu.error.issues[0]?.message ?? "Vérifiez la saisie")
    setErreur("")
    setEnvoi(true)
    try {
      await onEnregistrer({ ...lu.data, confirmee })
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Enregistrement impossible")
      setEnvoi(false)
    }
  }

  return (
    <form onChange={() => setErreur("")} onSubmit={soumettre} noValidate className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="commande-client">Client *</Label>
          <SelectNatif id="commande-client" value={clientId} onChange={(e) => setClientId(e.target.value)} disabled={!clients}>
            <option value="">{clients ? "Choisir un client" : "Chargement…"}</option>
            {sommeil && <option value={sommeil.clientId!}>{sommeil.clientNom}</option>}
            {options.map(({ client, label }) => <option key={client.id} value={client.id}>{label}</option>)}
          </SelectNatif>
          {erreurClients
            ? <p role="alert" className="mt-1 text-sm text-red-700">{erreurClients}</p>
            : <Link href="/comptabilite/clients" className="mt-1 inline-block text-sm text-primary underline">Gérer les fiches clients</Link>}
        </div>
        <div>
          <Label htmlFor="commande-date">À livrer le *</Label>
          <Input id="commande-date" type="date" required min={initiale ? undefined : aujourdhui} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>

      <div className="space-y-3">
        {lignes.map((l, i) => (
          <fieldset key={l.cle} className="grid grid-cols-2 gap-3 rounded-lg border bg-slate-50 p-3">
            <legend className="px-1 text-sm font-medium">Produit {i + 1}</legend>
            <div className="col-span-2">
              <Label htmlFor={`${l.cle}-choix`}>Produit *</Label>
              <SelectNatif
                id={`${l.cle}-choix`}
                value={l.choix}
                onChange={(e) => {
                  const produit = produits.find((p) => p.especeId === e.target.value)
                  changer(l.cle, { choix: e.target.value, ...(produit && { unite: produit.unite }) })
                }}
              >
                <option value="">Choisir un produit</option>
                {produits.map((p) => <option key={p.especeId} value={p.especeId}>{p.nom}</option>)}
                <option value={AUTRE}>Autre produit (sans comparaison)</option>
              </SelectNatif>
            </div>
            {l.choix === AUTRE && (
              <div className="col-span-2">
                <Label htmlFor={`${l.cle}-produit`}>Nom du produit *</Label>
                <Input id={`${l.cle}-produit`} maxLength={120} value={l.produit} onChange={(e) => changer(l.cle, { produit: e.target.value })} placeholder="Miel, confiture…" />
              </div>
            )}
            <div>
              <Label htmlFor={`${l.cle}-quantite`}>Quantité *</Label>
              <ChampDecimal id={`${l.cle}-quantite`} value={l.quantite} onValeur={(quantite) => changer(l.cle, { quantite })} />
            </div>
            <div>
              <Label htmlFor={`${l.cle}-unite`}>Unité</Label>
              <SelectNatif id={`${l.cle}-unite`} value={l.unite} onChange={(e) => changer(l.cle, { unite: e.target.value as UniteQuantite })}>
                {UNITES_QUANTITE.map((u) => <option key={u} value={u}>{libelleUniteQuantite(u)}</option>)}
              </SelectNatif>
            </div>
            {lignes.length > 1 && (
              <Button type="button" variant="ghost" size="sm" className="col-span-2 justify-self-start" aria-label={`Retirer le produit ${i + 1}`} onClick={() => setLignes((ls) => ls.filter((x) => x.cle !== l.cle))}>
                Retirer
              </Button>
            )}
          </fieldset>
        ))}
        <Button type="button" variant="outline" disabled={lignes.length >= 50} onClick={() => setLignes((ls) => [...ls, ligneVide()])}>Ajouter un produit</Button>
      </div>

      <div>
        <Label htmlFor="commande-tournee">Tournée</Label>
        <Input id="commande-tournee" maxLength={60} value={tournee} onChange={(e) => setTournee(e.target.value)} placeholder="Restaurants du mardi…" />
      </div>
      <div>
        <Label htmlFor="commande-notes">Note</Label>
        <Textarea id="commande-notes" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      {!initiale && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4" checked={confirmee} onChange={(e) => setConfirmee(e.target.checked)} />
          Le client a déjà confirmé
        </label>
      )}
      {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={envoi || !clients}>{envoi ? "Enregistrement…" : "Enregistrer"}</Button>
        <Button type="button" variant="outline" disabled={envoi} onClick={onFermer}>Annuler</Button>
      </div>
    </form>
  )
}
