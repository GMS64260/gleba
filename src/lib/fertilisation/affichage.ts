/**
 * Ce qu'un écran écrit d'un apport : poids des éléments, teneurs d'une fiche,
 * et la phrase qui dit, pendant la saisie, ce que l'apport représente ou ce qui
 * manque pour le compter.
 */
import { formatNombre } from "@/lib/format-utils"
import { libelleUniteIntrant } from "@/lib/interventions/types"
import type { TotalElements } from "./apports"
import { lireBilan, type BilanElement, type EtatBilan } from "./bilan"
import { ELEMENTS, LIBELLES_ELEMENTS, elementsKg, masseKg, type Element, type ElementsKg, type Teneurs } from "./quantites"

/**
 * « 12,5 kg », « 0,3 kg », puis des grammes sous 100 g (« 24 g ») et « < 1 g »
 * pour une trace : une quantité connue et non nulle ne s'écrit jamais « 0 kg ».
 */
export function formatKg(kg: number): string {
  const grammes = Math.abs(kg) * 1000
  if (kg === 0 || grammes >= 99.5) return `${formatNombre(kg, 2)} kg`
  return grammes < 1 ? "< 1 g" : `${formatNombre(kg * 1000, 0)} g`
}

/** Dose au mètre carré : « 12 g/m² », « 2,4 g/m² », « < 0,1 g/m² » pour une trace. */
export function formatGParM2(g: number): string {
  if (g > 0 && g < 0.05) return `< ${formatNombre(0.1, 1)} g/m²`
  return `${formatNombre(g, g < 10 ? 1 : 0)} g/m²`
}

/** « N 0,3 kg · P₂O₅ 0,16 kg · K₂O 0,24 kg » ; un élément dont la teneur manque s'écrit « non compté ». */
export function texteElements(elements: ElementsKg): string {
  return ELEMENTS.map((e) => {
    const kg = elements[e]
    return kg === null ? `${LIBELLES_ELEMENTS[e]} non compté` : `${LIBELLES_ELEMENTS[e]} ${formatKg(kg)}`
  }).join(" · ")
}

/**
 * Total d'un élément sur plusieurs apports : « 1,2 kg », « au moins 0,3 kg »
 * quand un apport n'a pas pu être compté, « non compté » quand aucun ne l'a été.
 * Un inconnu ne s'écrit jamais zéro.
 */
export function texteTotalElement(total: TotalElements, element: Element): { texte: string; compte: boolean } {
  const partiel = total.partiels.includes(element)
  if (partiel && total[element] === 0) return { texte: "non compté", compte: false }
  return { texte: `${partiel ? "au moins " : ""}${formatKg(total[element])}`, compte: true }
}

/** « N au moins 0,3 kg · P₂O₅ non compté · K₂O 1,2 kg ». */
export function texteTotal(total: TotalElements): string {
  return ELEMENTS.map((e) => `${LIBELLES_ELEMENTS[e]} ${texteTotalElement(total, e).texte}`).join(" · ")
}

/**
 * Pourquoi des totaux sont des minimums : apports qui n'ont pas pu être
 * convertis, et apports comptés dont le produit n'a pas toutes ses teneurs.
 * `null` quand tout est compté.
 */
export function texteApportsIncomplets(nonComptes: number, teneursInconnues: number): string | null {
  const raisons: string[] = []
  if (nonComptes > 0) {
    raisons.push(`${formatNombre(nonComptes)} apport${nonComptes > 1 ? "s n’ont" : " n’a"} pas pu être compté${nonComptes > 1 ? "s" : ""} (produit sans fiche, quantité ou densité manquante)`)
  }
  if (teneursInconnues > 0) {
    raisons.push(`${formatNombre(teneursInconnues)} apport${teneursInconnues > 1 ? "s emploient" : " emploie"} un produit dont une teneur n’est pas renseignée`)
  }
  return raisons.length > 0 ? `${raisons.join(" ; ")}.` : null
}

const teneur = (v: number | null): string => (v === null ? "?" : formatNombre(v, 2))

/** Teneurs comme sur un sac, N – P₂O₅ – K₂O en % : « 1,5-0,8-1,2 » ; « ? » pour une teneur non renseignée. */
export function texteTeneurs(t: Teneurs): string {
  return [t.n, t.p, t.k].map(teneur).join("-")
}

