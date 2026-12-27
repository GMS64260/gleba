"use client"

/**
 * « Annuler » et « Rétablir » du plan 2D (#4), aussi par Ctrl+Z et Ctrl+Maj+Z.
 *
 * Un déplacement passe par des dizaines de positions : un geste s'arrête quand
 * plus rien ne bouge et que le doigt ou la souris est levé.
 */
import * as React from "react"
import { appliquerGeste, gesteEntre, type Geste, type VuePlan } from "@/lib/jardin/annulation-plan"

const PAUSE_MS = 500
const GESTES_MAX = 50

type Id = string | number

export function useAnnulationPlan<P extends { id: Id }, O extends { id: Id }, A extends { id: Id }>({ lire, ecrire, actif, cle }: {
  /** Dernier plan affiché. */
  lire: () => VuePlan<P, O, A>
  /** Pose un plan annulé ou rétabli ; il s'enregistre comme un geste ordinaire. */
  ecrire: (vue: VuePlan<P, O, A>) => void
  actif: boolean
  /** Un autre plan (parcelle, année) : ses gestes ne sont plus ceux d'ici. */
  cle: string
}) {
  const [faits, setFaits] = React.useState<Geste[]>([])
  const [annules, setAnnules] = React.useState<Geste[]>([])
  const avantRef = React.useRef<VuePlan<P, O, A> | null>(null)
  const minuteurRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const appuiRef = React.useRef(false)
  const lireRef = React.useRef(lire)
  lireRef.current = lire
  const pilesRef = React.useRef({ faits, annules })
  pilesRef.current = { faits, annules }

  const poser = React.useCallback((piles: { faits: Geste[]; annules: Geste[] }) => {
    pilesRef.current = piles
    setFaits(piles.faits)
    setAnnules(piles.annules)
  }, [])

  const terminer = React.useCallback(() => {
    clearTimeout(minuteurRef.current)
    const avant = avantRef.current
    avantRef.current = null
    const geste = avant && gesteEntre(avant, lireRef.current())
    // Un geste nouveau efface ce qui restait à rétablir.
    if (geste) poser({ faits: [...pilesRef.current.faits, geste].slice(-GESTES_MAX), annules: [] })
  }, [poser])

  const attendre = React.useCallback(() => {
    clearTimeout(minuteurRef.current)
    minuteurRef.current = setTimeout(() => { if (!appuiRef.current) terminer() }, PAUSE_MS)
  }, [terminer])

  /** À appeler à chaque changement du plan, AVANT son rendu. `avant` : quand la place de départ n'est plus celle affichée. */
  const noter = React.useCallback((avant?: VuePlan<P, O, A>) => {
    avantRef.current ??= avant ?? lireRef.current()
    attendre()
  }, [attendre])

  React.useEffect(() => {
    // Reprendre un élément aussitôt après un autre : deux gestes, pas un seul.
    const appuyer = () => {
      if (!appuiRef.current) terminer()
      appuiRef.current = true
    }
    const lever = () => {
      appuiRef.current = false
      if (avantRef.current) attendre()
    }
    window.addEventListener("pointerdown", appuyer, true)
    window.addEventListener("pointerup", lever, true)
    window.addEventListener("pointercancel", lever, true)
    return () => {
      clearTimeout(minuteurRef.current)
      window.removeEventListener("pointerdown", appuyer, true)
      window.removeEventListener("pointerup", lever, true)
      window.removeEventListener("pointercancel", lever, true)
    }
  }, [attendre, terminer])

  React.useEffect(() => {
    clearTimeout(minuteurRef.current)
    avantRef.current = null
    poser({ faits: [], annules: [] })
  }, [cle, poser])

  const rejouer = React.useCallback((sens: "annuler" | "retablir") => {
    terminer()
    const { faits, annules } = pilesRef.current
    const source = [...(sens === "annuler" ? faits : annules)]
    const autre = [...(sens === "annuler" ? annules : faits)]
    for (let geste = source.pop(); geste; geste = source.pop()) {
      const resultat = appliquerGeste(lireRef.current(), geste)
      if (!resultat) continue
      autre.push(resultat.inverse)
      ecrire(resultat.vue)
      break
    }
    poser(sens === "annuler" ? { faits: source, annules: autre } : { faits: autre, annules: source })
  }, [ecrire, poser, terminer])

  React.useEffect(() => {
    if (!actif) return
    const clavier = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const touche = e.key.toLowerCase()
      const sens = touche === "z" ? (e.shiftKey ? "retablir" : "annuler") : touche === "y" ? "retablir" : null
      const cible = e.target instanceof HTMLElement ? e.target : null
      // Dans un champ de texte, Ctrl+Z reste celui de la saisie ; sous un dialogue, le plan ne bouge pas.
      if (!sens || cible?.isContentEditable || cible?.closest("input:not([type=range]):not([type=checkbox]), textarea, [role=dialog], [role=alertdialog]")) return
      e.preventDefault()
      rejouer(sens)
    }
    window.addEventListener("keydown", clavier)
    return () => window.removeEventListener("keydown", clavier)
  }, [actif, rejouer])

  return {
    noter,
    annuler: actif && faits.length > 0 ? () => rejouer("annuler") : null,
    retablir: actif && annules.length > 0 ? () => rejouer("retablir") : null,
  }
}
