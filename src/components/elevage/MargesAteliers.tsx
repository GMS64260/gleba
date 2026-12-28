"use client"

/** Marge de chaque atelier de l'élevage, détail de ses lignes, et rattachement de ce qui reste à répartir. */

import * as React from "react"
import { usePeutEcrire } from "@/components/exploitation/ZoneSaisie"
import { AfficherPlus } from "@/components/ui/afficher-plus"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { EchecChargement } from "@/components/verger/EchecChargement"
import { useAffichageProgressif } from "@/hooks/use-affichage-progressif"
import { lireJson, useChargement } from "@/hooks/use-chargement"
import { useToast } from "@/hooks/use-toast"
import { arrondiEuros } from "@/lib/comptabilite/arrondi"
import { estCompte, LIBELLES_LIEN, type GroupeARattacher, type LigneElevage, type PartEspece } from "@/lib/elevage/marge-atelier"
import { formatNombre } from "@/lib/format-utils"
import { jourAffiche } from "@/lib/jour-civil"
import { lireNombreSaisi } from "@/lib/saisie/nombre"

export type EspeceVue = { id: string; nom: string; lots: { id: number; nom: string }[] }
export type AtelierVu = { code: string; libelle: string; effectif: number; couts: { achat: number; soins: number; alimentation: number; autres: number; total: number }; revenus: { total: number }; aValider: number; marge: number }
type LigneVue = LigneElevage & { part: number }
/** Ce qu'on rattache : un groupe de ventes en attente, ou une ligne choisie dans le détail. */
type Cible = { titre: string; cles: string[]; parts: PartEspece[]; decide: boolean }

const nomDePart = (p: PartEspece, especes: readonly EspeceVue[]) => {
  if (!p.especeId) return "Commun à l’élevage"
  const espece = especes.find((e) => e.id === p.especeId), lot = espece?.lots.find((l) => l.id === p.lotId)
  return lot ? `${espece!.nom}, ${lot.nom}` : espece?.nom ?? "Espèce supprimée"
}
export const decrireParts = (parts: readonly PartEspece[], especes: readonly EspeceVue[]) =>
  parts.map((p) => (parts.length > 1 ? `${nomDePart(p, especes)} ${formatNombre(p.part, 1)} %` : nomDePart(p, especes))).join(", ")

async function rattacher(corps: { annee: number; cles: string[]; parts?: PartEspece[] | null }) {
  const res = await fetch("/api/elevage/economie", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "Le rattachement a été refusé.")
}
const lireRefus = (err: unknown) => (err instanceof TypeError ? "Pas de connexion. Réessayez." : err instanceof Error ? err.message : "Le rattachement a été refusé.")

