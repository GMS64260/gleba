"use client"

/** Suivi d'un lot : son origine, ce qu'il en reste, à qui il est parti, et son blocage. */

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { FileSpreadsheet, Printer } from "lucide-react"
import { GesteBlocage, type Geste } from "@/components/blocage/GesteBlocage"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ListeRepliable } from "@/components/ui/liste-repliable"
import { Skeleton } from "@/components/ui/skeleton"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { useChargement } from "@/hooks/use-chargement"
import { hrefLot, LIBELLES_LOT, lireRefLot } from "@/lib/blocage/blocage"
import { quantiteTrace, regrouperDestinataires, soldeLot, type LotTrace, type SortieTrace, type TraceLot } from "@/lib/blocage/trace"
import { jourAffiche } from "@/lib/jour-civil"

const cle = (l: LotTrace) => `${l.type}:${l.id}`

function Quantites({ lot, sorties, transforme }: { lot: LotTrace; sorties: SortieTrace[]; transforme: number }) {
  const s = soldeLot(lot, sorties, transforme)
  const lignes: [string, number][] = [[lot.type === "lait" ? "Collecté" : "Produit", lot.produit], ["Encore sur place", lot.restant], ["Dont en caisse", lot.enCaisse], ["Vendu", s.vendu], ["Transformé", s.transforme], ["Pertes et autres sorties", s.autres]]
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
      {/* Une traite rejoint le tank ou une fabrication : elle n’a pas de reste à elle. */}
      {lignes.filter(([, n], i) => i === 0 || (i === 1 && lot.type !== "lait") || n > 0).map(([titre, n]) => (
        <div key={titre}><dt className="text-muted-foreground">{titre}</dt><dd className="font-medium tabular-nums">{quantiteTrace(n, lot.unite)}</dd></div>
      ))}
    </dl>
  )
}

function LotLie({ lot, sens, retenu }: { lot: LotTrace; sens: string; retenu?: string }) {
  return (
    <li className="space-y-1 py-3 first:pt-0 last:pb-0">
      <Link href={hrefLot(lot)} className="font-medium underline-offset-2 hover:underline">{lot.nom}</Link>
      <p className="text-sm text-muted-foreground">
        {LIBELLES_LOT[lot.type]} du {jourAffiche(lot.date)}
        {lot.utilise && `. ${sens} : ${quantiteTrace(lot.utilise.quantite, lot.utilise.unite)}`}
        {lot.type !== "lait" && `. Encore sur place : ${quantiteTrace(lot.restant, lot.unite)}`}
      </p>
      {retenu && <p className="text-sm font-medium text-red-800">{retenu}</p>}
    </li>
  )
}

function Sortie({ s, nomLot }: { s: SortieTrace; nomLot: string | null }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2 text-sm">
      <span className="min-w-0 break-words">
        <span className="tabular-nums text-muted-foreground">{jourAffiche(s.date)}</span>{" "}
        {s.href && s.reference ? <Link href={s.href} className="text-primary underline underline-offset-2">{s.canal} {s.reference}</Link> : `${s.canal}${s.reference ? ` ${s.reference}` : ""}`}
        {nomLot && <span className="text-muted-foreground">, {nomLot}</span>}
        {s.aRemettre && <span className="font-medium text-amber-800"> À remettre</span>}
        {s.lien === "a_verifier" && <span className="text-amber-800"> Lien à vérifier</span>}
      </span>
      <span className="tabular-nums">{quantiteTrace(s.quantite, s.unite)}</span>
    </li>
  )
}

