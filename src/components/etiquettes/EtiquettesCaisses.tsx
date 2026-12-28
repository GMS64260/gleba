"use client"

import * as React from "react"
import Link from "next/link"
import { Printer } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ouvrirApercu } from "@/lib/apercu-document"
import { lireReglages, MAX_NOM_PRODUIT, repartirEnCaisses, texteQuantite, type LotEtiquette, quantiteDeLaCaisse } from "@/lib/etiquettes/caisse"
import { prixUnitaireAvecDevise } from "@/lib/etiquettes/prix"
import { formatQuantite } from "@/lib/recolte/quantites"
import { libelleUniteQuantite } from "@/lib/recolte/projection"
import { enVirgule, lireNombreSaisi, versChampNombre } from "@/lib/saisie/nombre"

interface Props {
  /** `/api/recoltes/12` ou `/api/arbres/recoltes/12`. */
  api: string
  /** Quantité du lot, pour proposer le nombre de caisses. */
  quantite: number
  /** Ce que lit un lecteur d'écran : « Tomate, 27/12/2026 ». */
  nom: string
  className?: string
}

/** Bouton « Étiquettes » d'un lot récolté, et sa fenêtre de réglage. */
export function EtiquettesCaisses({ api, quantite, nom, className }: Props) {
  const [ouvert, setOuvert] = React.useState(false)
  return (
    <>
      <Button type="button" variant="outline" size="sm" className={className} aria-label={`Étiquettes de caisses : ${nom}`} onClick={() => setOuvert(true)}>
        <Printer className="mr-1 h-4 w-4" aria-hidden="true" />
        Étiquettes
      </Button>
      <Dialog open={ouvert} onOpenChange={setOuvert}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Étiquettes de caisses</DialogTitle>
            <DialogDescription>Une étiquette par caisse, huit par feuille A4.</DialogDescription>
          </DialogHeader>
          {ouvert && <Reglages api={api} quantiteLot={quantite} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

type Etat = { lot: LotEtiquette } | { erreur: string; lien?: string } | null

function Reglages({ api, quantiteLot }: { api: string; quantiteLot: number }) {
  const uid = React.useId()
  const [etat, setEtat] = React.useState<Etat>(null)
  const [produit, setProduit] = React.useState("")
  const [quantite, setQuantite] = React.useState("")
  // `null` : le nombre suit la quantité par caisse tant qu'on ne l'a pas choisi.
  const [nombre, setNombre] = React.useState<string | null>(null)
  const [prix, setPrix] = React.useState("")
  const [refus, setRefus] = React.useState<{ champ: string; erreur: string } | null>(null)

  React.useEffect(() => {
    const controleur = new AbortController()
    fetch(`${api}/etiquettes`, { signal: controleur.signal })
      .then(async (reponse) => {
        const corps = await reponse.json().catch(() => null)
        if (controleur.signal.aborted) return
        if (!reponse.ok || !corps) {
          setEtat({ erreur: corps?.error ?? "Impossible de préparer les étiquettes. Réessayez.", lien: corps?.lien })
          return
        }
        setEtat({ lot: corps })
        setProduit(corps.produit)
        setPrix(enVirgule(versChampNombre(corps.prix)))
      })
      .catch(() => {
        if (!controleur.signal.aborted) setEtat({ erreur: "Connexion impossible. Vérifiez votre réseau, puis rouvrez cette fenêtre." })
      })
    return () => controleur.abort()
  }, [api])

  if (!etat) return <p className="py-6 text-sm text-muted-foreground" role="status">Chargement…</p>
  if ("erreur" in etat) {
    return (
      <div role="alert" className="space-y-3 text-sm">
        <p className="text-red-700">{etat.erreur}</p>
        {etat.lien && <Button asChild size="sm"><Link href={etat.lien}>Ouvrir la fiche de l&apos;exploitation</Link></Button>}
      </div>
    )
  }

  const { lot } = etat
  const parCaisse = lireNombreSaisi(quantite)
  const partage = parCaisse && Number.isFinite(parCaisse) ? repartirEnCaisses(quantiteLot, parCaisse) : null
  const nombreSaisi = nombre ?? String(partage?.nombre ?? 1)
  // La dernière caisse n'est entamée que si l'on étiquette le lot entier.
  const derniere = partage && String(partage.nombre) === nombreSaisi.trim() ? partage.derniere : null
  const lecture = lireReglages({ produit, nombre: nombreSaisi, quantite, derniere: versChampNombre(derniere), prix }, lot.unite)

  const imprimer = (event: React.FormEvent) => {
    event.preventDefault()
    // La fenêtre s'ouvre aussi depuis une fiche en cours de saisie.
    event.stopPropagation()
    if (!lecture.ok) {
      setRefus(lecture)
      document.getElementById(`${uid}-${lecture.champ}`)?.focus()
      return
    }
    const r = lecture.reglages
    const params = new URLSearchParams({ format: "pdf", produit: r.produit, nombre: String(r.nombre) })
    if (r.quantite !== null) params.set("quantite", String(r.quantite))
    if (r.derniere !== null) params.set("derniere", String(r.derniere))
    if (r.prix !== null) params.set("prix", String(r.prix))
    ouvrirApercu(`${api}/etiquettes?${params}`, `Étiquettes ${r.produit}, lot ${lot.numeroLot}`)
  }

  const champ = (cle: "produit" | "quantite" | "nombre" | "prix") => ({
    id: `${uid}-${cle}`,
    "aria-invalid": refus?.champ === cle || undefined,
    "aria-describedby": refus?.champ === cle ? `${uid}-refus` : undefined,
  })
  const changer = (suite: (texte: string) => void) => (texte: string) => { setRefus(null); suite(texte) }
  const unites = libelleUniteQuantite(lot.unite, 2)

  return (
    <form onSubmit={imprimer} className="space-y-4" noValidate>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2 space-y-1">
          <Label htmlFor={`${uid}-produit`}>Nom du produit</Label>
          <Input {...champ("produit")} maxLength={MAX_NOM_PRODUIT} autoComplete="off" value={produit} onChange={(e) => changer(setProduit)(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${uid}-quantite`}>{lot.unite === "kg" ? "Poids par caisse (kg)" : `Par caisse (${unites})`}</Label>
          <ChampDecimal {...champ("quantite")} value={quantite} onValeur={changer(setQuantite)} placeholder="à la main" />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${uid}-nombre`}>Nombre d&apos;étiquettes</Label>
          <Input {...champ("nombre")} inputMode="numeric" autoComplete="off" value={nombreSaisi} onChange={(e) => changer(setNombre)(e.target.value)} />
        </div>
        <div className="col-span-2 space-y-1">
          <Label htmlFor={`${uid}-prix`}>Prix affiché, en {lot.devise === "XPF" ? "F" : "€"} par {libelleUniteQuantite(lot.unite, 1)} (facultatif)</Label>
          <ChampDecimal {...champ("prix")} value={prix} onValeur={changer(setPrix)} placeholder="sans prix" />
        </div>
      </div>

      <p className="text-sm text-muted-foreground" role="status">
        {partage
          ? `Lot de ${formatQuantite(quantiteLot, lot.unite)} : ${partage.nombre} caisse${partage.nombre > 1 ? "s" : ""}${partage.derniere === null ? "" : `, la dernière de ${formatQuantite(partage.derniere, lot.unite)}`}.`
          : `Lot de ${formatQuantite(quantiteLot, lot.unite)}. Sans ${lot.unite === "kg" ? "poids" : "quantité"}, une ligne reste à remplir au stylo.`}
      </p>
      {refus && <p id={`${uid}-refus`} role="alert" className="text-sm text-red-700">{refus.erreur}</p>}
      {lot.remarques.map((remarque) => (
        <p key={remarque} className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          {remarque} <Link className="underline" href="/parametres/exploitation">Compléter</Link>
        </p>
      ))}

      <Modele lot={lot} produit={produit} quantite={lecture.ok ? quantiteDeLaCaisse(lecture.reglages, 0) : null} prix={lecture.ok ? lecture.reglages.prix : null} />

      <Button type="submit" className="w-full">
        <Printer className="mr-2 h-4 w-4" aria-hidden="true" />
        Voir et imprimer
      </Button>
    </form>
  )
}

/** L'étiquette telle qu'elle sortira, au QR code près. */
function Modele({ lot, produit, quantite, prix }: { lot: LotEtiquette; produit: string; quantite: number | null; prix: number | null }) {
  const precision = [lot.variete, lot.categorie].filter(Boolean).join(" · ")
  return (
    <figure aria-label="Modèle d'étiquette" className="rounded-lg border border-dashed border-slate-400 bg-white p-3 text-xs text-slate-900">
      <p className="break-words text-lg font-bold leading-tight">{produit}</p>
      {precision && <p className="text-slate-600">{precision}</p>}
      <p className="my-2 flex flex-wrap justify-between gap-x-4 text-base font-bold">
        <span>{texteQuantite(quantite, lot.unite)}</span>
        {prix !== null && <span>{prixUnitaireAvecDevise(prix, lot.devise, lot.unite)}</span>}
      </p>
      <p>Récolté le {lot.recolteLe.split("-").reverse().join("/")}</p>
      <p className="break-all font-semibold">Lot {lot.numeroLot}</p>
      <p>Origine : {lot.origine}</p>
      <p className="mt-1 font-semibold">{lot.producteur}</p>
      <p className="text-slate-600">{lot.adresse}</p>
      {lot.bio && <p className="font-semibold text-green-700">{lot.bio}</p>}
    </figure>
  )
}