export function MargesAteliers({ annee, ateliers, groupes, especes, coutUnitaire, formatMontant, onChange }: {
  annee: number; ateliers: AtelierVu[]; groupes: GroupeARattacher[]; especes: EspeceVue[]
  coutUnitaire: (code: string) => string; formatMontant: (n: number) => string; onChange: () => void
}) {
  const [detail, setDetail] = React.useState<AtelierVu | null>(null)
  const note = (poste: "soins" | "alimentation") => String(arrondiEuros(ateliers.reduce((s, a) => s + a.couts[poste], 0)))
  const comptes = new URLSearchParams({ soins: note("soins"), alimentation: note("alimentation") }).toString()
  return (
    <>
      <Card>
        <CardHeader><CardTitle>Ateliers</CardTitle></CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader><TableRow><TableHead>Atelier</TableHead><TableHead className="text-right">Effectif</TableHead><TableHead className="text-right">Coûts</TableHead><TableHead className="text-right">Revenus</TableHead><TableHead className="text-right">Marge</TableHead><TableHead className="text-right">Coût unitaire</TableHead></TableRow></TableHeader>
            <TableBody>
              {ateliers.map((a) => (
                <TableRow key={a.code}>
                  <TableCell className="min-w-40 font-medium">
                    {a.libelle}
                    {(a.revenus.total !== 0 || a.couts.autres > 0) && <button type="button" className="block py-2 text-sm font-normal text-primary underline underline-offset-2 sm:py-0.5" aria-label={`Voir les lignes, ${a.libelle}`} onClick={() => setDetail(a)}>Voir les lignes</button>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{a.effectif || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMontant(a.couts.total)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMontant(a.revenus.total)}{a.aValider !== 0 && <span className="block whitespace-nowrap text-xs text-amber-800">{formatMontant(a.aValider)} à valider</span>}</TableCell>
                  <TableCell className={`text-right font-semibold tabular-nums ${a.marge < 0 ? "text-red-600" : "text-emerald-700"}`}>{formatMontant(a.marge)}</TableCell>
                  <TableCell className="text-right">{coutUnitaire(a.code)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {ateliers.length === 0 && <p className="p-4 text-sm text-muted-foreground">Aucun coût ni revenu noté cette année.</p>}
        </CardContent>
      </Card>
      {groupes.length > 0 && <ARattacher annee={annee} groupes={groupes} especes={especes} formatMontant={formatMontant} onChange={onChange} />}
      <Dialog open={detail !== null} onOpenChange={(o) => !o && setDetail(null)}>
        {detail && <DetailAtelier annee={annee} atelier={detail} comptes={comptes} especes={especes} formatMontant={formatMontant} onChange={onChange} />}
      </Dialog>
    </>
  )
}

function ARattacher({ annee, groupes, especes, formatMontant, onChange }: { annee: number; groupes: GroupeARattacher[]; especes: EspeceVue[]; formatMontant: (n: number) => string; onChange: () => void }) {
  const { toast } = useToast()
  const peutEcrire = usePeutEcrire()
  const [cible, setCible] = React.useState<Cible | null>(null)
  const [envoi, setEnvoi] = React.useState<string | null>(null)
  const valider = async (g: GroupeARattacher) => {
    if (envoi) return
    setEnvoi(g.id)
    try {
      await rattacher({ annee, cles: g.cles })
      toast({ title: `${g.famille} : proposition validée`, description: `${g.nb} ligne${g.nb > 1 ? "s" : ""}` })
      onChange()
    } catch (err) {
      toast({ variant: "destructive", title: "Rien n’a été enregistré", description: lireRefus(err) })
    } finally {
      setEnvoi(null)
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>À répartir</CardTitle>
        <p className="text-sm text-muted-foreground">Ces montants comptent dans le total de l’élevage, mais dans aucun atelier tant que vous ne les avez pas rattachés.</p>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {groupes.map((g) => {
            const lignes = `${g.nb} ligne${g.nb > 1 ? "s" : ""}`
            return (
              <li key={g.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-medium">{g.famille}, <span className="tabular-nums">{formatMontant(g.montant)}</span>{g.sens === "charge" && " de charges"}</p>
                  <p className="break-words text-sm text-muted-foreground">{lignes} : {g.canaux.slice(0, 4).join(", ")}{g.canaux.length > 4 && "…"}</p>
                  <p className="break-words text-sm">{g.rattachement.lien === "propose" ? <>Proposition : <strong className="font-medium">{decrireParts(g.rattachement.parts, especes)}</strong>. </> : null}{g.rattachement.raison}</p>
                </div>
                {peutEcrire && (
                  <div className="flex shrink-0 gap-2">
                    <Button variant="outline" className="min-h-11 flex-1 sm:min-h-9" disabled={envoi !== null} aria-label={`Choisir l’atelier, ${g.famille}, ${lignes}`} onClick={() => setCible({ titre: `${g.famille}, ${lignes}`, cles: g.cles, parts: g.rattachement.parts, decide: false })}>Choisir</Button>
                    {g.rattachement.lien === "propose" && <Button className="min-h-11 flex-1 sm:min-h-9" disabled={envoi !== null} aria-label={`Valider la proposition, ${g.famille}, ${lignes}`} onClick={() => void valider(g)}>{envoi === g.id ? "Validation…" : "Valider"}</Button>}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </CardContent>
      <Dialog open={cible !== null} onOpenChange={(o) => !o && setCible(null)}>
        {cible && <Choix annee={annee} cible={cible} especes={especes} onClose={() => setCible(null)} onChange={onChange} />}
      </Dialog>
    </Card>
  )
}

function DetailAtelier({ annee, atelier, comptes, especes, formatMontant, onChange }: { annee: number; atelier: AtelierVu; comptes: string; especes: EspeceVue[]; formatMontant: (n: number) => string; onChange: () => void }) {
  const peutEcrire = usePeutEcrire()
  const [cible, setCible] = React.useState<Cible | null>(null)
  const cle = `economie:${annee}:${atelier.code}`
  const { donnees, erreur, recharger } = useChargement<LigneVue[]>(cle, (signal) => lireJson<{ data: LigneVue[] }>(`/api/elevage/economie?annee=${annee}&atelier=${encodeURIComponent(atelier.code)}&${comptes}`, signal).then((r) => r.data))
  const affichage = useAffichageProgressif(donnees ?? [], cle)
  if (cible) return <Choix annee={annee} cible={cible} especes={especes} onClose={() => setCible(null)} onChange={() => { void recharger(); onChange() }} />
  return (
    <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{atelier.libelle}, {annee}</DialogTitle>
        <DialogDescription>Ventes et charges comptées ici. Les achats de lots, les soins et les rations viennent de leurs propres écrans.</DialogDescription>
      </DialogHeader>
      {!!erreur && <EchecChargement message="Le détail n’a pas pu être lu." onReessayer={() => void recharger()} />}
      {!donnees && !erreur && <Skeleton className="h-40 w-full" />}
      {donnees?.length === 0 && <p className="text-sm text-muted-foreground">Aucune ligne.</p>}
      <ul className="divide-y text-sm">
        {affichage.visibles.map((l, i) => (
          <li key={`${l.cle}:${i}`} className="flex items-baseline justify-between gap-3 py-2">
            <div className="min-w-0 break-words">
              <p><span className="tabular-nums text-muted-foreground">{jourAffiche(l.jour)}</span> {l.libelle}</p>
              <p className="text-muted-foreground">{l.canal}. {LIBELLES_LIEN[l.rattachement.lien]}{l.valide ? ` le ${jourAffiche(l.valide.le)}${l.valide.par ? ` par ${l.valide.par}` : ""}` : `. ${l.rattachement.raison}`}</p>
              {peutEcrire && <button type="button" className="py-2 text-primary underline underline-offset-2 sm:py-0.5" aria-label={`Rattacher : ${l.libelle}, ${jourAffiche(l.jour)}`} onClick={() => setCible({ titre: `${l.libelle}, ${jourAffiche(l.jour)}`, cles: [l.cle], parts: l.rattachement.parts, decide: l.valide !== null })}>{estCompte(l.rattachement.lien) ? "Changer d’atelier" : "Rattacher"}</button>}
            </div>
            <span className="shrink-0 text-right tabular-nums">{l.sens === "charge" ? "−" : ""}{formatMontant(l.part)}{l.part !== l.montant && <span className="block text-xs text-muted-foreground">sur {formatMontant(l.montant)}</span>}</span>
          </li>
        ))}
      </ul>
      <AfficherPlus {...affichage} nom="lignes" />
    </DialogContent>
  )
}

const cleDe = (p: { especeId: string | null; lotId: number | null }) => (p.especeId === null ? "commun" : p.lotId ? `${p.especeId}|${p.lotId}` : p.especeId)
function Choix({ annee, cible, especes, onClose, onChange }: { annee: number; cible: Cible; especes: EspeceVue[]; onClose: () => void; onChange: () => void }) {
  const { toast } = useToast()
  const id = React.useId()
  const [parts, setParts] = React.useState(() => (cible.parts.length ? cible.parts : [{ especeId: null, lotId: null, part: 100 }]).map((p) => ({ choix: cible.parts.length ? cleDe(p) : "", part: String(p.part).replace(".", ",") })))
  const [erreur, setErreur] = React.useState<string | null>(null)
  const [envoi, setEnvoi] = React.useState(false)
  const total = parts.reduce((s, p) => s + (lireNombreSaisi(p.part) || 0), 0)
  const envoyer = async (retirer = false) => {
    if (envoi) return
    if (!retirer) {
      if (parts.some((p) => !p.choix)) return setErreur("Choisissez un atelier.")
      if (new Set(parts.map((p) => p.choix)).size !== parts.length) return setErreur("Le même atelier figure deux fois.")
      if (parts.length > 1 && (parts.some((p) => !(lireNombreSaisi(p.part)! > 0)) || Math.abs(total - 100) > 0.011)) return setErreur(`Les parts font ${formatNombre(total, 2)} %. Elles doivent faire 100 %.`)
    }
    setEnvoi(true)
    setErreur(null)
    try {
      await rattacher({ annee, cles: cible.cles, parts: retirer ? null : parts.map((p) => { const [especeId, lot] = p.choix.split("|"); return { especeId: p.choix === "commun" ? null : especeId, lotId: lot ? Number(lot) : null, part: parts.length > 1 ? lireNombreSaisi(p.part)! : 100 } }) })
      toast({ title: retirer ? "Choix retiré" : "Atelier enregistré", description: cible.titre })
      onChange()
      onClose()
    } catch (err) {
      setErreur(lireRefus(err))
    } finally {
      setEnvoi(false)
    }
  }
  const changer = (i: number, champ: "choix" | "part", v: string) => setParts((l) => l.map((p, j) => (j === i ? { ...p, [champ]: v } : p)))
  return (
    <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
      <DialogHeader>
        <DialogTitle>D’où viennent ces montants ?</DialogTitle>
        <DialogDescription>{cible.titre}. Le total de l’élevage ne change pas.</DialogDescription>
      </DialogHeader>
      <form onChange={() => setErreur(null)} noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); void envoyer() }}>
        {parts.map((p, i) => (
          <div key={i} className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <Label htmlFor={`${id}-${i}`}>Atelier ou lot</Label>
              <SelectNatif id={`${id}-${i}`} value={p.choix} onChange={(e) => changer(i, "choix", e.target.value)}>
                <option value="" disabled>Choisir</option>
                {especes.map((e) => e.lots.length > 0
                  ? <optgroup key={e.id} label={e.nom}><option value={e.id}>{e.nom}, sans préciser le lot</option>{e.lots.map((l) => <option key={l.id} value={`${e.id}|${l.id}`}>{l.nom}</option>)}</optgroup>
                  : <option key={e.id} value={e.id}>{e.nom}</option>)}
                <option value="commun">Commun à l’élevage</option>
              </SelectNatif>
            </div>
            {parts.length > 1 && <div className="w-20"><Label htmlFor={`${id}-${i}-part`}>Part, %</Label><ChampDecimal id={`${id}-${i}-part`} value={p.part} onValeur={(v) => changer(i, "part", v)} /></div>}
            {parts.length > 1 && <Button type="button" variant="outline" size="sm" className="h-9" aria-label={`Retirer l’atelier ${i + 1}`} onClick={() => setParts((l) => l.filter((_, j) => j !== i))}>Retirer</Button>}
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => setParts((l) => [...l.map((p) => (l.length === 1 ? { ...p, part: "" } : p)), { choix: "", part: "" }])}>Partager avec un autre atelier</Button>
        {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Annuler</Button>
          {cible.decide && <Button type="button" variant="outline" disabled={envoi} onClick={() => void envoyer(true)}>Revenir à la proposition</Button>}
          <Button type="submit" disabled={envoi}>{envoi ? "Enregistrement…" : "Enregistrer"}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
