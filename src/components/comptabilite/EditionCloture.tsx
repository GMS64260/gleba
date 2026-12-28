"use client"

/** Comptes gardés d'un exercice clos : bilan, TVA, soldes repris l'année suivante, et ce qu'une nouvelle édition a changé. */

import * as React from "react"
import Link from "next/link"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { useDevise } from "@/hooks/use-devise"
import { POSTES_ACTIF, POSTES_PASSIF, type BilanLu, type Controle, type ResumeCloture, type SoldeCompte } from "@/lib/comptabilite/cloture"
import { Controles, reouverture, signature } from "./Clotures"
import { montantEn } from "./patrimoine-commun"

interface TvaLue { collectee: { total: number }; deductible: { total: number }; solde: { tvaAPayer: number; creditTVA: number } }
interface Edition extends ResumeCloture {
  soldes: SoldeCompte[]; controles: Controle[]; fecAbsent: string | null; precedentes: ResumeCloture[]
  etats: { bilan?: BilanLu; tva?: TvaLue; trimestres: (TvaLue | undefined)[] }
  etatsPrecedents: { edition: number; bilan?: BilanLu } | null
}

function Postes({ titre, postes, valeurs, avant, total, totalAvant, devise }: { titre: string; postes: [string, string][]; valeurs: Record<string, number>; avant: Record<string, number> | undefined; total: number; totalAvant: number | undefined; devise: string }) {
  const lignes = postes.filter(([cle]) => valeurs[cle] || avant?.[cle])
  return (
    <Table>
      <TableHeader><TableRow><TableHead>{titre}</TableHead><TableHead className="text-right">Montant</TableHead></TableRow></TableHeader>
      <TableBody>
        {lignes.map(([cle, nom]) => <Ligne key={cle} nom={nom} valeur={valeurs[cle] ?? 0} avant={avant && (avant[cle] ?? 0)} devise={devise} />)}
        <Ligne nom={`Total ${titre.toLowerCase()}`} valeur={total} avant={totalAvant} devise={devise} fort />
      </TableBody>
    </Table>
  )
}
function Ligne({ nom, valeur, avant, devise, fort }: { nom: string; valeur: number; avant: number | undefined; devise: string; fort?: boolean }) {
  return (
    <TableRow className={fort ? "font-semibold" : undefined}>
      <TableCell>{nom}</TableCell>
      <TableCell className="text-right tabular-nums">{montantEn(valeur, devise)}{avant !== undefined && avant !== valeur && <span className="block text-xs font-normal text-amber-800">{montantEn(avant, devise)} avant</span>}</TableCell>
    </TableRow>
  )
}

/** Trois montants par ligne : au téléphone, le dernier sortait de l'écran. */
const TABLE_SERREE = "text-xs sm:text-sm [&_td]:px-1.5 [&_th]:px-1.5 sm:[&_td]:px-2 sm:[&_th]:px-2"

