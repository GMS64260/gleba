"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"

type Periode = { regimeTva: string; dateEffet: string | null }
const jourFr = (jour: string) => `${jour.slice(8, 10)}/${jour.slice(5, 7)}/${jour.slice(0, 4)}`
export const aujourdhuiParis = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())

/**
 * Périodes du régime de TVA de l'exploitation. Le FEC, l'aide CA3 et Économie
 * du lait traitent chaque vente ou dépense sans facture selon le régime en
 * vigueur à sa date. Un changement fait avant que Gleba ne tienne cet
 * historique se déclare ici ; le régime du jour se change sur la fiche.
 */
export function HistoriqueRegimeTva({ regimes, libelles, version }: { regimes: readonly string[]; libelles: Record<string, string>; version: number }) {
  const prefixe = React.useId()
  const [periodes, setPeriodes] = React.useState<Periode[] | null>(null)
  const [brouillon, setBrouillon] = React.useState<Periode[] | null>(null)
  const [envoi, setEnvoi] = React.useState(false)
  const [erreur, setErreur] = React.useState("")
  const [confirmation, setConfirmation] = React.useState("")

  const charger = React.useCallback(async () => {
    try {
      const res = await fetch("/api/exploitation/regimes-tva", { cache: "no-store" })
      if (!res.ok) throw new Error()
      setPeriodes((await res.json()).data ?? [])
    } catch { setPeriodes([]) }
  }, [])
  React.useEffect(() => { void charger() }, [charger, version])

  if (!periodes?.length) return null
  const libelle = (r: string) => libelles[r] ?? r
  const modifier = (i: number, champ: Partial<Periode>) => { setErreur(""); setBrouillon((b) => b && b.map((p, j) => (j === i ? { ...p, ...champ } : p))) }
  const enregistrer = async () => {
    if (!brouillon) return
    setEnvoi(true); setErreur(""); setConfirmation("")
    try {
      const res = await fetch("/api/exploitation/regimes-tva", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ periodes: brouillon }) })
      const corps = await res.json().catch(() => null)
      if (!res.ok) { setErreur(corps?.error ?? "L’historique n’a pas pu être enregistré. Réessayez."); return }
      setPeriodes(corps.data); setBrouillon(null)
      setConfirmation("Historique enregistré. Un FEC ou une aide CA3 déjà exportés sur ces périodes donneront un résultat différent si vous les refaites.")
    } catch { setErreur("Connexion interrompue. Vérifiez votre réseau puis réessayez.") }
    finally { setEnvoi(false) }
  }

  return (
    <section aria-labelledby={`${prefixe}-titre`} className="mt-3 space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
      <h3 id={`${prefixe}-titre`} className="font-medium">Historique du régime de TVA</h3>
      <p className="text-xs text-slate-600">Les ventes et dépenses sans facture sont traitées, dans le FEC et l’aide CA3, selon le régime en vigueur à leur date.</p>
      {!brouillon && (
        <>
          <ul className="list-disc space-y-1 pl-5">
            {periodes.map((p, i) => <li key={i}>{libelle(p.regimeTva)} : {p.dateEffet ? `à partir du ${jourFr(p.dateEffet)}` : "depuis l’origine"}</li>)}
          </ul>
          {confirmation && <p role="status" className="text-xs text-slate-600">{confirmation}</p>}
          <Button type="button" variant="outline" className="min-h-11" onClick={() => { setConfirmation(""); setErreur(""); setBrouillon(periodes) }}>Corriger l’historique</Button>
        </>
      )}
      {brouillon && (
        <div className="space-y-3">
          <p className="text-xs text-slate-600">Si votre régime a changé avant d’être suivi ici, ajoutez la période d’avant et la date du changement. La dernière période reste votre régime actuel.</p>
          {brouillon.map((p, i) => {
            const derniere = i === brouillon.length - 1
            return (
              <div key={i} className="grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
                <div>
                  <Label htmlFor={`${prefixe}-regime-${i}`}>Régime{derniere ? " actuel" : ""}</Label>
                  <select id={`${prefixe}-regime-${i}`} className="h-10 w-full rounded-md border border-slate-300 bg-white px-3" value={p.regimeTva} disabled={envoi || derniere} onChange={(e) => modifier(i, { regimeTva: e.target.value })}>
                    {regimes.map((r) => <option key={r} value={r}>{libelle(r)}</option>)}
                  </select>
                </div>
                <div>
                  <Label htmlFor={`${prefixe}-date-${i}`}>À partir du</Label>
                  {i === 0
                    ? <p id={`${prefixe}-date-${i}`} className="flex h-10 items-center text-slate-600">l’origine</p>
                    : <input id={`${prefixe}-date-${i}`} type="date" className="h-10 w-full rounded-md border border-slate-300 bg-white px-3" max={aujourdhuiParis()} value={p.dateEffet ?? ""} disabled={envoi} onChange={(e) => modifier(i, { dateEffet: e.target.value || null })} />}
                </div>
                {!derniere && <Button type="button" variant="ghost" className="min-h-11" disabled={envoi} onClick={() => { setErreur(""); setBrouillon((b) => b && b.filter((_, j) => j !== i).map((q, j) => (j === 0 ? { ...q, dateEffet: null } : q))) }}>Retirer</Button>}
              </div>
            )
          })}
          {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="min-h-11" disabled={envoi} onClick={() => { setErreur(""); setBrouillon((b) => b && [{ regimeTva: regimes.find((r) => r !== b[0].regimeTva) ?? b[0].regimeTva, dateEffet: null }, { ...b[0], dateEffet: b[0].dateEffet ?? "" }, ...b.slice(1)]) }}>Ajouter une période antérieure</Button>
            <Button type="button" className="min-h-11" disabled={envoi || brouillon.some((p, i) => i > 0 && !p.dateEffet)} onClick={() => void enregistrer()}>{envoi ? "Enregistrement…" : "Enregistrer l’historique"}</Button>
            <Button type="button" variant="ghost" className="min-h-11" disabled={envoi} onClick={() => { setErreur(""); setBrouillon(null) }}>Annuler</Button>
          </div>
        </div>
      )}
    </section>
  )
}
