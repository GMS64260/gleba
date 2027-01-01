"use client"

/** Journal des encaissements : ce que la ferme a reçu, au jour où l'argent a bougé, et ce qui reste à qualifier. */

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { FileSpreadsheet } from "lucide-react"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { AfficherPlus } from "@/components/ui/afficher-plus"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useAffichageProgressif } from "@/hooks/use-affichage-progressif"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { ETATS_TAXE, NATURES_MOUVEMENT, partAtelier, RAPPROCHEMENTS, totaliser, type MouvementRecette, type SousTotal, type TotauxDevise } from "@/lib/comptabilite/journal-encaissements"
import type { JournalEncaissements as Journal } from "@/lib/comptabilite/journal-encaissements.server"
import { MODULE_COMPTA_LABELS, MODULES_COMPTA, type ModuleCompta } from "@/lib/comptabilite/modules"
import { periodesJournal } from "@/lib/comptabilite/periodes-journal"
import { updateDashboardSearchParams } from "@/lib/dashboard-navigation"
import { formatMontantDevise, formatNombre, todayLocalISO } from "@/lib/format-utils"
import { jourAffiche } from "@/lib/jour-civil"
import type { Devise } from "@/lib/territoires"

type Monnaie = Devise | null
/** Sans devise connue, le nombre seul : écrire « € » serait affirmer. */
const argent = (centimes: number, monnaie: Monnaie) => (monnaie ? formatMontantDevise(centimes / 100, monnaie) : `${formatNombre(centimes / 100, 2)} (devise à préciser)`)
const argentEn = (centimes: number, devise: string) => argent(centimes, devise === "EUR" || devise === "XPF" ? devise : null)
const pluriel = (n: number, un: string, plusieurs: string) => `${formatNombre(n)} ${n > 1 ? plusieurs : un}`

const GROUPES = [
  { cle: "parAtelier", libelle: "Par atelier" },
  { cle: "parMode", libelle: "Par mode" },
  { cle: "parMois", libelle: "Par mois" },
  { cle: "parNature", libelle: "Par nature" },
] as const satisfies ReadonlyArray<{ cle: keyof TotauxDevise; libelle: string }>
const MOIS = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" })
const nomSousTotal = (groupe: string, s: SousTotal) => (groupe === "parMois" ? MOIS.format(new Date(`${s.cle}-01T00:00:00Z`)) : s.libelle)

function Totaux({ t }: { t: TotauxDevise }) {
  return (
    <div className="space-y-1">
      <p className="text-3xl font-bold tabular-nums">{argent(t.recu.ttc, t.monnaie)}</p>
      <p className="text-sm text-muted-foreground">
        {t.rendu > 0 && `${argent(t.encaisse, t.monnaie)} encaissés, ${argent(t.rendu, t.monnaie)} rendus. `}
        {t.recu.ttcSansTaxe === t.recu.ttc && t.recu.ttc !== 0
          ? "Taxe à préciser."
          : `${argent(t.recu.ht, t.monnaie)} HT et ${argent(t.recu.taxe, t.monnaie)} de taxe${t.recu.ttcSansTaxe !== 0 ? `, plus ${argent(t.recu.ttcSansTaxe, t.monnaie)} dont la taxe est à préciser` : ""}.`}
      </p>
      {t.aQualifier.nombre > 0 && <p className="text-sm text-amber-800">{pluriel(t.aQualifier.nombre, "mouvement", "mouvements")} à qualifier, {argent(t.aQualifier.ttc, t.monnaie)}, non {t.aQualifier.nombre > 1 ? "comptés" : "compté"} ici.</p>}
    </div>
  )
}

