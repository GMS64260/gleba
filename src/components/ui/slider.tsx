"use client"

import * as React from "react"
import * as SliderPrimitive from "@radix-ui/react-slider"

import { useVerrouille } from "@/components/exploitation/ZoneSaisie"
import { cn } from "@/lib/utils"

type Props = React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root> & {
  /** Ce que le curseur règle : sans lui, un lecteur d'écran n'annonce que « curseur ». */
  "aria-label": string
}

const Slider = React.forwardRef<React.ElementRef<typeof SliderPrimitive.Root>, Props>(({
  className, disabled, "aria-label": nom, "aria-valuetext": valeurLue, ...props
}, ref) => (
  <SliderPrimitive.Root
    ref={ref}
    // Pas un champ natif : la zone verrouillée ne l'atteint pas d'elle-même.
    disabled={useVerrouille() || disabled}
    className={cn(
      "relative flex w-full touch-none select-none items-center data-[disabled]:opacity-50",
      className
    )}
    {...props}
  >
    <SliderPrimitive.Track className="relative h-2 w-full grow overflow-hidden rounded-full bg-slate-200">
      <SliderPrimitive.Range className="absolute h-full bg-green-600" />
    </SliderPrimitive.Track>
    {/* Le rôle « slider » est porté par la poignée : son nom et sa valeur aussi. */}
    <SliderPrimitive.Thumb aria-label={nom} aria-valuetext={valeurLue} className="block h-5 w-5 rounded-full border-2 border-green-600 bg-white ring-offset-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 cursor-grab active:cursor-grabbing" />
  </SliderPrimitive.Root>
))
Slider.displayName = SliderPrimitive.Root.displayName

export { Slider }
