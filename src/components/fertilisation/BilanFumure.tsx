"use client"

/**
 * Bilan de fumure : pour l'azote, le phosphore et la potasse, ce que les
 * cultures d'une campagne demandent, ce que la planche a reçu, et l'écart.
 *
 * Les mots portent l'état (« il manque », « couvert », « de plus que le
 * besoin ») : aucune couleur n'est seule à le dire. Un besoin ou un apport
 * incomplet se lit dans la phrase, jamais comme un zéro.
 */

import Link from "next/link"

import { formatKg, lectureBilan } from "@/lib/fertilisation/affichage"
import type { BesoinCulture, BilanElement } from "@/lib/fertilisation/bilan"
import type { BilanPlancheNomme } from "@/lib/fertilisation/charger-bilan"
import { ELEMENTS, LIBELLES_ELEMENTS, type Element } from "@/lib/fertilisation/quantites"
import { formatNombre } from "@/lib/format-utils"
import { lienPlanche } from "@/lib/planches/lien"

const NOMS: Record<Element, string> = { n: "Azote (N)", p2o5: "Phosphore (P₂O₅)", k2o: "Potasse (K₂O)" }

/** Ce que le bilan compte, et ce qu'il ne dit pas : à afficher une fois près de tout bilan. */
export function PrudenceBilan({ className = "" }: { className?: string }) {
  return (
    <p className={`max-w-prose text-xs text-slate-600 ${className}`}>
      Repères moyens pour un sol normalement pourvu : des ordres de grandeur, pas une dose à épandre. Le bilan ne lit ni
      analyse de sol, ni reliquat, ni engrais vert. Un apport compte pour la campagne de la culture en place ce
      jour-là ; sur une planche nue ou sur un couvert, pour celle de la culture suivante (la fumure d’automne sert la
      culture du printemps). Une culture d’hiver porte l’année de sa plantation, et ses apports du printemps avec
      elle. Une vivace compte chaque année, jusqu’à sa clôture. L’azote est compté en azote disponible l’année de
      l’apport ; le phosphore et la potasse se jugent sur plusieurs campagnes. Il ne remplace ni un plan de fumure,
      ni le cahier d’enregistrement d’une zone vulnérable.
    </p>
  )
}

