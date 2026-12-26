"use client"

import * as React from "react"

import { Input } from "@/components/ui/input"
import {
  enVirgule,
  filtrerSaisieDecimale,
  lireNombreSaisi,
  motifRefusNombre,
  valeurDeSaisie,
  versChampNombre,
  versSaisieNombre,
} from "@/lib/saisie/nombre"

type Props = Omit<React.ComponentProps<"input">, "type" | "value" | "onChange" | "inputMode"> & {
  value: string
  /** Reçoit la saisie filtrée (chiffres et un séparateur), à relire avec `lireNombreSaisi`. */
  onValeur: (saisie: string) => void
  /** Autorise un signe moins en tête. */
  negatif?: boolean
}

/**
 * Champ pour un nombre à décimales : clavier décimal sur téléphone, virgule
 * et point acceptés quelle que soit la langue du navigateur.
 *
 * Un `<input type="number">` suit la langue du NAVIGATEUR : réglé sur
 * l'anglais, il avale la virgule de « 2,50 » et le formulaire envoie 250
 * (équipe debug, D72). Ce champ garde la saisie telle quelle, en texte ;
 * `lireNombreSaisi` la convertit à l'envoi.
 */
export const ChampDecimal = React.forwardRef<HTMLInputElement, Props>(
  ({ value, onValeur, negatif, ...props }, ref) => {
    // Le texte tapé reste tel quel ; une valeur venue d'ailleurs prend la virgule.
    const [tapee, setTapee] = React.useState<string | null>(null)
    return (
      <Input
        ref={ref}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        // Un nombre négatif saisi là où il n'a pas de sens reste visible et signalé (D114).
        aria-invalid={!negatif && String(value ?? "").trim().startsWith("-") ? true : undefined}
        {...props}
        value={typeof value === "string" && value !== tapee ? enVirgule(value) : value}
        onChange={(e) => {
          const texte = filtrerSaisieDecimale(e.target.value)
          setTapee(texte)
          onValeur(texte)
        }}
      />
    )
  },
)
ChampDecimal.displayName = "ChampDecimal"

/**
 * Une saisie illisible (« 52,50. ») se transmet vide au code appelant. Dans un
 * formulaire en `noValidate`, l'envoi effaçait alors la valeur enregistrée et
 * l'écran annonçait « Enregistré » : le champ arrête lui-même l'envoi et dit pourquoi.
 */
function useRefusSaisieIllisible(champ: React.RefObject<HTMLInputElement | null>, saisie: string) {
  const illisible = Number.isNaN(lireNombreSaisi(saisie))
  React.useEffect(() => {
    const formulaire = champ.current?.form
    if (!illisible || !formulaire) return
    const refuser = (envoi: Event) => {
      if (!champ.current || champ.current.disabled) return
      envoi.preventDefault()
      envoi.stopImmediatePropagation()
      champ.current.reportValidity()
    }
    formulaire.addEventListener("submit", refuser, true)
    return () => formulaire.removeEventListener("submit", refuser, true)
  }, [champ, illisible])
}

type PropsNombre = Omit<Props, "value" | "onValeur"> & {
  value: number | null | undefined
  /** Reçoit le nombre lu, ou `null` pour un champ vide ou une saisie incomplète. */
  onNombre: (valeur: number | null) => void
}

/**
 * Variante pour un état NUMÉRIQUE (react-hook-form, par exemple) : garde la
 * saisie en texte tant qu'on tape (« 2, » ne redevient pas « 2 »), et se
 * réaligne quand la valeur change de l'extérieur (réinitialisation, choix
 * d'une planche qui préremplit la longueur).
 */
export const ChampDecimalNombre = React.forwardRef<HTMLInputElement, PropsNombre>(
  ({ value, onNombre, ...props }, ref) => {
    const [saisie, setSaisie] = React.useState(() => versChampNombre(value))
    React.useEffect(() => {
      setSaisie((courante) => {
        const lue = lireNombreSaisi(courante)
        const memeValeur = (lue === null || Number.isNaN(lue) ? null : lue) === (value ?? null)
        return memeValeur ? courante : versChampNombre(value)
      })
    }, [value])
    return (
      <ChampDecimal
        ref={ref}
        {...props}
        value={saisie}
        onValeur={(texte) => {
          setSaisie(texte)
          const n = lireNombreSaisi(texte)
          onNombre(n === null || Number.isNaN(n) ? null : n)
        }}
      />
    )
  },
)
ChampDecimalNombre.displayName = "ChampDecimalNombre"

