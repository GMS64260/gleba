import * as React from "react"
import { cn } from "@/lib/utils"
import type { EauPlanche, NiveauEau } from "@/lib/jardin/arrosage-plan"
import { TraceGoutte } from "./GoutteEau"
import { etatGoutte, TONS_EAU, type EtatGoutte } from "./tons"

/**
 * Un motif par manque d'eau, du semis de points aux craquelures : l'échelle se
 * lit aussi sans la couleur. Côté du carreau et tracé en pixels d'écran.
 */
const MOTIFS: Partial<Record<EtatGoutte, { cote: number; trace: React.ReactNode }>> = {
  surveiller: {
    cote: 8,
    trace: <path d="M2 2h0M6 6h0" strokeWidth={2.2} />,
  },
  arroser: {
    cote: 7,
    trace: <path d="M-1.75 1.75l3.5-3.5M0 7l7-7M5.25 8.75l3.5-3.5" strokeWidth={1.5} strokeLinecap="butt" />,
  },
  critique: {
    cote: 18,
    trace: <path d="M0 6l5 1 4-4 4 3 5 0M9 3l-1-3M5 7l-1 5 4 6M4 12l-4 2M18 14l-4-2-1-6M14 12l-6 6" strokeWidth={1.4} />,
  },
}

/** Pose un motif de taille constante à l'écran. `echelle` : unités du plan par pixel. */
function MotifEau({ id, etat, echelle = 1 }: { id: string; etat: EtatGoutte; echelle?: number }) {
  const motif = MOTIFS[etat]
  if (!motif) return null
  return (
    <pattern
      id={id} patternUnits="userSpaceOnUse" width={motif.cote} height={motif.cote} patternTransform={`scale(${echelle})`}
      fill="none" stroke={TONS_EAU[etat].trait} strokeLinecap="round" strokeLinejoin="round"
    >
      {motif.trace}
    </pattern>
  )
}

/** Ce que l'eau ajoute à une planche : voile, motif et bord. Rien quand elle va bien. */
function PeauEau({ etat, motif, forme }: {
  etat: EtatGoutte
  /** Identifiant du motif déjà posé dans les `<defs>`. */
  motif: string
  forme: { x?: number; y?: number; width: number; height: number; rx: number }
}) {
  const { voile, trait } = TONS_EAU[etat]
  if (!voile && etat !== "inconnu") return null
  const bord = { ...forme, fill: "none", vectorEffect: "non-scaling-stroke" as const }
  return voile ? (
    <>
      <rect {...forme} fill={voile} fillOpacity={0.87} />
      <rect {...forme} fill={`url(#${motif})`} />
      <rect {...bord} stroke={trait} strokeWidth={etat === "critique" ? 2.5 : 1.5} />
    </>
  ) : (
    <>
      {/* Liseré clair sous les pointillés : lisibles sur la terre comme sur le feuillage. */}
      <rect {...bord} stroke="#fffdf6" strokeWidth={3} />
      <rect {...bord} stroke={trait} strokeWidth={1.5} strokeDasharray="4 3" />
    </>
  )
}

interface PlancheDessinee {
  id: string
  largeur: number | null
  longueur: number | null
  posX: number | null
  posY: number | null
  rotation2D: number | null
}

/**
 * Manque d'eau posé sur les planches du plan 2D : voile, motif et bord. Seul le
 * manque se voit : une planche assez arrosée, hors arrosage ou sans culture
 * garde son aspect ; un besoin inconnu n'ajoute qu'un bord en pointillés.
 */
export function CoucheArrosage({ planches, eau, scale }: {
  planches: readonly PlancheDessinee[]
  eau: ReadonlyMap<string, EauPlanche>
  /** Pixels par mètre. */
  scale: number
}) {
  return (
    <g pointerEvents="none" aria-hidden="true" data-couche="arrosage">
      <defs>
        {(Object.keys(MOTIFS) as NiveauEau[]).map(etat => <MotifEau key={etat} id={`eau-${etat}`} etat={etat} echelle={1 / scale} />)}
      </defs>
      {planches.map(p => {
        const etatEau = eau.get(p.id)
        if (!etatEau || etatEau.inconnu === "sans-culture") return null
        const etat = etatGoutte(etatEau)
        if (!TONS_EAU[etat].voile && etat !== "inconnu") return null
        const w = p.largeur ?? 0.8, l = p.longueur ?? 2
        return (
          <g
            key={p.id} data-eau={etat}
            transform={`translate(${p.posX ?? 0} ${p.posY ?? 0}) rotate(${p.rotation2D ?? 0} ${w / 2} ${l / 2})`}
          >
            <PeauEau etat={etat} motif={`eau-${etat}`} forme={{ width: w, height: l, rx: 0.05 }} />
          </g>
        )
      })}
    </g>
  )
}

/** Vignette de légende : une planche en petit, avec la goutte de son étiquette. */
export function EchantillonEau({ etat, className }: { etat: EtatGoutte; className?: string }) {
  const id = `eau-legende${React.useId().replace(/:/g, "")}`
  const forme = { x: 1.5, y: 1.5, width: 41, height: 19, rx: 2 }
  return (
    <svg viewBox="0 0 44 22" aria-hidden="true" className={cn("h-[22px] w-11 shrink-0", className)}>
      <defs><MotifEau id={id} etat={etat} /></defs>
      <rect {...forme} fill="#8b5a2b" />
      <PeauEau etat={etat} motif={id} forme={forme} />
      <rect x={14} y={3} width={16} height={16} rx={4} fill="#fffdf6" fillOpacity={0.94} />
      <g transform="translate(22 11) scale(13)"><TraceGoutte etat={etat} /></g>
    </svg>
  )
}
