"use client"

/** Où cueillir un jour donné : les rangs à laisser, ceux à vérifier, les autres. Au téléphone et sur papier. */

import * as React from "react"
import Link from "next/link"
import { Printer } from "lucide-react"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { Skeleton } from "@/components/ui/skeleton"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { todayLocalISO } from "@/lib/format-utils"
import { jourEnLettres } from "@/lib/jour-civil"
import { nombreArbres } from "@/lib/verger/cible"
import { ETATS_CUEILLETTE, type EtatCueillette, type GroupeCueillette, type PassageCueillette as Passage, type TraitementCueillette } from "@/lib/verger/passage-cueillette"

const ETATS: Record<EtatCueillette, { titre: string; couleur: string }> = {
  laisser: { titre: "À laisser", couleur: "text-red-700" },
  verifier: { titre: "À vérifier avant de cueillir", couleur: "text-amber-800" },
  sans_delai: { titre: "Aucun délai connu", couleur: "text-green-800" },
}
const SANS_ESPECE = "Espèce non renseignée"
const jourCourt = (iso: string) => jourEnLettres(iso, { day: "numeric", month: "long" })
const jourLong = (iso: string) => jourEnLettres(iso, { weekday: "long", day: "numeric", month: "long", year: "numeric" })

function Arbres({ arbres }: { arbres: GroupeCueillette["arbres"] }) {
  return (
    <p className="break-words text-sm text-muted-foreground print:text-black">
      {arbres.map((a, i) => (
        <React.Fragment key={a.id}>{i > 0 && ", "}<Link href={`/verger/${a.id}`} className="underline-offset-2 hover:underline">{a.repere ? `${a.repere} ${a.nom}` : a.nom}</Link></React.Fragment>
      ))}
    </p>
  )
}

function Traitements({ traitements }: { traitements: TraitementCueillette[] }) {
  return (
    <ul className="space-y-1 text-sm">
      {traitements.map((t, i) => (
        <li key={i}>{t.nom}. {t.explication}{t.portee && ` ${t.portee}`}{" "}<Link href={t.href} className="text-primary underline print:hidden">Voir le traitement</Link></li>
      ))}
    </ul>
  )
}

/** Une seule date par groupe, et jamais « possible » tant qu'il reste une étiquette à lire. */
const echeance = (g: GroupeCueillette, titre: string) =>
  !g.des ? titre : g.puisVerifier ? `${titre}, puis à vérifier à partir du ${jourCourt(g.des)}` : `${titre}, cueillette possible le ${jourCourt(g.des)}`

function Groupe({ g }: { g: GroupeCueillette }) {
  const { titre, couleur } = ETATS[g.etat]
  const variete = g.href ? [g.espece, g.variete].filter(Boolean).join(" ") : null
  return (
    <li className="space-y-1 py-3 first:pt-0 last:pb-0 print:break-inside-avoid print:py-2">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-medium">
          <span aria-hidden="true" className="mr-2 hidden h-3 w-3 border border-black print:inline-block" />
          {g.href ? <Link href={g.href} className="underline-offset-2 hover:underline">{g.nom}</Link> : g.nom}
          <span className="font-normal text-muted-foreground print:text-black">, {variete && `${variete}, `}{nombreArbres(g.effectif)}</span>
        </span>
        <span className={`text-sm font-medium ${couleur}`}>{echeance(g, titre)}</span>
      </p>
      {g.arbres.length > 0 && <Arbres arbres={g.arbres} />}
      {g.traitements.length > 0 && <Traitements traitements={g.traitements} />}
    </li>
  )
}

