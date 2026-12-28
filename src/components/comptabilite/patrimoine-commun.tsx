"use client"

/** Ce que partagent les écrans Investissements, Emprunts et Trésorerie : envoi d'une saisie, champ, parts d'ateliers. */

import * as React from "react"
import { Button } from "@/components/ui/button"
import { ChampDecimal } from "@/components/ui/champ-decimal"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import type { PartsAteliers } from "@/lib/comptabilite/amortissements"
import { MODULE_COMPTA_LABELS, MODULES_COMPTA, type ModuleCompta } from "@/lib/comptabilite/modules"
import { formatMontantDevise, formatNombre } from "@/lib/format-utils"
import { lireNombreSaisi } from "@/lib/saisie/nombre"
import type { Devise } from "@/lib/territoires"

export const enTexte = (n: number) => String(n).replace(".", ",")
/** Un compte bancaire peut être tenu dans une devise que Gleba n'écrit pas : le montant porte alors son code. */
export const montantEn = (n: number, devise: string) => (devise === "EUR" || devise === "XPF" ? formatMontantDevise(n, devise as Devise) : `${formatNombre(n, 2)} ${devise}`)

export async function envoyerSaisie(adresse: string, method: "POST" | "PUT" | "DELETE", corps?: unknown): Promise<void> {
  const res = await fetch(adresse, { method, ...(corps === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) }) })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "L’enregistrement a été refusé.")
}

/** Un envoi à la fois ; son refus reste à l'écran, la saisie aussi. */
export function useEnvoi() {
  const [erreur, setErreur] = React.useState<string | null>(null)
  const [envoi, setEnvoi] = React.useState(false)
  const envoyer = async (geste: () => Promise<void>) => {
    if (envoi) return
    setEnvoi(true)
    setErreur(null)
    try {
      await geste()
    } catch (e) {
      setErreur(e instanceof TypeError ? "Pas de connexion. Votre saisie est toujours là, réessayez." : e instanceof Error ? e.message : "L’enregistrement a été refusé.")
    } finally {
      setEnvoi(false)
    }
  }
  return { erreur, setErreur, envoi, envoyer }
}

/** Le refus vient sous les yeux et au lecteur d'écran, même au bas d'un long formulaire. */
export function Refus({ message }: { message: string | null }) {
  const ref = React.useRef<HTMLParagraphElement>(null)
  React.useEffect(() => { if (message) ref.current?.focus() }, [message])
  return message ? <p ref={ref} tabIndex={-1} role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">{message}</p> : null
}

export function Champ({ id, label, aide, className, children }: { id: string; label: string; aide?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return <div className={className}><Label htmlFor={id}>{label}</Label>{children}{aide && <p id={`${id}-aide`} className="mt-1 text-sm text-muted-foreground">{aide}</p>}</div>
}

export function Chiffre({ nom, children, note }: { nom: string; children: React.ReactNode; note?: React.ReactNode }) {
  return <div><dt className="text-sm text-muted-foreground">{nom}</dt><dd className="text-xl font-semibold tabular-nums">{children}</dd>{note && <dd className="text-sm text-muted-foreground">{note}</dd>}</div>
}

export const decrireAteliers = (parts: PartsAteliers) => parts.map((p) => (parts.length > 1 ? `${MODULE_COMPTA_LABELS[p.atelier]} ${formatNombre(p.part, 2)} %` : MODULE_COMPTA_LABELS[p.atelier])).join(", ")

export type PartsSaisies = { atelier: ModuleCompta; part: string }[]
export const partsEnSaisie = (parts: PartsAteliers): PartsSaisies => parts.map((p) => ({ atelier: p.atelier, part: enTexte(p.part) }))
/** Parts lues, ou la phrase qui dit ce qui ne va pas. */
export function lireParts(parts: PartsSaisies): PartsAteliers | string {
  if (parts.length === 1) return [{ atelier: parts[0].atelier, part: 100 }]
  const lues = parts.map((p) => ({ atelier: p.atelier, part: lireNombreSaisi(p.part) ?? 0 })), total = lues.reduce((s, p) => s + p.part, 0)
  if (new Set(lues.map((p) => p.atelier)).size !== lues.length) return "Le même atelier figure deux fois."
  if (lues.some((p) => !(p.part > 0)) || Math.abs(total - 100) > 0.011) return `Les parts des ateliers font ${formatNombre(total, 2)} %. Elles doivent faire 100 %.`
  return lues
}

export function ChampAteliers({ id, valeur, onChange }: { id: string; valeur: PartsSaisies; onChange: (v: PartsSaisies) => void }) {
  const libre = MODULES_COMPTA.find((m) => !valeur.some((p) => p.atelier === m))
  const changer = (i: number, p: Partial<PartsSaisies[number]>) => onChange(valeur.map((x, j) => (j === i ? { ...x, ...p } : x)))
  return (
    <fieldset>
      <legend className="text-sm font-medium">Atelier{valeur.length > 1 ? "s" : ""}</legend>
      <div className="space-y-2">
        {valeur.map((p, i) => (
          <div key={i} className="flex items-center gap-2">
            <SelectNatif id={`${id}-${i}`} aria-label={`Atelier ${i + 1}`} className="flex-1" value={p.atelier} onChange={(e) => changer(i, { atelier: e.target.value as ModuleCompta })}>{MODULES_COMPTA.map((m) => <option key={m} value={m}>{MODULE_COMPTA_LABELS[m]}</option>)}</SelectNatif>
            {valeur.length > 1 && <>
              <ChampDecimal className="w-20" aria-label={`Part de ${MODULE_COMPTA_LABELS[p.atelier]}, en pourcentage`} value={p.part} onValeur={(part) => changer(i, { part })} />
              <span className="text-sm text-muted-foreground">%</span>
              <Button type="button" variant="ghost" size="sm" className="min-h-11 sm:min-h-9" aria-label={`Retirer ${MODULE_COMPTA_LABELS[p.atelier]}`} onClick={() => onChange(valeur.filter((_, j) => j !== i))}>Retirer</Button>
            </>}
          </div>
        ))}
        {libre && <Button type="button" variant="outline" size="sm" className="min-h-11 sm:min-h-9" onClick={() => onChange([...valeur, { atelier: libre, part: "" }])}>Partager avec un autre atelier</Button>}
      </div>
    </fieldset>
  )
}