/** Besoin, apport et écart, élément par élément. */
export function EcartsFumure({ elements }: { elements: Record<Element, BilanElement> }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
      {ELEMENTS.map((element) => {
        const lecture = lectureBilan(elements[element])
        return (
          <div key={element}>
            <dt className="text-xs font-medium text-slate-600">{NOMS[element]}</dt>
            <dd className="mt-0.5 tabular-nums">
              <span className={`block text-sm font-semibold ${lecture.etat === "inconnu" ? "text-slate-700" : "text-slate-900"}`}>{lecture.titre}</span>
              <span className="block text-xs text-slate-600">{lecture.detail}</span>
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

/** « Tomate, 12 m² : N 0,13 kg · P₂O₅ 36 g · K₂O 0,19 kg (repère pour 5 kg/m²) ». */
function besoinDeLaCulture(culture: BesoinCulture): { nom: string; texte: string } {
  const nom = culture.surfaceM2 === null ? culture.especeNom : `${culture.especeNom}, ${formatNombre(culture.surfaceM2, 1)} m²`
  if (ELEMENTS.every((e) => culture.besoin[e] === null)) {
    return { nom, texte: culture.surfaceM2 === null ? "surface inconnue, besoin non calculé" : "pas de repère de fumure pour cette espèce" }
  }
  const parts = ELEMENTS.map((e) => {
    const kg = culture.besoin[e]
    if (e === "n" && culture.fixeAzote) return `${LIBELLES_ELEMENTS[e]} : légumineuse, aucun azote compté`
    return `${LIBELLES_ELEMENTS[e]} ${kg === null ? "non renseigné" : formatKg(kg)}`
  })
  const repere = culture.rendementRef === null ? "" : ` (repère pour ${formatNombre(culture.rendementRef, 1)} kg/m²)`
  return { nom, texte: `${parts.join(" · ")}${repere}` }
}

/** Ce que demande chaque culture de la campagne. */
export function BesoinsDesCultures({ cultures }: { cultures: readonly BesoinCulture[] }) {
  if (cultures.length === 0) return null
  return (
    <ul className="space-y-1 text-sm text-slate-700">
      {cultures.map((culture) => {
        const { nom, texte } = besoinDeLaCulture(culture)
        return (
          <li key={culture.id}>
            <span className="font-medium text-slate-900">{nom}</span> : <span className="tabular-nums">{texte}</span>
          </li>
        )
      })}
    </ul>
  )
}

/** Phosphore et potasse sur la rotation : « Sur 3 campagnes (2024 à 2026) ». */
export function CumulFumure({ bilan }: { bilan: BilanPlancheNomme }) {
  const { campagnes, elements, campagnesSansNote } = bilan.cumul
  const lignes = (["p2o5", "k2o"] as const).map((e) => ({ e, lecture: lectureBilan(elements[e]) }))
  if (lignes.every(({ lecture }) => lecture.etat === "inconnu")) return null
  return (
    <p className="text-xs text-slate-600 tabular-nums">
      Sur {formatNombre(campagnes.length)} campagnes ({campagnes[0]} à {campagnes[campagnes.length - 1]}) :{" "}
      {lignes.map(({ e, lecture }, i) => (
        <span key={e}>
          {i > 0 && " ; "}
          {LIBELLES_ELEMENTS[e]}, {lecture.titre.charAt(0).toLowerCase() + lecture.titre.slice(1)} ({lecture.detail})
        </span>
      ))}
      .
      {campagnesSansNote.length > 0 && (
        <>
          {" "}Aucune fertilisation notée en {enumerer(campagnesSansNote)} : ce cumul ne compte que ce qui a été noté.
        </>
      )}
    </p>
  )
}

/** « 2024 », « 2024 ni 2025 », « 2023, 2024 ni 2025 ». */
const enumerer = (annees: readonly number[]) =>
  annees.length > 1 ? `${annees.slice(0, -1).join(", ")} ni ${annees[annees.length - 1]}` : String(annees[0])

/** Bilan de la campagne pour toute la ferme : une planche par bloc, lisible au téléphone comme à l'ordinateur. */
export function BilanFerme({ planches, annee }: { planches: readonly BilanPlancheNomme[]; annee: number }) {
  if (planches.length === 0) {
    return (
      <p className="max-w-prose text-sm text-slate-600">
        Aucune culture ni fertilisation en {annee}. Le bilan apparaît dès qu’une culture est prévue sur une planche :
        il compare ce qu’elle demande à ce que la planche a reçu.
      </p>
    )
  }
  return (
    <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
      {planches.map((bilan) => (
        <li key={bilan.plancheId} className="space-y-3 p-4">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <Link
              href={lienPlanche({ plancheRef: bilan.plancheId, plancheId: bilan.plancheNom })}
              className="font-semibold text-green-700 underline-offset-4 hover:underline"
            >
              {bilan.plancheNom}
            </Link>
            <span className="text-xs text-slate-600">
              {bilan.cultures.length === 0
                ? "aucune culture cette campagne"
                : bilan.cultures.map((c) => c.especeNom).join(", ")}
              {bilan.surfaceM2 !== null && ` · ${formatNombre(bilan.surfaceM2, 1)} m²`}
            </span>
          </div>
          <EcartsFumure elements={bilan.elements} />
          <CumulFumure bilan={bilan} />
        </li>
      ))}
    </ul>
  )
}

/** Bilan d'une planche pour une campagne, avec le détail de chaque culture. */
export function BilanDePlanche({ bilan }: { bilan: BilanPlancheNomme }) {
  return (
    <div className="space-y-3">
      <EcartsFumure elements={bilan.elements} />
      <BesoinsDesCultures cultures={bilan.cultures} />
      <CumulFumure bilan={bilan} />
    </div>
  )
}