type PropsChampNombre = Omit<React.ComponentProps<"input">, "type" | "value"> & {
  value?: string | number | null
  /**
   * Entier attendu : clavier à chiffres sur téléphone, et une valeur à
   * décimales est refusée (« Indiquez un nombre entier. »). La virgule n'est
   * pas retirée de la saisie : « 1,5 » deviendrait 15 sans rien dire.
   */
  entier?: boolean
  /** Valeur négative légitime (longitude, température) : clavier complet, celui des décimales n'a pas de signe moins sur iPhone. */
  negatif?: boolean
  /** Balise `<input>` nue, sans les classes du champ standard (écrans qui stylent eux-mêmes). */
  brut?: boolean
}

const nombreOuNull = (v: string | number | null | undefined): number | null => {
  const n = lireNombreSaisi(v)
  return n === null || Number.isNaN(n) ? null : n
}

/**
 * Remplaçant direct d'un `<input type="number">` : mêmes props, même
 * `onChange`, mais la saisie est du texte.
 *
 * Un champ numérique natif suit la langue du navigateur et avale la virgule
 * (« 2,50 » enregistré 250, ou champ rendu vide, équipe debug D72). Ici la
 * virgule et le point se tapent tous les deux, et le code appelant reçoit ce
 * qu'il recevait déjà : `e.target.value` est le nombre en notation à point
 * (« 2.5 »), `''` si le champ est vide ou illisible. `parseFloat`, `Number` et
 * un envoi tel quel au serveur restent donc justes sans rien changer autour.
 *
 * Les bornes `min`, `max` et `step` ne sont plus vérifiées par le navigateur
 * sur un champ texte : elles le sont ici (`setCustomValidity`), de sorte qu'un
 * formulaire refuse toujours l'envoi d'une valeur hors bornes, avec un message
 * en français. Le pas n'est vérifié que si `min` est donné, comme le faisait
 * en pratique un champ natif contrôlé (voir `motifRefusNombre`).
 */
export const ChampNombre = React.forwardRef<HTMLInputElement, PropsChampNombre>(
  ({ value, defaultValue, onChange, entier, negatif, brut, min, max, step, ...props }, ref) => {
    const controle = value !== undefined
    const [saisie, setSaisie] = React.useState(() =>
      versSaisieNombre(controle ? value : (defaultValue as string | number | undefined)),
    )
    // Tant que la valeur de l'état désigne le nombre tapé, le texte tapé reste
    // (« 2, » ne redevient pas « 2 ») ; il se réaligne quand elle change d'ailleurs.
    React.useEffect(() => {
      if (!controle) return
      setSaisie((courante) => (nombreOuNull(courante) === nombreOuNull(value) ? courante : versSaisieNombre(value)))
    }, [controle, value])

    const interne = React.useRef<HTMLInputElement | null>(null)
    const poserRef = React.useCallback(
      (noeud: HTMLInputElement | null) => {
        interne.current = noeud
        if (typeof ref === "function") ref(noeud)
        else if (ref) ref.current = noeud
      },
      [ref],
    )
    const refus = motifRefusNombre(saisie, { min, max, step, entier })
    React.useEffect(() => {
      interne.current?.setCustomValidity?.(refus)
    }, [refus])
    useRefusSaisieIllisible(interne, saisie)

    const Balise = brut ? "input" : Input
    return (
      <Balise
        ref={poserRef}
        type="text"
        inputMode={negatif ? "text" : entier ? "numeric" : "decimal"}
        autoComplete="off"
        {...props}
        // Après les props : le refus des bornes reste annoncé même si l'appelant passe son propre état.
        aria-invalid={refus ? true : props["aria-invalid"]}
        value={saisie}
        onChange={(e) => {
          const texte = filtrerSaisieDecimale(e.target.value)
          setSaisie(texte)
          if (!onChange) return
          const n = lireNombreSaisi(texte)
          const cible = {
            value: valeurDeSaisie(texte),
            valueAsNumber: n === null ? NaN : n,
            name: e.target.name,
            id: e.target.id,
            type: "number",
            checked: false,
          }
          onChange({
            ...e,
            target: cible,
            currentTarget: cible,
            preventDefault: () => e.preventDefault(),
            stopPropagation: () => e.stopPropagation(),
          } as unknown as React.ChangeEvent<HTMLInputElement>)
        }}
      />
    )
  },
)
ChampNombre.displayName = "ChampNombre"