export interface ApercuApport {
  /** `calcule` : les kilos sont connus ; les autres états disent ce qui manque. */
  etat: "vide" | "hors_catalogue" | "a_completer" | "calcule"
  texte: string
}

/** La phrase affichée sous la saisie d'une fertilisation. */
export function apercuApport(saisie: {
  fertilisant: (Teneurs & { densite: number | null }) | null
  nomLibre: string
  quantite: number | null
  unite: string
}): ApercuApport {
  const { fertilisant } = saisie
  if (!fertilisant) {
    return saisie.nomLibre.trim()
      ? { etat: "hors_catalogue", texte: "Produit sans fiche : l’apport est noté, sans compter son azote, son phosphore ni sa potasse." }
      : { etat: "vide", texte: "Choisissez le fertilisant épandu : Gleba compte l’azote, le phosphore et la potasse apportés." }
  }
  const masse = masseKg({ quantite: saisie.quantite, unite: saisie.unite, densite: fertilisant.densite })
  if (masse.raison === "sans_quantite") {
    return { etat: "a_completer", texte: `Teneurs N-P₂O₅-K₂O : ${texteTeneurs(fertilisant)} %. Notez la quantité pour voir ce que l’apport représente.` }
  }
  if (masse.raison === "unite") {
    return { etat: "a_completer", texte: `« ${libelleUniteIntrant(saisie.unite)} » ne se convertit pas en kilos : notez la quantité en kg, g ou T pour compter l’apport.` }
  }
  if (masse.raison === "densite") {
    return { etat: "a_completer", texte: "La densité de ce produit n’est pas connue : notez la quantité en kg, g ou T pour compter l’apport." }
  }
  return { etat: "calcule", texte: `Cet apport : ${texteElements(elementsKg(masse.kg, fertilisant))}.` }
}

/** Une ligne du bilan, en mots. */
export interface LectureBilan {
  /** « Il manque 0,4 kg », « Besoin couvert », « 0,3 kg de plus que le besoin », « Besoin non renseigné ». */
  titre: string
  /** « besoin 1,2 kg · apport 0,8 kg » ; l'apport seul quand le besoin est inconnu. */
  detail: string
  etat: EtatBilan
}

/**
 * Besoin, apport et écart d'un élément. Un terme incomplet se dit (« au
 * moins », « au plus ») : l'écart n'est alors qu'une borne, et quand les deux
 * termes sont incomplets il ne se calcule pas.
 */
export function lectureBilan(b: BilanElement): LectureBilan {
  const { etat } = lireBilan(b)
  // Rien de compté : « non compté », comme partout ailleurs, plutôt qu'un « au moins 0 kg ».
  const apport = b.apportPartiel && b.apportsComptes === 0
    ? "apport non compté"
    : `apport ${b.apportPartiel ? "d’au moins " : "de "}${formatKg(b.apport)}`
  if (b.sansCulture) return { titre: "Aucune culture", detail: apport, etat: "inconnu" }
  if (etat === "inconnu") {
    // Le repère de l'espèce existe : c'est la surface de la planche qui manque, ou la place sur la planche,
    // et l'un comme l'autre se corrige dans la fiche de la planche ou de la culture.
    const titre = b.surfaceInconnue ? "Surface de la planche inconnue" : b.sansPlace ? "Culture sans place sur la planche" : "Besoin non renseigné"
    return { titre, detail: apport, etat }
  }
  const detail = `besoin ${b.besoinPartiel ? "d’au moins " : "de "}${formatKg(b.besoin)} · ${apport}`
  if (b.besoinPartiel && b.apportPartiel) return { titre: "Écart non calculable", detail, etat: "inconnu" }
  const ecart = formatKg(Math.abs(b.ecart ?? 0))
  if (etat === "manque") {
    // Un apport non compté réduit le manque réel ; une culture sans repère l'augmente.
    return { titre: `Il manque ${b.apportPartiel ? "au plus " : b.besoinPartiel ? "au moins " : ""}${ecart}`, detail, etat }
  }
  // Une culture sans repère a pu consommer le reste : on ne parle pas d'excédent, seulement des cultures connues.
  if (b.besoinPartiel) return { titre: "Couvert pour les cultures renseignées", detail, etat: "couvert" }
  if (etat === "excedent") return { titre: `${b.apportPartiel ? "Au moins " : ""}${ecart} de plus que le besoin`, detail, etat }
  return { titre: "Besoin couvert", detail, etat }
}
