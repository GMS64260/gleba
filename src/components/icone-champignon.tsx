import type { SVGProps } from "react"

/** Champignon au trait : la bibliothèque d'icônes n'en a pas. Même grille et même épaisseur que les siennes. */
export function IconeChampignon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 256 256" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth={16} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M24 132a104 92 0 0 1 208 0 12 12 0 0 1-12 12H36a12 12 0 0 1-12-12Z" />
      <path d="M100 144c0 26-12 38-12 56a16 16 0 0 0 16 16h48a16 16 0 0 0 16-16c0-18-12-30-12-56M96 84h.1M152 104h.1" />
    </svg>
  )
}
