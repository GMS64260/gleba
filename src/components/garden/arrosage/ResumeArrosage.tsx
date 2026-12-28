"use client"

import * as React from "react"
import Link from "next/link"
import { ChevronDown, ExternalLink } from "lucide-react"

import { SourceOpenMeteo } from "@/components/meteo/SourceOpenMeteo"
import type { EtatArrosage } from "@/hooks/use-arrosage-plan"
import { phraseHorsTournee } from "@/lib/irrigation/hors-tournee"
import { NIVEAUX_EAU, type BilanArrosage, type EauPlanche } from "@/lib/jardin/arrosage-plan"
import { LIBELLES_NIVEAU, nombreInconnues, phraseBilanEau, phrasePluie } from "@/lib/jardin/phrases-eau"
import { cn } from "@/lib/utils"
import { EchantillonEau } from "./CoucheArrosage"
import { Goutte } from "./GoutteEau"
import { PlanchesASuivre } from "./SuivreArrosage"
import { etatGoutte } from "./tons"

export const PAGE_IRRIGUER = "/maraichage/cultures/irriguer"
export const PAGE_CARTE = "/jardin/carte"
const LIEN = "inline-flex min-h-11 items-center gap-1.5 rounded text-sm font-medium text-foret underline underline-offset-2 hover:text-encre"
const LIGNES_VISIBLES = 5

interface Commandes {
  /** Ouvre la fiche d'une planche. Absent : la liste se lit sans s'ouvrir. */
  onChoisir?: (plancheId: string) => void
  onAujourdhui: () => void
  /** Le plan montre des arbres : dire que le calcul ne les couvre pas. */
  avecArbres: boolean
}

/** « A1, A2, B1, B2 et 3 autres » */
export function nommer(planches: readonly { nom: string }[]) {
  const noms = planches.slice(0, 4).map(({ nom }) => nom)
  const reste = planches.length - noms.length
  return noms.join(", ") + (reste ? ` et ${reste} autre${reste > 1 ? "s" : ""}` : "")
}

/** L'état en une phrase. Vide tant que le calque est éteint. */
function phraseEtat(etat: EtatArrosage): string {
  switch (etat.etat) {
    case "inactif": return ""
    case "chargement": return "Calcul de l'arrosage…"
    case "autre-jour": return "L'arrosage est calculé pour aujourd'hui seulement."
    case "erreur": return "L'arrosage n'a pas pu être calculé."
    case "refus": return etat.message
    case "pret": return phraseBilanEau(etat.bilan)
  }
}

/**
 * Annonce du résultat au lecteur d'écran. Toujours montée, même calque éteint :
 * une zone ajoutée avec son texte n'est pas lue partout.
 */
export function AnnonceArrosage({ etat }: { etat: EtatArrosage }) {
  return <p role="status" className="sr-only">{phraseEtat(etat)}</p>
}

/** Tant qu'il n'y a pas de résultat : chargement, panne, accès, autre date. */
function MessageArrosage({ etat, onAujourdhui }: { etat: EtatArrosage; onAujourdhui: () => void }) {
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-x-3 text-sm text-encre">
      <span className="py-2.5">{phraseEtat(etat)}</span>
      {etat.etat === "autre-jour" && <button type="button" className={LIEN} onClick={onAujourdhui}>Revenir à aujourd&apos;hui</button>}
      {etat.etat === "erreur" && <button type="button" className={LIEN} onClick={etat.recharger}>Réessayer</button>}
      {etat.etat === "refus" && etat.abonnementUrl && <Link className={LIEN} href={etat.abonnementUrl}>Voir l&apos;abonnement</Link>}
    </div>
  )
}

function LigneAArroser({ eau, onChoisir }: { eau: EauPlanche; onChoisir?: (id: string) => void }) {
  const contenu = (
    <>
      <Goutte etat={etatGoutte(eau)} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-encre">{eau.nom}</span>
        <span className="block truncate text-xs text-ardoise">{LIBELLES_NIVEAU[eau.niveau ?? "arroser"]}{eau.especes && ` · ${eau.especes}`}</span>
      </span>
      <span className="shrink-0 font-medium tabular-nums text-encre">
        {eau.litres === null ? <span className="text-xs font-normal text-ardoise">volume inconnu</span> : `${eau.litres.toLocaleString("fr-FR")} L`}
      </span>
    </>
  )
  const classe = "flex min-h-11 w-full items-center gap-2 px-1 py-1 text-left text-sm"
  return onChoisir ? (
    <button type="button" onClick={() => onChoisir(eau.plancheId)} className={cn(classe, "rounded transition-colors hover:bg-papier")}>
      {contenu}
    </button>
  ) : <div className={classe}>{contenu}</div>
}

