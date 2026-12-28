"use client"

/** Inventaire du cheptel à une date : ce que Gleba calcule, ce que l'on compte, et l'inventaire figé. */

import * as React from "react"
import Link from "next/link"
import { FileSpreadsheet, FileText } from "lucide-react"
import { DetailEffectif, libelleEffectif } from "@/components/elevage/EffectifLot"
import { ZoneSaisie } from "@/components/exploitation/ZoneSaisie"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ListeRepliable } from "@/components/ui/liste-repliable"
import { Skeleton } from "@/components/ui/skeleton"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { useToast } from "@/hooks/use-toast"
import { urlApercu } from "@/lib/apercu-document"
import { ecartComptage, type AnimalInventaire } from "@/lib/elevage/effectif-au-jour"
import type { LotAuJour } from "@/lib/elevage/effectif-au-jour.server"
import { formatNombre, todayLocalISO } from "@/lib/format-utils"
import { jourAffiche, jourEnLettres } from "@/lib/jour-civil"

type Lecture = { date: string; lots: LotAuJour[]; animaux: AnimalInventaire[]; total: number; figes: { id: string; date: string; remarque: string | null; auteur: string | null; createdAt: string }[] }
type Comptage = { compte: string; motif: string; corriger: boolean }
const SANS_COMPTAGE: Comptage = { compte: "", motif: "", corriger: true }

