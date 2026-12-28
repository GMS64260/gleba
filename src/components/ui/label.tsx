"use client"

import * as React from "react"
import * as LabelPrimitive from "@radix-ui/react-label"
import { cva, type VariantProps } from "class-variance-authority"

import { champDuLibelle, CHAMPS_NOMMABLES } from "@/lib/saisie/libelle-champ"
import { cn } from "@/lib/utils"

const labelVariants = cva(
  "text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
)

/**
 * Un libellé posé au-dessus de son champ le nomme : le toucher donne le focus,
 * un lecteur d'écran l'annonce. Sans `htmlFor`, près de quatre cents libellés
 * n'étaient reliés à rien (signalement du 2026-12-27) ; ils le sont ici, au champ
 * qui les suit. `htmlFor` reste à écrire quand le champ n'est pas juste après.
 */
const Label = React.forwardRef<
  React.ElementRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root> &
    VariantProps<typeof labelVariants>
>(({ className, ...props }, ref) => {
  const libelle = React.useRef<HTMLLabelElement | null>(null)
  const relie = React.useRef<HTMLElement | null>(null)
  const idChamp = `champ-${React.useId()}`
  const poser = React.useCallback((element: HTMLLabelElement | null) => {
    libelle.current = element
    if (typeof ref === "function") ref(element)
    else if (ref) ref.current = element
  }, [ref])

  // À chaque rendu : le champ change quand une liste se charge ou qu'un choix en montre un autre.
  React.useEffect(() => {
    const element = libelle.current
    if (!element || props.htmlFor !== undefined || element.querySelector(CHAMPS_NOMMABLES)) return
    const champ = champDuLibelle(element)
    if (relie.current && relie.current !== champ && relie.current.id === idChamp) relie.current.removeAttribute("id")
    relie.current = champ
    if (!champ) { element.removeAttribute("for"); return }
    if (!champ.id) champ.id = idChamp
    if (element.htmlFor !== champ.id) element.htmlFor = champ.id
  })

  return <LabelPrimitive.Root ref={poser} className={cn(labelVariants(), className)} {...props} />
})
Label.displayName = LabelPrimitive.Root.displayName

export { Label }