/** Ce qui n'est pas calculé, et pourquoi : jamais confondu avec « assez d'eau ». */
function CeQuOnNeSaitPas({ bilan, avecArbres }: { bilan: BilanArrosage; avecArbres: boolean }) {
  const { inconnues, sansVolume, ailleurs } = bilan
  const vides = inconnues["sans-culture"].length
  const phrases = [
    phraseHorsTournee(bilan.horsTournee),
    inconnues["sans-dimensions"].length > 0 && [
      `Dimensions manquantes, besoin inconnu : ${nommer(inconnues["sans-dimensions"])}.`,
      sansVolume.length > 0 && `Dans vos tâches d'arrosage du jour : ${nommer(sansVolume)}.`,
    ].filter(Boolean).join(" "),
    inconnues["meteo-indisponible"].length > 0 && `Météo indisponible, besoin inconnu : ${nommer(inconnues["meteo-indisponible"])}. À revoir plus tard.`,
    vides > 0 && (vides === 1 ? "1 planche sans culture, non comptée." : `${vides} planches sans culture, non comptées.`),
    inconnues.exclue.length > 0 && `Hors arrosage, à votre demande : ${nommer(inconnues.exclue)}.`,
    ailleurs > 0 && `${ailleurs} autre${ailleurs > 1 ? "s" : ""} à arroser hors de ce plan : voir la page Irriguer.`,
    avecArbres && "Les arbres ne sont pas calculés.",
  ].filter((phrase): phrase is string => !!phrase)
  const nonSituees = inconnues["sans-coordonnees"], nonCalculees = inconnues["non-calcule"]
  if (!phrases.length && !nonSituees.length && !nonCalculees.length) return null
  return (
    <ul className="space-y-1.5 border-t border-lin pt-3 text-xs leading-relaxed text-ardoise">
      {nonSituees.length > 0 && (
        <li>
          Parcelle non située, besoin inconnu : {nommer(nonSituees)}.{" "}
          <Link href={PAGE_CARTE} className="font-medium text-foret underline underline-offset-2">Placer la parcelle sur la carte</Link>
        </li>
      )}
      {nonCalculees.length > 0 && (
        <li>
          Cultures non calculées, besoin inconnu : {nommer(nonCalculees)}.
          <PlanchesASuivre planches={nonCalculees} />
        </li>
      )}
      {phrases.map(phrase => <li key={phrase}>{phrase}</li>)}
    </ul>
  )
}

function Detail({ bilan, onChoisir, avecArbres }: { bilan: BilanArrosage } & Pick<Commandes, "onChoisir" | "avecArbres">) {
  const [tout, setTout] = React.useState(false)
  // Le bouton « Voir les autres » disparaît : la suite de la liste prend son focus.
  const suite = React.useRef<HTMLLIElement>(null)
  React.useEffect(() => { if (tout) suite.current?.focus() }, [tout])
  const { aArroser, comptes, inconnues, pluie } = bilan
  const lignes = tout ? aArroser : aArroser.slice(0, LIGNES_VISIBLES)
  const reste = aArroser.length - lignes.length
  // L'échelle entière dès qu'une planche y est placée ; sinon, seulement ce que montre le plan.
  const calculees = NIVEAUX_EAU.some(niveau => comptes[niveau] > 0)
  const legende = [
    ...(calculees ? NIVEAUX_EAU.map(niveau => ({ etat: niveau, libelle: LIBELLES_NIVEAU[niveau], nombre: comptes[niveau] })) : []),
    ...[
      { etat: "inconnu" as const, libelle: "Inconnu", nombre: nombreInconnues(bilan) },
      { etat: "exclue" as const, libelle: "Hors arrosage", nombre: inconnues.exclue.length },
    ].filter(({ nombre }) => nombre > 0),
  ]
  return (
    <div className="space-y-3">
      {aArroser.length > 0 && (
        <div>
          <ul aria-label="Planches à arroser" className="divide-y divide-lin">
            {lignes.map((eau, i) => (
              <li key={eau.plancheId} {...(i === LIGNES_VISIBLES && { ref: suite, tabIndex: -1 })}>
                <LigneAArroser eau={eau} onChoisir={onChoisir} />
              </li>
            ))}
          </ul>
          {reste > 0 && (
            <button type="button" onClick={() => setTout(true)} className={LIEN}>
              Voir {reste === 1 ? "la dernière" : `les ${reste} autres`}
            </button>
          )}
        </div>
      )}
      {pluie && <p className="text-sm text-encre">{phrasePluie(pluie)}</p>}
      <ul aria-label="Légende, en nombre de planches" className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-x-4 gap-y-1.5 text-sm text-encre">
        {legende.map(({ etat, libelle, nombre }) => (
          <li key={etat} className="flex items-center gap-2">
            <EchantillonEau etat={etat} />
            <span className="flex-1">{libelle}</span>
            <span className="tabular-nums text-ardoise">{nombre}</span>
          </li>
        ))}
      </ul>
      <CeQuOnNeSaitPas bilan={bilan} avecArbres={avecArbres} />
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <Link href={PAGE_IRRIGUER} className={LIEN}>Ouvrir Irriguer <ExternalLink aria-hidden="true" className="h-4 w-4" /></Link>
        <SourceOpenMeteo calcul />
      </div>
    </div>
  )
}