export function PassageCueillette() {
  const [jour, setJour] = React.useState(() => todayLocalISO())
  const [espece, setEspece] = React.useState("")
  const { donnees: p, erreur, recharger } = useChargement<Passage>(jour ? `cueillette:${jour}` : null, (signal) => lireJson<{ data: Passage }>(`/api/verger/cueillette?jour=${jour}`, signal).then((r) => r.data))
  const presentes = new Set((p?.parcelles ?? []).flatMap((x) => x.groupes.map((g) => g.espece || SANS_ESPECE)))
  // Les arbres sans espèce gardent leur choix : filtrés sans un mot, ils manquaient à la liste.
  const especes = [...presentes].sort((a, b) => Number(a === SANS_ESPECE) - Number(b === SANS_ESPECE) || a.localeCompare(b, "fr"))
  // Une espèce choisie puis absente du nouveau jour ne vide pas la liste en silence.
  const filtre = especes.includes(espece) ? espece : ""
  const parcelles = (p?.parcelles ?? []).map((x) => ({ ...x, groupes: x.groupes.filter((g) => !filtre || (g.espece || SANS_ESPECE) === filtre) })).filter((x) => x.groupes.length > 0)
  const total = (etat: EtatCueillette) => parcelles.reduce((s, x) => s + x.groupes.reduce((n, g) => n + (g.etat === etat ? g.effectif : 0), 0), 0)
  return (
    <div className="container mx-auto space-y-5 px-4 py-4 print:p-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <Link href="/verger?tab=calendrier" className="text-sm text-primary underline print:hidden">Calendrier du verger</Link>
          <h1 className="text-2xl font-bold">Où cueillir</h1>
          <p className="hidden text-sm first-letter:uppercase print:block">{p && jourLong(p.jour)}{filtre && `, ${filtre}`}. Liste établie le {jourLong(todayLocalISO())}.</p>
          <p className="text-sm text-muted-foreground print:hidden">Les délais avant récolte encore en cours ce jour-là. Seuls les traitements notés comme faits comptent.</p>
        </div>
        <Button variant="outline" className="print:hidden" disabled={parcelles.length === 0} onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" aria-hidden="true" />Imprimer</Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:max-w-2xl print:hidden">
        <div><Label htmlFor="cueillette-jour">Jour de passage</Label><Input id="cueillette-jour" type="date" required value={jour} onChange={(e) => setJour(e.target.value)} /></div>
        {especes.length > 1 && (
          <div>
            <Label htmlFor="cueillette-espece">Espèce</Label>
            <SelectNatif id="cueillette-espece" value={filtre} onChange={(e) => setEspece(e.target.value)}>
              <option value="">Toutes</option>
              {especes.map((e) => <option key={e} value={e}>{e}</option>)}
            </SelectNatif>
          </div>
        )}
      </div>

      {!jour && <p className="text-sm text-muted-foreground">Choisissez un jour de passage.</p>}
      {!!erreur && <EchecChargement message="La liste de passage n’a pas pu être chargée." onReessayer={() => void recharger()} />}
      {jour && !p && !erreur && <Skeleton className="h-48 w-full" />}
      {p && (parcelles.length === 0 ? (
        <Card><CardContent className="p-6 text-sm text-muted-foreground">Aucun arbre fruitier en place ce jour-là. Ajoutez vos arbres ou vos lots dans <Link href="/verger?tab=arbres" className="text-primary underline">Verger, Arbres</Link>, ou choisissez un jour après leur plantation.</CardContent></Card>
      ) : (
        <>
          <p className="text-sm" role="status">
            {ETATS_CUEILLETTE.map((etat) => `${ETATS[etat].titre} : ${nombreArbres(total(etat))}`).join(" · ")}
          </p>
          {jour > todayLocalISO() && <p className="text-sm text-muted-foreground print:text-black">Un traitement fait d’ici là changera cette liste : relisez-la la veille.</p>}
          {p.sansLieu.length > 0 && (
            <Card className="print:border-0 print:shadow-none">
              <CardHeader className="pb-2 print:p-0"><CardTitle className="text-lg">Traitements sans lieu noté</CardTitle></CardHeader>
              <CardContent className="space-y-2 print:p-0">
                <p className="text-sm font-medium text-amber-800">À vérifier partout : Gleba ne sait pas quels arbres les ont reçus.</p>
                <Traitements traitements={p.sansLieu} />
              </CardContent>
            </Card>
          )}
          {parcelles.map((x) => (
            <Card key={x.id ?? "sans"} className="print:border-0 print:shadow-none">
              <CardHeader className="pb-2 print:p-0"><CardTitle className="text-lg">{x.nom}</CardTitle></CardHeader>
              <CardContent className="print:p-0"><ul className="divide-y">{x.groupes.map((g) => <Groupe key={g.cle} g={g} />)}</ul></CardContent>
            </Card>
          ))}
          <p className="text-sm text-muted-foreground print:text-black">« Aucun délai connu » ne vaut que pour les traitements notés dans Gleba.</p>
        </>
      ))}
    </div>
  )
}
