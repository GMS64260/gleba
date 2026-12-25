import { cn } from "@/lib/utils"
import type { NiveauEau } from "@/lib/jardin/arrosage-plan"
import { TONS_EAU, type EtatGoutte } from "./tons"

const CONTOUR = "M0 -0.5 C0.1 -0.3 0.36 -0.1 0.36 0.14 A0.36 0.36 0 0 1 -0.36 0.14 C-0.36 -0.1 -0.1 -0.3 0 -0.5 Z"

/** L'eau qui reste : pleine, à moitié, un fond, vide. Lisible sans la couleur. */
const EAU_RESTANTE: Record<NiveauEau, string | null> = {
  bien: CONTOUR,
  surveiller: "M-0.36 0.14 A0.36 0.36 0 0 0 0.36 0.14 Z",
  arroser: "M-0.285 0.36 A0.36 0.36 0 0 0 0.285 0.36 Z",
  critique: null,
}

/** Point d'interrogation tracé : une police changerait d'un appareil, ou de l'export PNG, à l'autre. */
const INTERROGATION = "M-0.13 0.03 A0.13 0.13 0 1 1 0.05 0.15 Q0 0.18 0 0.25 M0 0.39 V0.391"

/** Goutte centrée sur l'origine, haute de 1 : à placer dans un SVG existant. */
export function TraceGoutte({ etat }: { etat: EtatGoutte }) {
  const { trait, plein } = TONS_EAU[etat]
  const reste = etat === "inconnu" || etat === "exclue" ? null : EAU_RESTANTE[etat]
  return (
    <>
      <path d={CONTOUR} fill="#fffdf6" />
      {reste && <path d={reste} fill={plein} />}
      <path
        d={CONTOUR} fill="none" stroke={trait} strokeWidth={0.1} strokeLinejoin="round"
        strokeDasharray={etat === "inconnu" ? "0.16 0.12" : undefined}
      />
      {etat === "inconnu" && <path d={INTERROGATION} fill="none" stroke={trait} strokeWidth={0.09} strokeLinecap="round" strokeLinejoin="round" />}
      {etat === "exclue" && <path d="M-0.4 0.42 L0.4 -0.38" stroke={trait} strokeWidth={0.1} strokeLinecap="round" />}
    </>
  )
}

/** Goutte seule. Toujours à côté d'un texte qui dit l'état. */
export function Goutte({ etat, className }: { etat: EtatGoutte; className?: string }) {
  return (
    <svg viewBox="-0.6 -0.6 1.2 1.2" aria-hidden="true" className={cn("h-5 w-5 shrink-0", className)}>
      <TraceGoutte etat={etat} />
    </svg>
  )
}