function SousTotaux({ totaux }: { totaux: TotauxDevise[] }) {
  const id = React.useId()
  const [groupe, setGroupe] = React.useState<(typeof GROUPES)[number]["cle"]>("parAtelier")
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 pb-3">
        <CardTitle className="text-lg">Sous-totaux</CardTitle>
        <div className="w-44">
          <Label htmlFor={`${id}-groupe`} className="sr-only">Regrouper</Label>
          <SelectNatif id={`${id}-groupe`} value={groupe} onChange={(e) => setGroupe(e.target.value as typeof groupe)}>{GROUPES.map((g) => <option key={g.cle} value={g.cle}>{g.libelle}</option>)}</SelectNatif>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {totaux.map((t) => (
          <Table key={t.monnaie ?? "?"}>
            <TableHeader><TableRow><TableHead>{GROUPES.find((g) => g.cle === groupe)!.libelle.replace("Par ", "").replace(/^./, (c) => c.toUpperCase())}</TableHead><TableHead className="hidden text-right sm:table-cell">HT</TableHead><TableHead className="hidden text-right sm:table-cell">Taxe</TableHead><TableHead className="text-right">TTC</TableHead></TableRow></TableHeader>
            <TableBody>
              {t[groupe].map((s) => (
                <TableRow key={s.cle}>
                  <TableCell>{nomSousTotal(groupe, s)}<span className="block text-xs text-muted-foreground">{pluriel(s.nombre, "mouvement", "mouvements")}</span></TableCell>
                  <TableCell className="hidden text-right tabular-nums sm:table-cell">{s.ttcSansTaxe === s.ttc && s.ttc !== 0 ? "À préciser" : argent(s.ht, t.monnaie)}</TableCell>
                  <TableCell className="hidden text-right tabular-nums sm:table-cell">{s.ttcSansTaxe === s.ttc && s.ttc !== 0 ? "À préciser" : argent(s.taxe, t.monnaie)}{s.ttcSansTaxe !== 0 && s.ttcSansTaxe !== s.ttc && <span className="block text-xs text-amber-800">sans {argent(s.ttcSansTaxe, t.monnaie)} à préciser</span>}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {argent(s.ttc, t.monnaie)}
                    <span className="block text-xs font-normal text-muted-foreground sm:hidden">
                      {s.ttcSansTaxe === s.ttc && s.ttc !== 0 ? "taxe à préciser" : <>{argent(s.ht, t.monnaie)} HT<br />{argent(s.taxe, t.monnaie)} de taxe{s.ttcSansTaxe !== 0 && <><br />sans {argent(s.ttcSansTaxe, t.monnaie)} à préciser</>}</>}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ))}
      </CardContent>
    </Card>
  )
}

function Mouvement({ m, avecAtelier }: { m: MouvementRecette; avecAtelier: boolean }) {
  const faits = [
    m.client, m.mode ?? "Mode non noté",
    m.nature === "encaissement" ? null : NATURES_MOUVEMENT[m.nature],
    avecAtelier ? null : m.ateliers.map((a) => (m.ateliers.length > 1 ? `${MODULE_COMPTA_LABELS[a.module]} ${argent(a.ttc, m.monnaie)}` : MODULE_COMPTA_LABELS[a.module])).join(", "),
    RAPPROCHEMENTS[m.rapprochement],
  ].filter(Boolean)
  return (
    <li className="flex items-start justify-between gap-3 py-3">
      <div className="min-w-0 space-y-0.5">
        <p className="break-words"><span className="text-muted-foreground">{jourAffiche(m.jour)}</span> <span className="font-medium">{m.piece || m.origine}</span>{m.libelle && m.libelle !== m.piece && ` · ${m.libelle}`}</p>
        <p className="break-words text-sm text-muted-foreground">{faits.join(" · ")}</p>
        {m.jourPiece && m.jourPiece !== m.jour && <p className="text-sm text-muted-foreground">{m.origine} du {jourAffiche(m.jourPiece)}</p>}
        {m.banque && <p className="break-words text-sm text-muted-foreground">{m.banque}</p>}
        {m.motif && <p className="text-sm text-amber-800">{m.motif}</p>}
      </div>
      <div className="shrink-0 text-right tabular-nums">
        <p className="font-medium">{argent(m.ttc, m.monnaie)}</p>
        <p className="text-xs text-muted-foreground">{m.taxe === null ? "taxe à préciser" : m.taxe === 0 ? "sans taxe" : `dont ${argent(m.taxe, m.monnaie)} de taxe${m.etatTaxe === "presumee" ? ` ${ETATS_TAXE.presumee.toLowerCase()}` : ""}`}</p>
      </div>
    </li>
  )
}

function Mouvements({ lignes, cle, avecAtelier }: { lignes: MouvementRecette[]; cle: string; avecAtelier: boolean }) {
  const { visibles, reste, afficherPlus, afficherTout } = useAffichageProgressif(lignes, cle)
  return (
    <>
      <ul className="divide-y">{visibles.map((m) => <Mouvement key={m.id} m={m} avecAtelier={avecAtelier} />)}</ul>
      <AfficherPlus total={lignes.length} reste={reste} afficherPlus={afficherPlus} afficherTout={afficherTout} nom="mouvements" />
    </>
  )
}

function Annexe({ titre, explication, children }: { titre: string; explication: string; children: React.ReactNode }) {
  return (
    <details className="py-3">
      <summary className="cursor-pointer font-medium">{titre}</summary>
      <p className="mt-1 text-sm text-muted-foreground">{explication}</p>
      <ul className="mt-2 space-y-2 text-sm">{children}</ul>
    </details>
  )
}
const LigneAnnexe = ({ jour, montant, children }: { jour: string; montant: string; children: React.ReactNode }) => (
  <li className="flex justify-between gap-3"><span className="min-w-0 break-words"><span className="text-muted-foreground">{jourAffiche(jour)}</span> {children}</span><span className="shrink-0 tabular-nums">{montant}</span></li>
)

export function JournalEncaissements() {
  const params = useSearchParams()
  // Les raccourcis suivent le jour du clic : calculés une fois à l'ouverture, « Ce mois » pressé le 1er janvier
  // sur une page ouverte la veille reprenait décembre, dans le journal comme dans le CSV (fiche du 2026-12-31).
  const [periodes, setPeriodes] = React.useState(() => periodesJournal(todayLocalISO()))
  const annee = periodes.find((p) => p.cle === "annee")!
  const debut = params.get("debut") ?? annee.debut, fin = params.get("fin") ?? annee.fin
  const atelier = MODULES_COMPTA.find((m) => m === params.get("atelier")) ?? null
  const complete = debut !== "" && fin !== "" && debut <= fin
  const { donnees, erreur, recharger } = useChargement<Journal>(complete ? `encaissements:${debut}:${fin}` : null, (signal) => lireJson<{ data: Journal }>(`/api/comptabilite/encaissements?debut=${debut}&fin=${fin}`, signal).then((r) => r.data))

  const choisir = (champs: { debut?: string; fin?: string; atelier?: ModuleCompta | "" }) => {
    const q = new URLSearchParams(params.toString())
    for (const [cle, valeur] of Object.entries({ debut, fin, ...champs })) if (cle === "atelier" && !valeur) q.delete(cle); else q.set(cle, valeur ?? "")
    updateDashboardSearchParams(q, "replace")
  }
  const mouvements = React.useMemo(() => (donnees?.mouvements ?? []).flatMap((m) => partAtelier(m, atelier) ?? []), [donnees, atelier])
  const totaux = React.useMemo(() => totaliser(mouvements), [mouvements])
  const recus = mouvements.filter((m) => m.certitude !== "a_qualifier"), aQualifier = mouvements.filter((m) => m.certitude === "a_qualifier")
  const cle = `${debut}:${fin}:${atelier ?? ""}`
  const lien = (contenu: string) => `/api/comptabilite/encaissements?debut=${debut}&fin=${fin}${atelier ? `&atelier=${atelier}` : ""}&format=csv${contenu}`

  return (
    <main className="container mx-auto max-w-4xl space-y-5 px-4 py-6">
      <div>
        <Link href="/comptabilite" className="text-sm text-primary underline">Comptabilité</Link>
        <h1 className="text-2xl font-bold">Encaissements</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">L’argent reçu, au jour où il est entré. Un relevé à vérifier avec votre comptable : Gleba n’en déduit aucune assiette fiscale.</p>
      </div>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Période">
          {periodes.map((p) => <Button key={p.cle} type="button" size="sm" className="min-h-11 sm:min-h-9" variant={p.debut === debut && p.fin === fin ? "default" : "outline"} aria-pressed={p.debut === debut && p.fin === fin} onClick={() => {
            // Le libellé dit ce qui est demandé : « Ce mois » se recalcule, « 2026 » reste 2026 même après minuit.
            const fraiches = periodesJournal(todayLocalISO())
            const voulue = fraiches.find((f) => f.libelle === p.libelle) ?? p
            setPeriodes(fraiches)
            choisir({ debut: voulue.debut, fin: voulue.fin })
          }}>{p.libelle}</Button>)}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-end">
          <div className="sm:w-44"><Label htmlFor="encaissements-du">Du</Label><Input id="encaissements-du" type="date" required value={debut} onChange={(e) => choisir({ debut: e.target.value })} /></div>
          <div className="sm:w-44"><Label htmlFor="encaissements-au">Au</Label><Input id="encaissements-au" type="date" required value={fin} onChange={(e) => choisir({ fin: e.target.value })} /></div>
          <div className="col-span-2 sm:w-44"><Label htmlFor="encaissements-atelier">Atelier</Label><SelectNatif id="encaissements-atelier" value={atelier ?? ""} onChange={(e) => choisir({ atelier: e.target.value as ModuleCompta | "" })}><option value="">Tous</option>{MODULES_COMPTA.map((m) => <option key={m} value={m}>{MODULE_COMPTA_LABELS[m]}</option>)}</SelectNatif></div>
          {donnees && (
            <div className="col-span-2 flex flex-wrap gap-2">
              <Button asChild variant="outline"><a href={lien("")}><FileSpreadsheet className="mr-2 h-4 w-4" aria-hidden="true" />Détail</a></Button>
              <Button asChild variant="outline"><a href={lien("&contenu=sous-totaux")}><FileSpreadsheet className="mr-2 h-4 w-4" aria-hidden="true" />Sous-totaux</a></Button>
            </div>
          )}
        </div>
      </div>
      {!complete && <p className="text-sm text-muted-foreground">{debut && fin ? "La période finit avant de commencer." : "Choisissez le premier et le dernier jour."}</p>}
      {!!erreur && <EchecChargement message={erreur instanceof Error && erreur.message ? erreur.message : "Le journal n’a pas pu être lu."} onReessayer={() => void recharger()} />}
      {complete && !donnees && !erreur && <Skeleton className="h-64 w-full" />}
      {donnees && (
        <>
          <section aria-label="Total reçu" role="status" className="space-y-4">
            {totaux.length ? totaux.map((t) => <Totaux key={t.monnaie ?? "?"} t={t} />) : <p className="text-muted-foreground">Aucun encaissement noté sur cette période.</p>}
          </section>
          {aQualifier.length > 0 && (
            <Card>
              <CardHeader className="pb-1"><CardTitle className="text-lg">À qualifier</CardTitle><CardDescription>Pièces pointées payées sans dire quand ni comment. Notez leur règlement dans <Link href="/comptabilite/transactions" className="text-primary underline">Transactions</Link> ou <Link href="/comptabilite/factures" className="text-primary underline">Factures</Link> pour qu’elles comptent.</CardDescription></CardHeader>
              <CardContent><Mouvements lignes={aQualifier} cle={cle} avecAtelier={atelier !== null} /></CardContent>
            </Card>
          )}
          {recus.length > 0 && <SousTotaux totaux={totaux.filter((t) => t.recu.nombre > 0)} />}
          {recus.length > 0 && (
            <Card>
              <CardHeader className="pb-1"><CardTitle className="text-lg">Détail</CardTitle><CardDescription>« {RAPPROCHEMENTS.sans_detail} » : pièce pointée payée, comptée au jour de son paiement.</CardDescription></CardHeader>
              <CardContent><Mouvements lignes={recus} cle={cle} avecAtelier={atelier !== null} /></CardContent>
            </Card>
          )}
          {donnees.transferts.length + donnees.annulees.length + donnees.creditsSansPiece.length > 0 && (
            <Card>
              <CardHeader className="pb-1"><CardTitle className="text-lg">Hors recettes</CardTitle><CardDescription>Jamais dans les totaux{atelier ? ", tous ateliers confondus" : ""}.</CardDescription></CardHeader>
              <CardContent className="divide-y">
                {donnees.creditsSansPiece.length > 0 && (
                  <Annexe titre={`${pluriel(donnees.creditsSansPiece.length, "entrée", "entrées")} en banque sans pièce`} explication="Argent arrivé sur un compte que rien n’explique encore. Rapprochez-le depuis Banque.">
                    {donnees.creditsSansPiece.map((c) => <LigneAnnexe key={c.id} jour={c.jour} montant={argentEn(c.reste, c.monnaie)}>{c.libelle}, {c.compte}</LigneAnnexe>)}
                  </Annexe>
                )}
                {donnees.transferts.length > 0 && (
                  <Annexe titre={pluriel(donnees.transferts.length, "transfert interne", "transferts internes")} explication="Argent déplacé entre la caisse et vos comptes : ni recette, ni dépense.">
                    {donnees.transferts.map((t) => <LigneAnnexe key={t.id} jour={t.jour} montant={argentEn(t.montant, t.monnaie)}>{t.de} vers {t.vers}, {t.libelle}</LigneAnnexe>)}
                  </Annexe>
                )}
                {donnees.annulees.length > 0 && (
                  <Annexe titre={pluriel(donnees.annulees.length, "saisie annulée", "saisies annulées")} explication="Règlements notés par erreur, puis annulés. Ils n’ont compté à aucune date.">
                    {donnees.annulees.map((a) => <LigneAnnexe key={a.id} jour={a.jour} montant={argentEn(a.montant, a.monnaie)}>{a.piece} {a.libelle}, annulée le {jourAffiche(a.annuleLe)}{a.motif && ` : ${a.motif}`}</LigneAnnexe>)}
                  </Annexe>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </main>
  )
}