export function EditionCloture({ id }: { id: string }) {
  const devise = useDevise() ?? "EUR"
  const { donnees: c, erreur, recharger } = useChargement<Edition>(`cloture:${id}`, (signal) => lireJson<{ data: Edition }>(`/api/comptabilite/clotures/${encodeURIComponent(id)}`, signal).then((r) => r.data))
  const bilan = c?.etats.bilan, avant = c?.etatsPrecedents?.bilan, tva = c?.etats.tva
  return (
    <main className="container mx-auto max-w-4xl space-y-5 px-4 py-6">
      <div>
        <Link href="/comptabilite/clotures" className="text-sm text-primary underline">Clôtures</Link>
        <h1 className="text-2xl font-bold">{c ? `Exercice ${c.annee}${c.edition > 1 || c.precedentes.length ? `, édition ${c.edition}` : ""}` : "Exercice clos"}</h1>
        {c && <p className="break-words text-sm text-muted-foreground">{signature(c)}{c.note && `. ${c.note}`}</p>}
        {c?.rouverteLe && <p className="break-words text-sm text-amber-800">{reouverture(c)}</p>}
      </div>
      {!!erreur && <EchecChargement message={erreur instanceof Error ? erreur.message : "Ces comptes n’ont pas pu être lus."} onReessayer={() => void recharger()} />}
      {!c && !erreur && <Skeleton className="h-64 w-full" />}
      {c && (
        <>
          {c.precedentes.length > 0 && <p className="text-sm">Autres éditions : {c.precedentes.map((p, i) => <React.Fragment key={p.id}>{i > 0 && ", "}<Link href={`/comptabilite/clotures/${p.id}`} className="text-primary underline underline-offset-2">édition {p.edition}</Link></React.Fragment>)}.</p>}
          {c.fec ? <p><a href={`/api/comptabilite/clotures/${c.id}?format=fec`} download className="text-primary underline underline-offset-2">Télécharger le fichier des écritures</a></p> : c.fecAbsent && <p className="text-sm text-amber-800">Aucun fichier des écritures gardé : {c.fecAbsent}</p>}
          {bilan && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-lg">Bilan au 31/12/{c.annee}</CardTitle>{avant && <p className="text-sm text-muted-foreground">Sous un montant changé, celui de l’édition {c.etatsPrecedents!.edition}.</p>}</CardHeader>
              <CardContent className="grid gap-6 md:grid-cols-2">
                <Postes titre="Actif" postes={POSTES_ACTIF} valeurs={bilan.actif} avant={avant?.actif} total={bilan.totalActif} totalAvant={avant?.totalActif} devise={devise} />
                <Postes titre="Passif" postes={POSTES_PASSIF} valeurs={bilan.passif} avant={avant?.passif} total={bilan.totalPassif} totalAvant={avant?.totalPassif} devise={devise} />
              </CardContent>
            </Card>
          )}
          {tva && (tva.collectee.total !== 0 || tva.deductible.total !== 0) && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-lg">TVA</CardTitle></CardHeader>
              <CardContent className="px-3 sm:px-6">
                <Table className={TABLE_SERREE}>
                  <TableHeader><TableRow><TableHead>Période</TableHead><TableHead className="text-right">Collectée</TableHead><TableHead className="text-right">Déductible</TableHead><TableHead className="text-right">À payer</TableHead></TableRow></TableHeader>
                  <TableBody>{[...c.etats.trimestres.map((t, i) => [`${i + 1}${i ? "e" : "er"} trimestre`, t] as const), ["Année", tva] as const].map(([nom, t]) => t && (
                    <TableRow key={nom} className={nom === "Année" ? "font-semibold" : undefined}>
                      <TableCell>{nom}</TableCell><TableCell className="text-right tabular-nums">{montantEn(t.collectee.total, devise)}</TableCell><TableCell className="text-right tabular-nums">{montantEn(t.deductible.total, devise)}</TableCell>
                      <TableCell className="text-right tabular-nums">{t.solde.creditTVA > 0 ? <>{montantEn(-t.solde.creditTVA, devise)}<span className="block text-xs font-normal text-muted-foreground">crédit</span></> : montantEn(t.solde.tvaAPayer, devise)}</TableCell>
                    </TableRow>
                  ))}</TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
          {c.soldes.length > 0 && (
            <Card>
              <CardContent className="px-3 py-4 sm:px-6">
                <details>
                  <summary className="cursor-pointer font-medium">Soldes repris au 01/01/{c.annee + 1} ({c.soldes.length} comptes)</summary>
                  <Table className={`mt-3 ${TABLE_SERREE}`}>
                    <TableHeader><TableRow><TableHead>Compte</TableHead><TableHead className="text-right">Débit</TableHead><TableHead className="text-right">Crédit</TableHead></TableRow></TableHeader>
                    <TableBody>{c.soldes.map((s) => (
                      <TableRow key={`${s.compte}|${s.tiers}`}>
                        <TableCell className="break-words"><span className="tabular-nums">{s.compte}</span> {s.tiersLibelle || s.libelle}</TableCell>
                        <TableCell className="text-right tabular-nums">{s.centimes > 0 ? montantEn(s.centimes / 100, devise) : ""}</TableCell><TableCell className="text-right tabular-nums">{s.centimes < 0 ? montantEn(-s.centimes / 100, devise) : ""}</TableCell>
                      </TableRow>
                    ))}</TableBody>
                  </Table>
                </details>
              </CardContent>
            </Card>
          )}
          {c.controles.length > 0 && <Card><CardHeader className="pb-2"><CardTitle className="text-lg">Relevé à la clôture</CardTitle></CardHeader><CardContent className="space-y-4"><Controles controles={c.controles.map((x) => ({ ...x, lien: undefined }))} /></CardContent></Card>}
        </>
      )}
    </main>
  )
}