function LotCompte({ l, c, changer }: { l: LotAuJour; c: Comptage; changer: (champs: Partial<Comptage>) => void }) {
  const id = `lot-${l.id}`
  const ecart = c.compte.trim() === "" ? null : ecartComptage(l, Number(c.compte))
  return (
    <li className="space-y-2 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <Link href={`/elevage/lots/${l.id}`} className="font-medium underline-offset-2 hover:underline">{l.nom}</Link>
          <p className="text-sm text-muted-foreground">{l.espece}, {libelleEffectif(l)}{l.nominatifs > 0 && `, dont ${formatNombre(l.nominatifs)} avec une fiche`}</p>
        </div>
        <div className="w-32"><Label htmlFor={`${id}-compte`}>Têtes comptées</Label><ChampNombre id={`${id}-compte`} entier value={c.compte} onChange={(e) => changer({ compte: e.target.value })} /></div>
      </div>
      {l.avertissements.map((a) => <p key={a} className="text-sm text-amber-800">{a}</p>)}
      {ecart !== null && Number.isInteger(ecart) && (ecart === 0 ? <p className="text-sm text-green-800">{l.maximum > l.effectif ? "Compatible avec les sorties sans date." : "Conforme."}</p> : (
        <div className="space-y-2">
          <p className="text-sm font-medium">{formatNombre(Math.abs(ecart))} de {ecart > 0 ? "plus" : "moins"} que dans Gleba.</p>
          <div className="max-w-md"><Label htmlFor={`${id}-motif`}>Explication de l’écart *</Label><Input id={`${id}-motif`} required maxLength={300} value={c.motif} onChange={(e) => changer({ motif: e.target.value })} /></div>
          {l.statut === "actif" && <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-8"><input type="checkbox" checked={c.corriger} onChange={(e) => changer({ corriger: e.target.checked })} />Corriger aussi l’effectif du lot</label>}
        </div>
      ))}
      <details><summary className="cursor-pointer text-sm text-primary">Détail du calcul</summary><DetailEffectif lignes={l.lignes} /></details>
    </li>
  )
}

export function InventaireCheptel() {
  const { toast } = useToast()
  const [date, setDate] = React.useState(() => todayLocalISO())
  const [comptages, setComptages] = React.useState<Record<number, Comptage>>({})
  const [remarque, setRemarque] = React.useState("")
  const [erreurEnvoi, setErreurEnvoi] = React.useState<string | null>(null)
  const [envoi, setEnvoi] = React.useState(false)
  const enCours = React.useRef(false)
  const { donnees: d, erreur, recharger } = useChargement<Lecture>(date ? `inventaire:${date}` : null, (signal) => lireJson<{ data: Lecture }>(`/api/elevage/inventaires-cheptel?date=${date}`, signal).then((r) => r.data))
  const comptes = (d?.lots ?? []).flatMap((l) => { const c = comptages[l.id]; return c && c.compte.trim() !== "" ? [{ l, c }] : [] })

  const figer = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (enCours.current || !d) return
    enCours.current = true
    setEnvoi(true)
    setErreurEnvoi(null)
    try {
      const res = await fetch("/api/elevage/inventaires-cheptel", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: d.date, remarque, comptages: comptes.map(({ l, c }) => ({ lotId: l.id, compte: Number(c.compte), motif: c.motif, corriger: c.corriger && l.statut === "actif" })) }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "L’inventaire n’a pas été figé.")
      toast({ title: `Inventaire figé au ${jourAffiche(d.date)}` })
      setComptages({})
      setRemarque("")
      void recharger()
    } catch (err) {
      setErreurEnvoi(err instanceof TypeError ? "Pas de connexion. Votre comptage est toujours là, réessayez." : err instanceof Error ? err.message : "L’inventaire n’a pas été figé.")
    } finally {
      enCours.current = false
      setEnvoi(false)
    }
  }

  return (
    <main className="container mx-auto max-w-4xl space-y-5 px-4 py-6">
      <div>
        <Link href="/elevage?tab=animaux" className="text-sm text-primary underline">Animaux et lots</Link>
        <h1 className="text-2xl font-bold">Inventaire du cheptel</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">Les animaux présents à la date choisie, d’après les entrées et sorties notées. Comptez sur place, expliquez les écarts, puis figez l’inventaire.</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-44"><Label htmlFor="inventaire-au">Au</Label><Input id="inventaire-au" type="date" required max={todayLocalISO()} value={date} onChange={(e) => { setDate(e.target.value); setComptages({}); setErreurEnvoi(null) }} /></div>
        {d && (
          <>
            <Button asChild variant="outline"><a href={urlApercu(`/api/elevage/inventaire-cheptel?date=${d.date}`, "Inventaire du cheptel")} target="_blank" rel="noreferrer"><FileText className="mr-2 h-4 w-4" aria-hidden="true" />PDF</a></Button>
            <Button asChild variant="outline"><a href={`/api/elevage/inventaire-cheptel?date=${d.date}&format=csv`}><FileSpreadsheet className="mr-2 h-4 w-4" aria-hidden="true" />Tableur</a></Button>
          </>
        )}
      </div>
      {!date && <p className="text-sm text-muted-foreground">Choisissez une date.</p>}
      {!!erreur && <EchecChargement message="L’inventaire n’a pas pu être calculé." onReessayer={() => void recharger()} />}
      {date && !d && !erreur && <Skeleton className="h-48 w-full" />}
      {d && (
        <>
          <p role="status"><span className="text-lg font-semibold">{formatNombre(d.total)} {d.total > 1 ? "animaux" : "animal"}</span> <span className="text-sm text-muted-foreground">le {jourEnLettres(d.date)}, dont {formatNombre(d.animaux.length)} avec une fiche.</span></p>
          <form onChange={() => setErreurEnvoi(null)} onSubmit={figer}>
            <ZoneSaisie espace="space-y-5">
              <div className="space-y-5">
                {d.lots.length > 0 && (
                  <Card>
                    <CardHeader className="pb-3"><CardTitle className="text-lg">Lots</CardTitle></CardHeader>
                    <CardContent><ul className="divide-y">{d.lots.map((l) => <LotCompte key={l.id} l={l} c={comptages[l.id] ?? SANS_COMPTAGE} changer={(champs) => setComptages((s) => ({ ...s, [l.id]: { ...(s[l.id] ?? SANS_COMPTAGE), ...champs } }))} />)}</ul></CardContent>
                  </Card>
                )}
                {d.animaux.length > 0 && (
                  <Card>
                    <CardHeader className="pb-3"><CardTitle className="text-lg">Animaux avec une fiche</CardTitle></CardHeader>
                    <CardContent>
                      <details>
                        <summary className="cursor-pointer text-sm text-primary">Voir la liste ({formatNombre(d.animaux.length)})</summary>
                        <ul className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                          {d.animaux.map((a) => <li key={a.id} className="min-w-0 break-words"><Link href={`/elevage/animaux/${a.id}`} className="underline-offset-2 hover:underline">{[a.identifiant, a.nom].filter(Boolean).join(" ") || `Animal #${a.id}`}</Link> <span className="text-muted-foreground">{[a.espece, a.lot].filter(Boolean).join(", ")}</span></li>)}
                        </ul>
                      </details>
                    </CardContent>
                  </Card>
                )}
                {d.total === 0 && d.lots.length === 0 ? <p className="text-sm text-muted-foreground">Aucun animal présent à cette date.</p> : (
                  <div className="space-y-3">
                    <div className="max-w-md"><Label htmlFor="inventaire-remarque">Remarque</Label><Input id="inventaire-remarque" maxLength={1000} value={remarque} onChange={(e) => setRemarque(e.target.value)} /></div>
                    {comptes.length < d.lots.length && <p className="text-sm text-muted-foreground">{d.lots.length - comptes.length} lot{d.lots.length - comptes.length > 1 ? "s" : ""} sans comptage : l’inventaire gardera l’effectif calculé.</p>}
                    {erreurEnvoi && <p role="alert" className="text-sm text-destructive">{erreurEnvoi}</p>}
                    <Button type="submit" disabled={envoi}>{envoi ? "Enregistrement…" : `Figer l’inventaire au ${jourAffiche(d.date)}`}</Button>
                  </div>
                )}
              </div>
            </ZoneSaisie>
          </form>
          {d.figes.length > 0 && (
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-lg">Inventaires figés</CardTitle></CardHeader>
              <CardContent>
                <ul className="divide-y">
                <ListeRepliable elements={d.figes} limite={8} nom="inventaires figés" enveloppe={(bouton) => <li className="py-2">{bouton}</li>}>
                  {(f) => (
                    <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span className="min-w-0 break-words">Au {jourAffiche(f.date)}<span className="text-muted-foreground">, figé le {jourAffiche(f.createdAt)}{f.auteur && ` par ${f.auteur}`}{f.remarque && `. ${f.remarque}`}</span></span>
                      <a href={`/api/elevage/inventaires-cheptel/${f.id}`} className="text-primary underline">Télécharger</a>
                    </li>
                  )}
                </ListeRepliable>
                </ul>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </main>
  )
}