/** Goutte du plus pressé, à côté du résumé. */
function GoutteDuBilan({ bilan }: { bilan: BilanArrosage }) {
  const niveau = NIVEAUX_EAU.find(n => bilan.comptes[n] > 0)
  // Une planche sans dimensions est due : pas de goutte pleine à côté de « Arrosage inconnu ».
  const incertain = bilan.sansVolume.length > 0 && (niveau === "bien" || niveau === "surveiller")
  return <Goutte etat={niveau && !incertain ? niveau : "inconnu"} />
}

/** Résumé toujours déplié, sous le message « sans 3D ». */
export function ResumeArrosage({ etat, onAujourdhui, ...detail }: { etat: EtatArrosage } & Commandes) {
  if (etat.etat !== "pret") return <MessageArrosage etat={etat} onAujourdhui={onAujourdhui} />
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-2 font-semibold text-encre">
        <GoutteDuBilan bilan={etat.bilan} />
        {phraseBilanEau(etat.bilan)}
      </p>
      <Detail bilan={etat.bilan} {...detail} />
    </div>
  )
}

const POSES = {
  /** Sur le plan ou la scène : plein écran et vue 3D. */
  flottante: {
    cadre: "pointer-events-auto w-fit max-w-full rounded-xl border border-lin bg-craie shadow-md",
    ouverte: "w-full max-w-md",
    // Téléphone en paysage : s'arrêter avant la barre basse, au milieu d'une ligne.
    detail: "max-h-[min(26rem,45dvh)] [@media(max-height:500px)]:max-h-[calc(100dvh-15.1rem)]",
  },
  /** Colonne à droite du plan 2D, sur grand écran. */
  colonne: {
    cadre: "rounded-xl border border-lin bg-craie shadow-sm",
    ouverte: "",
    detail: "",
  },
  /** En tête du plan, sans rien en cacher ; seul le détail déplié passe dessus, sous la barre d'outils qui reste à l'écran. */
  bandeau: {
    cadre: "relative z-[25] border-b border-lin bg-craie",
    ouverte: "",
    // Entre la barre d'outils et la barre basse. 416 px au plus, même texte agrandi : le plan
    // en fait au moins 420, sinon l'amener en vue ferait glisser son cadre.
    detail: "absolute inset-x-0 top-full max-h-[min(416px,max(8rem,calc(100dvh_-_var(--plan-outils-h,0px)_-_var(--navigation-basse-h,0px)_-_4rem)))] scroll-mb-[calc(var(--navigation-basse-h,0px)+0.75rem)] border-y border-lin bg-craie pt-3 shadow-md",
  },
}

/** Même résumé, qui se replie sur une ligne. */
export function PastilleArrosage({ etat, onAujourdhui, onChoisir, avecArbres, ouverte, onOuvrir, pose = "flottante", className }: {
  etat: EtatArrosage
  ouverte: boolean
  onOuvrir: (ouverte: boolean) => void
  pose?: keyof typeof POSES
  className?: string
} & Commandes) {
  const id = React.useId()
  const bouton = React.useRef<HTMLButtonElement>(null)
  const detail = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (!ouverte || pose !== "bandeau") return
    // Le détail s'ouvre sous le bandeau, souvent en bas d'écran : l'amener en vue.
    const calme = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    detail.current?.scrollIntoView?.({ block: "nearest", behavior: calme ? "auto" : "smooth" })
  }, [ouverte, pose])
  if (etat.etat === "inactif") return null
  const classes = POSES[pose]
  if (etat.etat !== "pret") {
    return <div className={cn(classes.cadre, "px-3", className)}><MessageArrosage etat={etat} onAujourdhui={onAujourdhui} /></div>
  }
  return (
    <div
      className={cn(classes.cadre, ouverte && classes.ouverte, className)}
      onKeyDown={event => {
        if (event.key !== "Escape" || !ouverte || pose === "colonne") return
        // Replier le résumé, sans quitter le plein écran derrière lui.
        event.stopPropagation()
        onOuvrir(false)
        bouton.current?.focus()
      }}
    >
      <button
        ref={bouton} type="button" aria-expanded={ouverte} aria-controls={id} onClick={() => onOuvrir(!ouverte)}
        className={cn("flex min-h-11 w-full items-center gap-2 px-3 text-left text-sm font-semibold text-encre transition-colors hover:bg-papier", ouverte ? "rounded-t-[inherit]" : "rounded-[inherit]")}
      >
        <GoutteDuBilan bilan={etat.bilan} />
        <span className="flex-1">{phraseBilanEau(etat.bilan)}</span>
        <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none", ouverte && "rotate-180")} />
      </button>
      <div ref={detail} id={id} hidden={!ouverte} className={cn("overflow-y-auto overscroll-contain px-3 pb-3", classes.detail)}>
        <Detail
          bilan={etat.bilan} avecArbres={avecArbres}
          onChoisir={onChoisir && (plancheId => { if (pose !== "colonne") onOuvrir(false); onChoisir(plancheId) })}
        />
      </div>
    </div>
  )
}
