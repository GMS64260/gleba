"use client"

import { useId } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SelectNatif } from "@/components/ui/select-natif"
import { MODES_ENCAISSEMENT } from "@/lib/validations/reglement"
import { todayLocalISO } from "@/lib/format-utils"

/** Somme reçue du client, ou qui lui est rendue : comment, et quel jour. */
export type SaisieMouvement = { modeReglement: string; date: string }
/** Aucun mode n'est supposé ; la date part du jour même. */
export const mouvementInitial = (): SaisieMouvement => ({ modeReglement: "", date: todayLocalISO() })

export function ChoixMode({ libelle, sansMode, valeur, onChange }: {
  libelle: string
  /** Libellé du choix vide. */
  sansMode: string
  valeur: string
  onChange: (mode: string) => void
}) {
  const id = useId()
  return (
    <div className="space-y-1.5 sm:flex-1">
      <Label htmlFor={id}>{libelle}</Label>
      <SelectNatif id={id} className="min-h-11 text-base sm:min-h-9 sm:text-sm" value={valeur} onChange={(e) => onChange(e.target.value)}>
        <option value="">{sansMode}</option>
        {MODES_ENCAISSEMENT.map((m) => <option key={m} value={m}>{m}</option>)}
      </SelectNatif>
    </div>
  )
}

export function ChampsMouvement({ valeur, onChange, libelleMode, libelleDate, sansMode, children }: {
  valeur: SaisieMouvement
  onChange: (valeur: SaisieMouvement) => void
  libelleMode: string
  libelleDate: string
  sansMode: string
  /** Bouton qui valide la saisie, sur la même ligne quand la place le permet. */
  children?: React.ReactNode
}) {
  const id = useId()
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <ChoixMode libelle={libelleMode} sansMode={sansMode} valeur={valeur.modeReglement} onChange={(modeReglement) => onChange({ ...valeur, modeReglement })} />
      {/* Sans mode, l'argent n'entre dans aucun compte : la date ne servirait à rien. */}
      {valeur.modeReglement && (
        <div className="space-y-1.5 sm:flex-1">
          <Label htmlFor={`${id}-date`}>{libelleDate}</Label>
          <Input id={`${id}-date`} type="date" required className="min-h-11 sm:min-h-9" max={todayLocalISO()} value={valeur.date} onChange={(e) => onChange({ ...valeur, date: e.target.value })} />
        </div>
      )}
      {children}
    </div>
  )
}

/** Vente annulée alors que de l'argent a été reçu : que devient-il ? Aucune réponse n'est supposée. */
export function QuestionArgentRecu<R extends string>({ question, choix, reponse, onReponse, erreur, premierChoix, children }: {
  question: string
  choix: readonly (readonly [reponse: R, titre: string, aide: string])[]
  reponse: R | ""
  onReponse: (reponse: R) => void
  erreur: string | null
  premierChoix?: React.Ref<HTMLInputElement>
  /** Ce que la réponse choisie demande de préciser. */
  children?: React.ReactNode
}) {
  const id = useId()
  return (
    <div className="space-y-3">
      <fieldset className="space-y-2" aria-describedby={erreur ? `${id}-erreur` : undefined}>
        <legend className="text-sm font-medium">{question}</legend>
        {choix.map(([valeur, titre, aide], rang) => (
          <label key={valeur} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-input p-3 has-[:checked]:border-primary">
            <input ref={rang === 0 ? premierChoix : undefined} type="radio" name={`${id}-reponse`} className="mt-0.5 size-4 shrink-0 accent-teal-700" checked={reponse === valeur} onChange={() => onReponse(valeur)} />
            <span className="text-sm"><span className="block font-medium">{titre}</span><span className="block text-muted-foreground">{aide}</span></span>
          </label>
        ))}
      </fieldset>
      {children}
      {erreur && <p id={`${id}-erreur`} role="alert" className="text-sm text-destructive">{erreur}</p>}
    </div>
  )
}