export function TraceDuLot() {
  const params = useSearchParams()
  const peutEcrire = usePeutEcrire()
  const [geste, setGeste] = React.useState<Geste | null>(null)
  const ref = lireRefLot(params.get("type"), params.get("id"))
  const adresse = ref ? `/api/tracabilite/lot?type=${ref.type}&id=${encodeURIComponent(ref.id)}` : null
  const { donnees, erreur, recharger } = useChargement<TraceLot | { refus: string }>(adresse, async (signal) => {
    const res = await fetch(adresse!, { signal })
    // Atelier fermé à ce membre ou lot disparu : réessayer n'y changerait rien.
    if (res.status === 403 || res.status === 404) return { refus: (await res.json().catch(() => null))?.error || "Lot introuvable" }
    if (!res.ok) throw new Error("lecture")
    return ((await res.json()) as { data: TraceLot }).data
  })

  if (!ref) return <main className="container mx-auto max-w-4xl px-4 py-6"><p>Ce lien ne désigne aucun lot. Ouvrez le suivi depuis la fiche du lot.</p></main>
  if (erreur) return <main className="container mx-auto max-w-4xl px-4 py-6"><EchecChargement message="Le suivi de ce lot n’a pas pu être chargé." onReessayer={() => void recharger()} /></main>
  if (donnees && "refus" in donnees) return <main className="container mx-auto max-w-4xl px-4 py-6"><p role="alert">{donnees.refus}</p></main>
  const t = donnees
  if (!t) return <main className="container mx-auto max-w-4xl space-y-4 px-4 py-6"><Skeleton className="h-10 w-72" /><Skeleton className="h-48 w-full" /></main>

  const noms = new Map([t.lot, ...t.derives].map((l) => [cle(l), l.nom]))
  const nomLot = (s: { lot: string }) => (t.derives.length && s.lot !== cle(t.lot) ? noms.get(s.lot) ?? null : null)
  const { connus, anonymes } = regrouperDestinataires(t.sorties)
  const sansNom = t.clientsVisibles ? anonymes : t.sorties.filter((s) => s.genre === "vente")
  const autres = t.sorties.filter((s) => s.genre === "autre")
  const actif = t.blocages.find((b) => !b.leveLe && b.lot?.type === t.lot.type && b.lot.id === t.lot.id)
  const transformeDe = (l: LotTrace) => (l.type === "fruit" ? t.derives.reduce((n, d) => n + (d.type === "transforme" ? d.utilise?.quantite ?? 0 : 0), 0) : 0)
  const aVerifier = t.sorties.some((s) => s.lien === "a_verifier")
  const derivable = t.lot.type === "lait" || t.lot.type === "fruit"

  return (
    <main className="container mx-auto max-w-4xl space-y-5 px-4 py-6">
      <div className="space-y-1">
        <Link href="/tracabilite" className="text-sm text-primary underline print:hidden">Traçabilité</Link>
        <h1 className="break-words text-2xl font-bold">{t.lot.nom}</h1>
        <p className="text-sm text-muted-foreground">{LIBELLES_LOT[t.lot.type]} du {jourAffiche(t.lot.date)}</p>
      </div>
      {t.retenus[cle(t.lot)] && <p role="status" className="rounded-md bg-red-50 p-3 text-sm font-medium text-red-900">{t.retenus[cle(t.lot)]}</p>}
      <div className="flex flex-wrap gap-2 print:hidden">
        {peutEcrire && (actif
          ? <Button onClick={() => setGeste({ genre: "lever", blocageId: actif.id, depuis: actif.date })}>Lever le blocage</Button>
          : <Button variant="destructive" onClick={() => setGeste({ genre: "bloquer", lot: { type: t.lot.type, id: t.lot.id }, derivable })}>Bloquer ce lot</Button>)}
        {t.clientsVisibles && <Button asChild variant="outline"><a href={`${adresse}&format=csv`}><FileSpreadsheet className="mr-2 h-4 w-4" aria-hidden="true" />Tableur</a></Button>}
        <Button variant="outline" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" aria-hidden="true" />Imprimer</Button>
      </div>

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-lg">Quantités</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <Quantites lot={t.lot} sorties={t.sorties} transforme={transformeDe(t.lot)} />
          {t.inconnus.length > 0 && <ul className="space-y-1 text-sm text-amber-800">{t.inconnus.map((i) => <li key={i}>{i}</li>)}</ul>}
        </CardContent>
      </Card>

      {t.preparations.length > 0 && (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-lg">Préparations ouvertes</CardTitle></CardHeader>
          <CardContent>
            <p className="mb-2 text-sm text-muted-foreground">Ces documents comptent sur le lot. Tant qu’il est bloqué, ils ne peuvent pas être livrés avec lui.{t.preparations.some((p) => p.possible) && " « Peut-être ce lot » : la commande porte sur tout votre stock, un autre lot peut la servir."}</p>
            <ul className="divide-y">{t.preparations.map((p) => (
              <li key={p.cle} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2 text-sm">
                <span className="min-w-0 break-words"><Link href={p.href} className="text-primary underline underline-offset-2">{p.canal} {p.reference}</Link>{p.client && `, ${p.client}`}{nomLot(p) && <span className="text-muted-foreground">, {nomLot(p)}</span>}{p.possible && <span className="text-amber-800"> Peut-être ce lot</span>}</span>
                {p.quantite != null && <span className="tabular-nums">{quantiteTrace(p.quantite, p.unite)}</span>}
              </li>
            ))}</ul>
          </CardContent>
        </Card>
      )}

      {(t.sources.length > 0 || t.derives.length > 0) && (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-lg">Origine et produits issus</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            {t.sources.length > 0 && <section><h2 className="mb-2 font-medium">Vient de</h2><ul className="divide-y">{t.sources.map((l) => <LotLie key={cle(l)} lot={l} sens="Utilisé ici" retenu={t.blocages.some((b) => !b.leveLe && b.lot?.type === l.type && b.lot.id === l.id) ? "Lot bloqué" : undefined} />)}</ul></section>}
            {t.derives.length > 0 && <section><h2 className="mb-2 font-medium">A servi à fabriquer</h2><ul className="divide-y">{t.derives.map((l) => <LotLie key={cle(l)} lot={l} sens="Quantité passée dedans" retenu={t.retenus[cle(l)]} />)}</ul></section>}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-lg">Destinataires connus</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {!t.clientsVisibles && <p className="text-sm text-muted-foreground">Les noms des clients demandent l’accès à la comptabilité. Les quantités sont ci-dessous.</p>}
          {t.clientsVisibles && !connus.length && <p className="text-sm text-muted-foreground">Aucune vente à un client nommé.</p>}
          {aVerifier && <p className="text-sm text-amber-800">Lien à vérifier : Gleba a choisi le lot le plus ancien, ou la vente passe par un produit de la boutique. Le client a pu recevoir un autre lot.</p>}
          <ul className="divide-y"><ListeRepliable elements={connus} limite={10} nom="destinataires" enveloppe={(bouton) => <li className="py-2">{bouton}</li>}>
            {(c) => (
              <li key={`${c.client.nom}|${c.client.email}|${c.client.telephone}`} className="py-3 first:pt-0 last:pb-0">
                <p className="font-medium">{c.client.nom}</p>
                {(c.client.telephone || c.client.email) && <p className="flex flex-wrap gap-x-4 text-sm">{c.client.telephone && <a href={`tel:${c.client.telephone.replace(/\s/g, "")}`} className="inline-flex min-h-11 items-center text-primary underline sm:min-h-0">{c.client.telephone}</a>}{c.client.email && <a href={`mailto:${c.client.email}`} className="inline-flex min-h-11 items-center break-all text-primary underline sm:min-h-0">{c.client.email}</a>}</p>}
                <ul>{c.sorties.map((s) => <Sortie key={s.cle} s={s} nomLot={nomLot(s)} />)}</ul>
              </li>
            )}
          </ListeRepliable></ul>
        </CardContent>
      </Card>

      {sansNom.length > 0 && (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-lg">{t.clientsVisibles ? "Ventes sans nom" : "Ventes"}</CardTitle></CardHeader>
          <CardContent>
            {t.clientsVisibles && <p className="mb-2 text-sm text-muted-foreground">Personne à contacter : pensez à un affichage au marché ou à la boutique.</p>}
            <ul className="divide-y"><ListeRepliable elements={sansNom} limite={20} nom="ventes" enveloppe={(bouton) => <li className="py-2">{bouton}</li>}>{(s) => <Sortie key={s.cle} s={s} nomLot={nomLot(s)} />}</ListeRepliable></ul>
          </CardContent>
        </Card>
      )}
      {autres.length > 0 && (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-lg">Pertes et autres sorties</CardTitle></CardHeader>
          <CardContent><ul className="divide-y"><ListeRepliable elements={autres} limite={20} nom="sorties" enveloppe={(bouton) => <li className="py-2">{bouton}</li>}>{(s) => <Sortie key={s.cle} s={s} nomLot={nomLot(s)} />}</ListeRepliable></ul></CardContent>
        </Card>
      )}

      {t.blocages.length > 0 && (
        <Card>
          <CardHeader className="pb-3"><CardTitle className="text-lg">Journal des blocages</CardTitle></CardHeader>
          <CardContent><ul className="divide-y">{t.blocages.map((b) => <LigneJournal key={b.id} b={b} />)}</ul></CardContent>
        </Card>
      )}
      {geste && <GesteBlocage geste={geste} nom={t.lot.nom} onClose={() => setGeste(null)} onFait={() => void recharger()} />}
    </main>
  )
}

export function LigneJournal({ b, children }: { b: TraceLot["blocages"][number]; children?: React.ReactNode }) {
  return (
    <li className="space-y-1 py-3 text-sm first:pt-0 last:pb-0">
      <p className="font-medium">{b.lot ? <Link href={hrefLot(b.lot)} className="inline-flex min-h-11 items-center underline-offset-2 hover:underline sm:min-h-0">{b.nom}</Link> : `${b.nom} (lot supprimé)`}</p>
      <p className="break-words"><span className={b.leveLe ? "text-muted-foreground" : "font-medium text-red-800"}>Bloqué le {jourAffiche(b.date)}</span>{b.auteur && ` par ${b.auteur}`} : {b.motif}</p>
      {b.leveLe && <p className="break-words"><span className="font-medium text-green-800">Levé le {jourAffiche(b.leveLe)}</span>{b.auteurLevee && ` par ${b.auteurLevee}`} : {b.motifLevee}</p>}
      {children}
    </li>
  )
}
