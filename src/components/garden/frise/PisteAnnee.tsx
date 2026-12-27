"use client"

import * as React from "react"

import { joursDansLAnnee, moisDeLAnnee, saisonDuJour, tranchesSaisons, type Hemisphere, type Saison } from "@/lib/jardin/frise"
import { cn } from "@/lib/utils"

interface Teinte { piste: string; fond: string; texte: string }

/** Couleur de la piste, puis fond et texte d'une pastille (contraste d'au moins 5). */
export const TEINTES: Record<Saison, Teinte> = {
  hiver: { piste: "#97bcca", fond: "#e2eef5", texte: "#2d566f" },
  printemps: { piste: "#90b461", fond: "#e6f4ce", texte: "#355627" },
  ete: { piste: "#e0ad41", fond: "#ffe8b7", texte: "#755014" },
  automne: { piste: "#b47649", fond: "#ffe5cb", texte: "#874f27" },
}
/** Sans saisons à montrer, toute l'année. */
const TEINTE_UNIE: Teinte = { piste: "#b9c0ad", fond: "#eceee6", texte: "#47513f" }

/**
 * Où tombe le centre du bouton du curseur au jour `rang` (0 : 1er janvier) : le
 * navigateur l'arrête à un rayon de chaque bord. Entre deux jours : au demi-rang.
 */
export function abscisse(rang: number, jours: number): string {
  return `calc(var(--curseur) / 2 + (100% - var(--curseur)) * ${(rang / (jours - 1)).toFixed(6)})`
}

/** Un filet blanc sépare deux saisons : la limite se voit sans distinguer les couleurs. */
function fondSaisons(annee: number, hemisphere: Hemisphere | null): string {
  if (!hemisphere) return TEINTE_UNIE.piste
  const jours = joursDansLAnnee(annee)
  const arrets = tranchesSaisons(annee, hemisphere).map(({ saison, fin }) => {
    const limite = fin < jours - 1 ? abscisse(fin + 0.5, jours) : "200%"
    return `${TEINTES[saison].piste} 0 calc(${limite} - 1px), #fff 0 calc(${limite} + 1px)`
  })
  return `linear-gradient(90deg, ${arrets.join(", ")})`
}

/** Le curseur de l'année sur ses saisons, et les douze mois, larges de leurs jours. */
export function PisteAnnee({ annee, rang, libelle, rangAujourdhui, hemisphere, idMois, classePiste, classeMois, className, onRang, onMois }: {
  annee: number
  rang: number
  /** Date choisie, en toutes lettres. */
  libelle: string
  /** `null` : aujourd'hui est dans une autre année. */
  rangAujourdhui: number | null
  /** `null` : pas de saisons à montrer. */
  hemisphere: Hemisphere | null
  idMois: string
  classePiste?: string
  classeMois?: string | false
  className?: string
  onRang: (rang: number) => void
  onMois: (index: number) => void
}) {
  const jours = joursDansLAnnee(annee)
  const mois = moisDeLAnnee(annee)
  return (
    <div className={className}>
      <div className={cn("relative h-[var(--piste)] [@media(max-height:500px)]:flex-1 [@media(max-height:500px)]:basis-64", classePiste)}>
        {/* Bordure : en contraste forcé, les couleurs disparaissent. Initiales presque noires : l'encre n'atteint pas 4,5 sur l'automne. */}
        <div aria-hidden="true" style={{ background: fondSaisons(annee, hemisphere) }}
          className="absolute inset-x-0 top-1/2 h-[1.125rem] -translate-y-1/2 rounded-full forced-colors:border [@container(min-width:32rem)]:h-2.5">
          {mois.map(m => (
            <span key={m.index} style={{ left: abscisse(m.debut + (m.jours - 1) / 2, jours) }}
              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 text-[0.6875rem] font-semibold leading-none text-black/90 [@container(min-width:32rem)]:hidden">
              {m.nom[0]}
            </span>
          ))}
        </div>
        {/* Une épingle : au téléphone, elle s'arrête au-dessus des initiales. */}
        {rangAujourdhui !== null && (
          <div aria-hidden="true" data-repere="aujourdhui" style={{ left: abscisse(rangAujourdhui, jours) }}
            className="absolute top-[calc(50%-var(--curseur)/2-1px)] h-2 -translate-x-1/2 border-l-[3px] border-encre shadow-[0_0_0_1.5px_#fff] before:absolute before:-top-[3px] before:left-[-5.5px] before:rounded-full before:border-4 before:border-encre [@container(min-width:32rem)]:h-[calc(var(--curseur)+2px)]" />
        )}
        <input
          type="range" min={0} max={jours - 1} step={1} value={rang}
          onChange={event => onRang(Number(event.target.value))}
          aria-label="Faire défiler le temps" aria-valuetext={libelle}
          className="frise-curseur absolute -inset-y-0.5 inset-x-0 h-[calc(100%+4px)] w-full"
        />
      </div>
      <div
        id={idMois} role="group" aria-label={`Mois de ${annee}`}
        style={{ "--marge": abscisse(-0.5, jours) } as React.CSSProperties}
        className={cn(
          "grid grid-cols-4 flex-wrap [@container(max-width:12rem)]:grid-cols-3 [@container(min-width:32rem)]:mx-[var(--marge)] [@container(min-width:32rem)]:flex",
          // Au doigt, douze boutons de 44 px passent avant l'alignement sur la piste.
          "[@media(max-height:500px)]:mx-[clamp(0px,50%-265px,var(--marge))] [@media(max-height:500px)]:flex [@media(max-height:500px)]:basis-full",
          classeMois,
        )}
      >
        {mois.map(m => {
          const courant = rang >= m.debut && rang < m.debut + m.jours
          const { fond, texte } = hemisphere ? TEINTES[saisonDuJour(new Date(annee, m.index, 1), hemisphere)] : TEINTE_UNIE
          return (
            <button
              key={m.index} type="button" aria-label={m.nom} title={`15 ${m.nom.toLowerCase()}`} aria-current={courant || undefined}
              onClick={() => onMois(m.index)}
              style={{ flexGrow: m.jours, "--fond": fond, "--texte": texte } as React.CSSProperties}
              className={cn(
                "min-h-[var(--mois)] min-w-0 basis-0 rounded-md border border-transparent bg-[var(--fond)] bg-clip-padding text-[0.8125rem] font-medium text-[var(--texte)] focus-visible:[outline:2px_solid_var(--encre)] focus-visible:-outline-offset-2",
                "[@container(min-width:32rem)]:text-[0.6875rem] [@media(max-height:500px)]:min-w-[max(2.2rem,min(44px,8.3%))]",
                courant
                  ? "font-bold ring-2 ring-inset ring-current [@container(min-width:32rem)]:ring-0 forced-colors:underline"
                  : "[@container(min-width:32rem)]:bg-transparent [@container(min-width:32rem)]:text-gray-700 [@container(min-width:32rem)]:hover:bg-emerald-50",
              )}
            >
              {m.court}
            </button>
          )
        })}
      </div>
    </div>
  )
}
